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

    @Test void transientSocketTimeoutSchedulesDurableRetryWithoutLosingReservation() {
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
        error.initCause(new java.net.SocketTimeoutException("Storage read timed out"));
        when(storage.get(key, 10, 1048576)).thenThrow(error);
        IPdfTextExtractor extractor = mock(IPdfTextExtractor.class);
        var processor = new DocumentExtractionProcessor(documents, reservations, storage, extractor, commits, 1048576,
                new ExtractionMessageAuditRepository(mongo));
        assertThrows(com.linh.document.exception.DocumentException.class, () -> processor.process(reservation));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals("RETRY_WAIT", ledger.getString("state"));
        assertEquals("FENCED", ledger.getString("commitPhase"));
        assertEquals("STORAGE_CONNECTION_UNAVAILABLE", ledger.getString("retryFailureReason"));
        assertEquals(token, ledger.getString("retryFailureReservationId"));
        assertEquals(1L, ledger.getLong("retryFailureFencingToken"));
        assertEquals(5000L, ledger.getDate("nextEligibleAt").getTime() - ledger.getDate("retryDecisionAt").getTime());
        assertEquals(1, ledger.getInteger("attemptCount"));
        assertEquals(1L, ledger.getLong("fencingToken"));
        Document source = reservation.get("reservationSource", Document.class);
        Document audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        assertEquals("OBSERVED", audit.getString("decision"));
        assertTrue(audit.getList("unresolvedReasons", String.class).contains("STORAGE_CONNECTION_UNAVAILABLE"));
        assertEquals("RETRY_WAIT", audit.get("retryDecision", Document.class).getString("outcome"));
        Document decision = audit.getList("retryDecisions", Document.class).get(0);
        assertEquals(token, decision.getString("reservationId"));
        assertEquals("worker", decision.getString("ownerId"));
        assertEquals(1L, decision.getLong("fencingToken"));
        assertEquals(ledger.getDate("retryDecisionAt"), decision.getDate("at"));
        assertFalse(processor.process(reservation));
        assertEquals("PROCESSING", mongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
        verifyNoInteractions(extractor);
    }

    @Test void retryDecisionRollsBackWhenSourceAuditDoesNotMatch() {
        String document = UUID.randomUUID().toString();
        String tenant = "retry-audit-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String token = "reservation-" + document;
        String group = "group-" + document;
        var documents = new DocumentsRepository(mongo, transactions);
        Documents uploaded = documents.createIfAbsent(new Documents(document, tenant, "course", "user", document,
                "synthetic.pdf", 10, "a".repeat(64), tenant + "/" + document, "COURSE", "UPLOADED", 1, null, null, null, null));
        documents.markQueued(uploaded);
        var reservations = new ExtractionReservationService(mongo, transactions);
        Document reservation = reservations.reserveWithSource(tenant, document, 1, job, "worker", token, 60000, 5000, 5,
                "document-ingestion", group, "1-0").orElseThrow();
        Document source = reservation.get("reservationSource", Document.class);
        mongo.getCollection("extraction_message_audit").updateOne(new Document("_id", source),
                new Document("$set", new Document("reservationId", "different")));
        assertThrows(IllegalStateException.class, () -> reservations.decideStorageConnectionRetry(reservation));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals("PROCESSING", ledger.getString("state"));
        assertFalse(ledger.containsKey("retryFailureReason"));
        assertEquals(1, ledger.getInteger("attemptCount"));
        assertEquals(1L, ledger.getLong("fencingToken"));
        assertEquals("PROCESSING", mongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
        Document audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        assertFalse(audit.containsKey("retryDecision"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
    }

    @Test void storageRetryDecisionDoesNotAllocateBeyondFifthAttempt() {
        String document = UUID.randomUUID().toString();
        String tenant = "retry-exhausted-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String token = "reservation-" + document;
        var documents = new DocumentsRepository(mongo, transactions);
        Documents uploaded = documents.createIfAbsent(new Documents(document, tenant, "course", "user", document,
                "synthetic.pdf", 10, "a".repeat(64), tenant + "/" + document, "COURSE", "UPLOADED", 1, null, null, null, null));
        documents.markQueued(uploaded);
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job),
                new Document("$set", new Document("attemptCount", 4).append("fencingToken", 4L)));
        var reservations = new ExtractionReservationService(mongo, transactions);
        Document reservation = reservations.reserveWithSource(tenant, document, 1, job, "worker", token, 60000, 5000, 5,
                "document-ingestion", "group-" + document, "1-0").orElseThrow();
        assertFalse(reservations.decideStorageConnectionRetry(reservation));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals(5, ledger.getInteger("attemptCount"));
        assertEquals(5L, ledger.getLong("fencingToken"));
        assertEquals("PROCESSING", ledger.getString("state"));
        assertFalse(ledger.containsKey("retryFailureReason"));
        Document audit = mongo.getCollection("extraction_message_audit")
                .find(new Document("_id", reservation.get("reservationSource"))).first();
        assertNotNull(audit);
        assertEquals("OBSERVED", audit.getString("decision"));
        assertFalse(audit.containsKey("retryDecision"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
    }

    @Test void storageRetryNeverReplacesPreparedOrCommittedOutcome() {
        String document = UUID.randomUUID().toString();
        String tenant = "retry-commit-guard-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String token = "reservation-" + document;
        var documents = new DocumentsRepository(mongo, transactions);
        Documents uploaded = documents.createIfAbsent(new Documents(document, tenant, "course", "user", document,
                "synthetic.pdf", 10, "a".repeat(64), tenant + "/" + document, "COURSE", "UPLOADED", 1, null, null, null, null));
        documents.markQueued(uploaded);
        var reservations = new ExtractionReservationService(mongo, transactions);
        Document reservation = reservations.reserveWithSource(tenant, document, 1, job, "worker", token, 60000, 5000, 5,
                "document-ingestion", "group-" + document, "1-0").orElseThrow();
        assertTrue(reservations.prepareCommit(tenant, document, 1, job, "worker", token, 1L));
        assertFalse(reservations.decideStorageConnectionRetry(reservation));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals("PREPARED", ledger.getString("commitPhase"));
        assertEquals("PROCESSING", ledger.getString("state"));
        // A synthetic inconsistent state must also fail closed rather than overwrite a committed phase.
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job),
                new Document("$set", new Document("commitPhase", "COMMITTED")));
        assertFalse(reservations.decideStorageConnectionRetry(reservation));
        ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals("COMMITTED", ledger.getString("commitPhase"));
        assertEquals(1, ledger.getInteger("attemptCount"));
        assertEquals(1L, ledger.getLong("fencingToken"));
        assertFalse(ledger.containsKey("retryFailureReason"));
    }

    @Test void invalidPdfPersistsFencedTerminalDecisionAndPublicationObligation() throws Exception {
        String document = UUID.randomUUID().toString();
        String tenant = "terminal-pdf-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String token = "reservation-" + document;
        String group = "group-" + document;
        String key = tenant + "/" + document + "/synthetic.pdf";
        byte[] content = "synthetic-invalid-pdf".getBytes(StandardCharsets.UTF_8);
        String checksum = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content));
        var documents = new DocumentsRepository(mongo, transactions);
        Documents uploaded = documents.createIfAbsent(new Documents(document, tenant, "course", "user", document,
                "synthetic.pdf", content.length, checksum, key, "COURSE", "UPLOADED", 1, null, null, null, null));
        documents.markQueued(uploaded);
        var reservations = new ExtractionReservationService(mongo, transactions);
        Document reservation = reservations.reserveWithSource(tenant, document, 1, job, "worker", token, 60000, 5000, 5,
                "document-ingestion", group, "1-0").orElseThrow();
        IDocumentObjectStore storage = mock(IDocumentObjectStore.class);
        when(storage.get(key, content.length, 1048576)).thenReturn(content);
        IPdfTextExtractor extractor = mock(IPdfTextExtractor.class);
        when(extractor.extract(content)).thenThrow(new com.linh.document.services.extraction.PdfExtractionException(
                com.linh.document.services.extraction.PdfExtractionException.PDF_INVALID));
        var processor = new DocumentExtractionProcessor(documents, reservations, storage, extractor,
                new ExtractionCommitService(mongo, transactions, new ExtractedPagesRepository(mongo)), 1048576,
                new ExtractionMessageAuditRepository(mongo));
        var thrown = assertThrows(com.linh.document.services.extraction.PdfExtractionException.class, () -> processor.process(reservation));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals("FAILED", ledger.getString("state"), java.util.Arrays.toString(thrown.getSuppressed()));
        assertEquals("PDF_INVALID", ledger.getString("terminalReason"));
        assertEquals(1, ledger.getInteger("attemptCount"));
        assertEquals(1L, ledger.getLong("fencingToken"));
        assertEquals("PROCESSING", mongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
        Document source = reservation.get("reservationSource", Document.class);
        Document audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        assertEquals("TERMINAL", audit.getString("decision"));
        assertEquals("PDF_INVALID", audit.get("terminalDecision", Document.class).getString("reason"));
        Document intent = mongo.getCollection("extraction_publication_intents").find(new Document("_id", job)).first();
        assertEquals("PENDING", intent.get("terminalPublication", Document.class).getString("state"));
        assertNotNull(intent.get("terminalPublication", Document.class).getString("identity"));
        Document deadLetter = intent.get("deadLetterPublication", Document.class);
        assertEquals("PENDING", deadLetter.getString("state"));
        assertEquals("PDF_INVALID", deadLetter.getString("reason"));
        assertNotNull(deadLetter.getString("identity"));
        assertEquals(source, new Document("stream", deadLetter.get("source", Document.class).getString("stream"))
                .append("group", deadLetter.get("source", Document.class).getString("group"))
                .append("messageId", deadLetter.get("source", Document.class).getString("messageId")));
        verify(storage).get(key, content.length, 1048576);
    }

    @Test void fifthStorageConnectionFailurePersistsRetryExhaustionWithoutSixthAttempt() {
        String document = UUID.randomUUID().toString();
        String tenant = "terminal-retry-exhausted-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String token = "reservation-" + document;
        String key = tenant + "/" + document + "/synthetic.pdf";
        var documents = new DocumentsRepository(mongo, transactions);
        Documents uploaded = documents.createIfAbsent(new Documents(document, tenant, "course", "user", document,
                "synthetic.pdf", 10, "a".repeat(64), key, "COURSE", "UPLOADED", 1, null, null, null, null));
        documents.markQueued(uploaded);
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job),
                new Document("$set", new Document("attemptCount", 4).append("fencingToken", 4L)));
        var reservations = new ExtractionReservationService(mongo, transactions);
        Document reservation = reservations.reserveWithSource(tenant, document, 1, job, "worker", token, 60000, 5000, 5,
                "document-ingestion", "group-" + document, "1-0").orElseThrow();
        IDocumentObjectStore storage = mock(IDocumentObjectStore.class);
        var unavailable = new com.linh.document.exception.DocumentException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE,
                "DOCUMENT_STORAGE_UNAVAILABLE", "Storage unavailable");
        unavailable.initCause(new java.net.ConnectException("sandbox storage unavailable"));
        when(storage.get(key, 10, 1048576)).thenThrow(unavailable);
        IPdfTextExtractor extractor = mock(IPdfTextExtractor.class);
        var processor = new DocumentExtractionProcessor(documents, reservations, storage, extractor,
                new ExtractionCommitService(mongo, transactions, new ExtractedPagesRepository(mongo)), 1048576,
                new ExtractionMessageAuditRepository(mongo));
        assertThrows(com.linh.document.exception.DocumentException.class, () -> processor.process(reservation));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals("FAILED", ledger.getString("state"));
        assertEquals(5, ledger.getInteger("attemptCount"));
        assertEquals(5L, ledger.getLong("fencingToken"));
        assertEquals("RETRY_EXHAUSTED", ledger.getString("terminalReason"));
        assertEquals("PROCESSING", mongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
        Document source = reservation.get("reservationSource", Document.class);
        Document audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        assertEquals("TERMINAL", audit.getString("decision"));
        assertEquals("RETRY_EXHAUSTED", audit.get("terminalDecision", Document.class).getString("reason"));
        Document terminalIntent = mongo.getCollection("extraction_publication_intents").find(new Document("_id", job)).first();
        assertEquals("PENDING", terminalIntent.get("terminalPublication", Document.class).getString("state"));
        assertEquals("RETRY_EXHAUSTED", terminalIntent.get("deadLetterPublication", Document.class).getString("reason"));
        assertEquals("PENDING", terminalIntent.get("deadLetterPublication", Document.class).getString("state"));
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
