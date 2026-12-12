package com.linh.document.repository;
import static org.junit.jupiter.api.Assertions.*;
import com.linh.document.entity.Documents;
import com.linh.document.constants.DocumentContract;
import java.net.URI;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.springframework.data.mongodb.core.*;
import org.springframework.data.mongodb.core.query.*;
import org.springframework.transaction.support.TransactionTemplate;

class MongoDocumentsRepositoryTest {
    private static SimpleMongoClientDatabaseFactory factory;
    private static MongoTemplate mongo;
    private static DocumentsRepository repository;
    private String tenant;
    @BeforeAll static void connect() {
        String uri=System.getenv("DOCUMENT_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri!=null,"NOT RUN: dedicated loopback Mongo replica set not supplied");
        URI parsed=URI.create(uri);
        assertTrue(Set.of("127.0.0.1","localhost").contains(parsed.getHost()),"Only isolated loopback test Mongo is permitted");
        assertEquals("/document_sandbox",parsed.getPath());
        factory=new SimpleMongoClientDatabaseFactory(uri);mongo=new MongoTemplate(factory);
        repository=new DocumentsRepository(mongo,new TransactionTemplate(new org.springframework.data.mongodb.MongoTransactionManager(factory)));
        repository.initializeIndexes();
    }
    @AfterAll static void close() throws Exception { if(factory!=null)factory.destroy(); }
    @BeforeEach void scope(){ tenant="r1-"+UUID.randomUUID(); }
    private Documents doc(String key) {
        return new Documents(UUID.randomUUID().toString(),tenant,"course","uploader",key,"fixture.pdf",42,
                "a".repeat(64),tenant+"/"+UUID.randomUUID()+"/1.pdf","COURSE","UPLOADED",1,null,null,null,null);
    }
    @Test void persistsMetadataAndTimestampsWithoutChangingIds() {
        Documents input=doc("persist");Documents saved=repository.createIfAbsent(input);
        assertEquals(input.documentId(),saved.documentId());assertNotNull(saved.createdAt());
        Documents read=repository.findByDocumentIdAndTenantId(input.documentId(),tenant).orElseThrow();
        assertEquals(input.checksumSha256(),read.checksumSha256());assertEquals(input.storageKey(),read.storageKey());
        assertTrue(repository.findByDocumentIdAndTenantId(input.documentId(),"other").isEmpty());
    }
    @Test void newUploadRegistersJobLedgerAndPublicationIntentBeforeQueueing() {
        Documents saved=repository.createIfAbsent(doc("registration"));
        Document identity=new Document("tenantId",tenant).append("documentId",saved.documentId())
                .append("documentVersion",saved.documentVersion());
        assertEquals(1,mongo.getCollection("ingestion_jobs").countDocuments(identity));
        Document job=mongo.getCollection("ingestion_jobs").find(identity).first();
        assertNotNull(job);assertEquals("D03",job.getString("ingestionAuthority"));
        Document ledger=mongo.getCollection("extraction_message_attempts").find(identity).first();
        assertNotNull(ledger);assertEquals("D03_REGISTERED",ledger.getString("registration"));
        assertEquals(job.getString("_id"),ledger.getString("_id"));
        assertEquals(1,mongo.getCollection("extraction_message_attempts").countDocuments(identity));
        Document intent=mongo.getCollection("extraction_publication_intents").find(identity).first();
        assertNotNull(intent);assertEquals("PENDING",intent.getString("state"));
        assertEquals("UPLOADED",repository.findByDocumentIdAndTenantId(saved.documentId(),tenant).orElseThrow().status());
    }
    @Test void registrationConflictCannotPartiallyAssignAuthority() {
        Documents input = doc("authority-conflict");
        String jobId = com.linh.document.utils.IngestionJobIds.forDocument(input);
        mongo.getCollection("ingestion_jobs").insertOne(new Document("_id", jobId).append("tenantId", "other-tenant")
                .append("documentId", input.documentId()).append("documentVersion", input.documentVersion())
                .append("ingestionAuthority", "UNKNOWN"));
        assertThrows(RuntimeException.class, () -> repository.createIfAbsent(input));
        assertTrue(repository.findByDocumentIdAndTenantId(input.documentId(), tenant).isEmpty());
        assertNull(mongo.getCollection("extraction_message_attempts").find(new Document("_id", jobId)).first());
        assertNull(mongo.getCollection("extraction_publication_intents").find(new Document("_id", jobId)).first());
        assertEquals("UNKNOWN", mongo.getCollection("ingestion_jobs").find(new Document("_id", jobId)).first()
                .getString("ingestionAuthority"));
    }

    @Test void actualRegistrationCannotOverwriteConcurrentLegacyJob() throws Exception {
        Documents input = doc("registration-overlap");
        String job = com.linh.document.utils.IngestionJobIds.forDocument(input);
        MongoTemplate observed = org.mockito.Mockito.spy(mongo);
        var beforeJobInsert = new CountDownLatch(1);
        var resume = new CountDownLatch(1);
        var first = new java.util.concurrent.atomic.AtomicBoolean(true);
        org.mockito.Mockito.doAnswer(call -> {
            Document value = call.getArgument(0);
            if (job.equals(value.getString("_id")) && first.compareAndSet(true, false)) {
                beforeJobInsert.countDown();
                if (!resume.await(20, TimeUnit.SECONDS)) throw new IllegalStateException("registration barrier timeout");
            }
            return call.callRealMethod();
        }).when(observed).insert(org.mockito.ArgumentMatchers.any(Document.class), org.mockito.ArgumentMatchers.eq("ingestion_jobs"));
        var racing = new DocumentsRepository(observed, new TransactionTemplate(new org.springframework.data.mongodb.MongoTransactionManager(factory)));
        try (var executor = Executors.newSingleThreadExecutor()) {
            var registration = executor.submit(() -> assertThrows(RuntimeException.class, () -> racing.createIfAbsent(input)));
            try {
                assertTrue(beforeJobInsert.await(20, TimeUnit.SECONDS));
                var independent = new TransactionTemplate(new org.springframework.data.mongodb.MongoTransactionManager(factory));
                independent.executeWithoutResult(status -> mongo.getCollection("ingestion_jobs").insertOne(
                        new Document("_id", job).append("tenantId", tenant).append("documentId", input.documentId())
                                .append("documentVersion", 1).append("ingestionAuthority", "VERIFIED_LEGACY")
                                .append("legacyProvenance", new Document("source", "VERIFIED_PRE_CUTOVER_RECORD")
                                        .append("tenantId", tenant).append("documentId", input.documentId())
                                        .append("documentVersion", 1).append("jobId", job)
                                        .append("recordId", "synthetic-approved-" + job).append("verifiedBy", "sandbox-verifier")
                                        .append("verifiedAt", new Date()))));
            } finally { resume.countDown(); }
            assertNotNull(registration.get(30, TimeUnit.SECONDS));
        }
        assertTrue(repository.findByDocumentIdAndTenantId(input.documentId(), tenant).isEmpty());
        Document existing = mongo.getCollection("ingestion_jobs").find(new Document("_id", job)).first();
        assertEquals("VERIFIED_LEGACY", existing.getString("ingestionAuthority"));
        assertEquals(1, mongo.getCollection("ingestion_jobs").countDocuments(new Document("_id", job)));
        assertEquals(0, mongo.getCollection("extraction_message_attempts").countDocuments(new Document("_id", job)));
        assertEquals(0, mongo.getCollection("extraction_publication_intents").countDocuments(new Document("_id", job)));
        assertEquals(0, mongo.getCollection("ingestion_attempts").countDocuments(new Document("jobId", job)));
        assertEquals(0, mongo.getCollection("ingestion_outbox").countDocuments(new Document("jobId", job)));
    }

    @Test void duplicateUploadKeyHasOneWinner() {
        Documents one=doc("same");assertNotNull(repository.createIfAbsent(one));
        assertNull(repository.createIfAbsent(doc("same")));
        assertEquals(1,mongo.count(new Query(Criteria.where("tenantId").is(tenant)),Documents.class));
    }
    @Test void queuesOneJobAndPreservesTenantIdentityOnRetry() {
        Documents saved=repository.createIfAbsent(doc("queued"));
        assertEquals(DocumentContract.QUEUED,repository.markQueued(saved).status());
        assertEquals(DocumentContract.QUEUED,repository.markQueued(saved).status());
        assertEquals(1,mongo.getCollection("ingestion_jobs").countDocuments(new Document("documentId",saved.documentId())));
    }
    @Test void concurrentInsertUsesTheUniqueCompoundIndex() throws Exception {
        try(var pool=Executors.newFixedThreadPool(8)){
            List<Callable<Documents>> calls=new ArrayList<>();
            for(int i=0;i<16;i++)calls.add(()->repository.createIfAbsent(doc("race")));
            int winners=0;for(Future<Documents> result:pool.invokeAll(calls))if(result.get()!=null)winners++;
            assertEquals(1,winners);
        }
    }
    @Test void concurrentQueueUpdatesCreateOneJob() throws Exception {
        Documents saved=repository.createIfAbsent(doc("queue-race"));
        try(var pool=Executors.newFixedThreadPool(8)){
            List<Callable<Documents>> calls=new ArrayList<>();
            for(int i=0;i<8;i++)calls.add(()->repository.markQueued(saved));
            for(Future<Documents> result:pool.invokeAll(calls))assertEquals("QUEUED",result.get().status());
        }
        assertEquals(1,mongo.getCollection("ingestion_jobs").countDocuments(new Document("documentId",saved.documentId())));
    }
    @Test void unrelatedStorageKeyCollisionIsNotAnIdempotentReplay() {
        Documents first=repository.createIfAbsent(doc("one"));Documents second=doc("two");
        Documents conflict=new Documents(second.documentId(),tenant,"course","uploader","two","fixture.pdf",42,"b".repeat(64),
                first.storageKey(),"COURSE","UPLOADED",1,null,null,null,null);
        assertThrows(org.springframework.dao.DuplicateKeyException.class,()->repository.createIfAbsent(conflict));
    }
    @Test void jobUniqueFailureRollsBackStatusUpdate() {
        Documents saved=repository.createIfAbsent(doc("rollback"));
        mongo.getCollection("ingestion_jobs").deleteOne(new Document("documentId",saved.documentId()));
        mongo.getCollection("ingestion_jobs").insertOne(new Document("_id","different-"+UUID.randomUUID())
                .append("documentId",saved.documentId()).append("documentVersion",1).append("tenantId",tenant));
        assertThrows(RuntimeException.class,()->repository.markQueued(saved));
        assertEquals("UPLOADED",repository.findByDocumentIdAndTenantId(saved.documentId(),tenant).orElseThrow().status());
    }
}
