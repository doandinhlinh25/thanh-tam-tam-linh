package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.linh.document.entity.Documents;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractedPagesRepository;
import com.linh.document.repository.ExtractionMessageAuditRepository;
import com.linh.document.services.extraction.ExtractedPage;
import com.linh.document.services.extraction.IPdfTextExtractor;
import com.linh.document.services.storage.IDocumentObjectStore;
import com.linh.document.utils.IngestionJobIds;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.transaction.support.TransactionTemplate;

/** Reconciliation checks with real MongoDB and explicitly mocked extraction dependencies. */
class ExtractionProcessorRecoveryTest {
    private static SimpleMongoClientDatabaseFactory factory;
    private static MongoTemplate mongo;
    private static TransactionTemplate transactions;

    @BeforeAll static void connect() {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null, "Dedicated MongoDB fixture required");
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        assertEquals("/d03_pages_fixture", URI.create(uri).getPath());
        factory = new SimpleMongoClientDatabaseFactory(uri);
        mongo = new MongoTemplate(factory);
        transactions = new TransactionTemplate(new MongoTransactionManager(factory));
    }

    @AfterAll static void close() throws Exception { if (factory != null) factory.destroy(); }

    @Test void committedUnknownResponseIsReconciledWithoutRepeatingExtraction() throws Exception { exercise(true, false); }
    @Test void committedUnknownAfterLifecycleChangeIsNotCurrentlyEligible() throws Exception { exercise(true, true); }
    @Test void unresolvedCommitRemainsNonterminalAndDoesNotCreatePages() throws Exception { exercise(false, false); }

    @Test void unresolvedAuditRejectsMismatchedReservationWithoutChangingSource() {
        String suffix = UUID.randomUUID().toString();
        String tenant = "audit-check-" + suffix;
        String document = "document-" + suffix;
        String job = IngestionJobIds.forIdentity(document, 1);
        Document source = new Document("stream", "document-ingestion").append("group", suffix).append("messageId", "1-0");
        Document audit = new Document("_id", source).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", 1).append("jobId", job).append("reservationId", "current")
                .append("decision", "OBSERVED");
        mongo.getCollection("extraction_message_audit").insertOne(audit);
        Document attempt = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", 1).append("reservationId", "stale").append("reservationSource", source);
        var audits = new ExtractionMessageAuditRepository(mongo);
        assertThrows(IllegalStateException.class, () -> audits.recordUnresolved(attempt, "STORAGE_UNRESOLVED"));
        Document persisted = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        assertNotNull(persisted);
        assertFalse(persisted.containsKey("unresolvedReasons"));
        assertEquals("current", persisted.getString("reservationId"));
        attempt.put("reservationId", "current");
        audits.recordUnresolved(attempt, "STORAGE_UNRESOLVED");
        persisted = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        assertEquals(List.of("STORAGE_UNRESOLVED"), persisted.getList("unresolvedReasons", String.class));
        assertEquals("OBSERVED", persisted.getString("decision"));
    }

    @Test void connectionFailureRecordsUnresolvedSourceWithoutLosingReservation() {
        String document = UUID.randomUUID().toString();
        String tenant = "storage-connection-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String token = "reservation-" + document;
        String group = "group-" + document;
        String key = tenant + "/" + document + "/synthetic.pdf";
        var documents = new DocumentsRepository(mongo, transactions);
        Documents uploaded = documents.createIfAbsent(new Documents(document, tenant, "course", "user", document,
                "synthetic.pdf", 10, "a".repeat(64), key, "COURSE", "UPLOADED", 1, null, null, null, null));
        documents.markQueued(uploaded);
        var reservations = new ExtractionReservationService(mongo, transactions);
        Document reservation = reservations.reserveWithSource(tenant, document, 1, job, "worker", token, 60000, 5000, 5,
                "document-ingestion", group, "1-0").orElseThrow();
        var pages = new ExtractedPagesRepository(mongo);
        var commits = new ExtractionCommitService(mongo, transactions, pages);
        IDocumentObjectStore storage = mock(IDocumentObjectStore.class);
        var error = new com.linh.document.exception.DocumentException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE,
                "DOCUMENT_STORAGE_UNAVAILABLE", "Storage unavailable");
        error.initCause(new java.net.ConnectException("Storage connection unavailable"));
        when(storage.get(key, 10, 1048576)).thenThrow(error);
        IPdfTextExtractor extractor = mock(IPdfTextExtractor.class);
        var processor = new DocumentExtractionProcessor(documents, reservations, storage, extractor, commits, 1048576,
                new ExtractionMessageAuditRepository(mongo));
        assertThrows(com.linh.document.exception.DocumentException.class, () -> processor.process(reservation));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals("PROCESSING", ledger.getString("state"));
        assertEquals(1, ledger.getInteger("attemptCount"));
        assertEquals(1L, ledger.getLong("fencingToken"));
        Document source = reservation.get("reservationSource", Document.class);
        Document audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        assertEquals("OBSERVED", audit.getString("decision"));
        assertTrue(audit.getList("unresolvedReasons", String.class).contains("STORAGE_CONNECTION_UNAVAILABLE"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
        verifyNoInteractions(extractor);
    }

    private void exercise(boolean commitBeforeError, boolean lifecycleChanged) throws Exception {
        String document = UUID.randomUUID().toString();
        String tenant = "processor-reconcile-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String token = "reservation-" + document;
        String group = "group-" + document;
        String key = tenant + "/" + document + "/synthetic.pdf";
        byte[] content = "synthetic-not-a-pdf".getBytes(StandardCharsets.UTF_8);
        String checksum = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content));
        var documents = new DocumentsRepository(mongo, transactions);
        Documents uploaded = documents.createIfAbsent(new Documents(document, tenant, "course", "user", document,
                "synthetic.pdf", content.length, checksum, key, "COURSE", "UPLOADED", 1, null, null, null, null));
        documents.markQueued(uploaded);
        var reservations = new ExtractionReservationService(mongo, transactions);
        Document reservation = reservations.reserveWithSource(tenant, document, 1, job, "worker", token, 60000, 5000, 5,
                "document-ingestion", group, "1-0").orElseThrow();
        var pages = new ExtractedPagesRepository(mongo);
        pages.initializeIndexes();
        var commits = spy(new ExtractionCommitService(mongo, transactions, pages));
        doAnswer(call -> {
            if (commitBeforeError) call.callRealMethod();
            if (lifecycleChanged) mongo.getCollection("documents").updateOne(new Document("_id", document),
                    new Document("$set", new Document("status", "DELETING")));
            var error = new com.mongodb.MongoException("simulated commit response loss");
            error.addLabel("UnknownTransactionCommitResult");
            throw error;
        }).when(commits).commitSourceBound(eq(tenant), eq(document), eq(1), eq(job), eq(token), eq("worker"), eq(1L), anyList());
        IDocumentObjectStore storage = mock(IDocumentObjectStore.class);
        when(storage.get(key, content.length, 1048576)).thenReturn(content);
        IPdfTextExtractor extractor = mock(IPdfTextExtractor.class);
        when(extractor.extract(content)).thenReturn(List.of(new ExtractedPage(1, "synthetic text")));
        var processor = new DocumentExtractionProcessor(documents, reservations, storage, extractor, commits, 1048576,
                new ExtractionMessageAuditRepository(mongo));
        if (commitBeforeError) {
            assertEquals(!lifecycleChanged, processor.process(reservation));
            assertFalse(processor.process(reservation));
            assertEquals("EXTRACTED", mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getString("state"));
            assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
        } else {
            assertThrows(com.mongodb.MongoException.class, () -> processor.process(reservation));
            Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
            assertEquals("PROCESSING", ledger.getString("state"));
            assertEquals("PREPARED", ledger.getString("commitPhase"));
            assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
        }
        assertEquals(1, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
        Document source = new Document("stream", "document-ingestion").append("group", group).append("messageId", "1-0");
        Document audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        assertNotNull(audit);
        assertEquals(commitBeforeError ? "EXTRACTION_COMMITTED" : "OBSERVED", audit.getString("decision"));
        if (!commitBeforeError) assertTrue(audit.getList("unresolvedReasons", String.class).contains("COMMIT_OUTCOME_UNKNOWN"));
        assertEquals(lifecycleChanged ? "DELETING" : "PROCESSING", mongo.getCollection("documents")
                .find(new Document("_id", document)).first().getString("status"));
        verify(storage, times(1)).get(key, content.length, 1048576);
        verify(extractor, times(1)).extract(content);
    }
}
