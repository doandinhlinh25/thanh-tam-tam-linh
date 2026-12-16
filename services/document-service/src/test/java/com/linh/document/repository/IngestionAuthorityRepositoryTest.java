package com.linh.document.repository;

import static org.junit.jupiter.api.Assertions.*;

import com.linh.document.utils.IngestionJobIds;
import java.net.URI;
import java.util.Date;
import java.util.Set;
import java.util.UUID;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.transaction.support.TransactionTemplate;

/** Integration coverage for durable authority classification in an isolated MongoDB fixture. */
class IngestionAuthorityRepositoryTest {
    private static SimpleMongoClientDatabaseFactory factory;
    private static MongoTemplate mongo;
    private static TransactionTemplate transactions;
    private static IngestionAuthorityRepository authority;
    private String tenant;
    private String document;
    private String job;

    @BeforeAll static void connect() {
        String uri = System.getenv("DOCUMENT_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null, "Dedicated replica-set fixture required");
        assertTrue(Set.of("127.0.0.1", "localhost").contains(URI.create(uri).getHost()));
        assertEquals("/document_sandbox", URI.create(uri).getPath());
        factory = new SimpleMongoClientDatabaseFactory(uri);
        mongo = new MongoTemplate(factory);
        transactions = new TransactionTemplate(new MongoTransactionManager(factory));
        authority = new IngestionAuthorityRepository(mongo);
    }

    @AfterAll static void close() throws Exception { if (factory != null) factory.destroy(); }

    @BeforeEach void fixture() {
        document = UUID.randomUUID().toString();
        tenant = "authority-" + document;
        job = IngestionJobIds.forIdentity(document, 1);
        mongo.getCollection("documents").insertOne(new Document("_id", document).append("tenantId", tenant)
                .append("documentVersion", 1).append("status", "FAILED")
                .append("courseId", "course").append("uploaderUserId", "sandbox-user")
                .append("idempotencyKey", document).append("storageKey", tenant + "/" + document + "/synthetic.pdf"));
    }

    private Document jobRecord() {
        return new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", 1).append("status", "FAILED");
    }

    private Document legacyProvenance() {
        return new Document("source", "VERIFIED_PRE_CUTOVER_RECORD").append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", 1).append("jobId", job)
                .append("recordId", "synthetic-approved-record-" + document).append("verifiedBy", "sandbox-verifier")
                .append("verifiedAt", new Date());
    }

    @Test void recognizesOnlyBoundVerifiedLegacyEvidence() {
        mongo.getCollection("ingestion_jobs").insertOne(jobRecord().append("ingestionAuthority", "VERIFIED_LEGACY")
                .append("legacyProvenance", legacyProvenance()));
        assertEquals(IngestionAuthorityRepository.Authority.VERIFIED_LEGACY,
                transactions.execute(status -> authority.guard(tenant, document, 1, job)));
        assertEquals(1, mongo.getCollection("ingestion_jobs").find(new Document("_id", job)).first().getInteger("authorityRevision"));
        assertEquals(IngestionAuthorityRepository.Authority.UNKNOWN,
                transactions.execute(status -> authority.guard("other-tenant", document, 1, job)));
        assertEquals(IngestionAuthorityRepository.Authority.UNKNOWN,
                transactions.execute(status -> authority.guard(tenant, document, 2, job)));
    }

    @Test void missingOrConflictingEvidenceIsUnknownAndDoesNotAllocate() {
        mongo.getCollection("ingestion_jobs").insertOne(jobRecord());
        assertEquals(IngestionAuthorityRepository.Authority.UNKNOWN,
                transactions.execute(status -> authority.guard(tenant, document, 1, job)));
        assertFalse(mongo.getCollection("ingestion_jobs").find(new Document("_id", job)).first().containsKey("authorityRevision"));
        mongo.getCollection("ingestion_jobs").updateOne(new Document("_id", job), new Document("$set",
                new Document("ingestionAuthority", "VERIFIED_LEGACY").append("legacyProvenance", legacyProvenance())));
        mongo.getCollection("extraction_message_attempts").insertOne(new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", 1).append("registration", "D03_REGISTERED"));
        assertEquals(IngestionAuthorityRepository.Authority.UNKNOWN,
                transactions.execute(status -> authority.guard(tenant, document, 1, job)));
        assertEquals(0, mongo.getCollection("ingestion_attempts").countDocuments(new Document("jobId", job)));
        assertEquals(0, mongo.getCollection("ingestion_outbox").countDocuments(new Document("jobId", job)));
    }

    @Test void conflictingLegacyProvenanceCannotReserveThroughAnyEntryPoint() {
        mongo.getCollection("documents").updateOne(new Document("_id", document), new Document("$set", new Document("status", "QUEUED")));
        mongo.getCollection("ingestion_jobs").insertOne(jobRecord().append("ingestionAuthority", "VERIFIED_LEGACY")
                .append("legacyProvenance", legacyProvenance()).append("status", "QUEUED"));
        mongo.getCollection("extraction_message_attempts").insertOne(new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", 1).append("registration", "D03_REGISTERED")
                .append("state", "REGISTERED").append("attemptCount", 0).append("fencingToken", 0L));
        var reservations = new com.linh.document.services.extraction.impl.ExtractionReservationService(mongo, transactions);
        assertThrows(IllegalStateException.class, () -> reservations.reserve(tenant, document, 1, job, "worker", "attempt-a", 60000, 5000, 5));
        assertThrows(IllegalStateException.class, () -> reservations.reserveWithSource(tenant, document, 1, job, "worker", "attempt-b", 60000, 5000, 5,
                "document-ingestion", "group", "1-0"));
        assertThrows(IllegalStateException.class, () -> reservations.reservePreparedWithSource(tenant, document, 1, job, "worker", "attempt-c", 60000, 5000, 5,
                "document-ingestion", "group", "2-0"));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals(0, ledger.getInteger("attemptCount"));
        assertEquals(0L, ledger.getLong("fencingToken"));
        assertEquals("QUEUED", mongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
    }

    @Test void d03RequiresMatchingRegistrationAndTransactionGuardRollsBack() {
        mongo.getCollection("ingestion_jobs").insertOne(jobRecord().append("ingestionAuthority", "D03"));
        mongo.getCollection("extraction_message_attempts").insertOne(new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", 1).append("registration", "D03_REGISTERED"));
        assertThrows(IllegalStateException.class, () -> authority.guard(tenant, document, 1, job));
        transactions.executeWithoutResult(status -> {
            assertEquals(IngestionAuthorityRepository.Authority.D03, authority.guard(tenant, document, 1, job));
            status.setRollbackOnly();
        });
        assertFalse(mongo.getCollection("ingestion_jobs").find(new Document("_id", job)).first().containsKey("authorityRevision"));
        assertEquals(IngestionAuthorityRepository.Authority.D03,
                transactions.execute(status -> authority.guard(tenant, document, 1, job)));
    }
}
