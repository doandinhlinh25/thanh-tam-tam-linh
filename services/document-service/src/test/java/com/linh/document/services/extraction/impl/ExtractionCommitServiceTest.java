package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.linh.document.repository.ExtractedPagesRepository;
import com.linh.document.services.extraction.ExtractedPage;
import com.mongodb.MongoWriteException;
import java.net.URI;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.bson.Document;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.transaction.support.TransactionTemplate;

/** Integration tests trên replica set riêng, sử dụng dữ liệu tổng hợp. */
class ExtractionCommitServiceTest {
    private static final Set<Integer> BSON_OBJECT_TOO_LARGE_ERROR_CODES = Set.of(10334, 17419, 17420);
    private static final String PROCESSING_STATUS = "PROCESSING";
    private static final String WORKER_ID = "worker-a";
    private static final long INITIAL_FENCING_TOKEN = 1L;
    private static SimpleMongoClientDatabaseFactory factory;
    private static MongoTemplate mongo;
    private static ExtractionCommitService service;

    @BeforeAll
    static void setup() {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null, "Dedicated loopback MongoDB fixture required");
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        assertEquals("/d03_pages_fixture", URI.create(uri).getPath());
        factory = new SimpleMongoClientDatabaseFactory(uri);
        mongo = new MongoTemplate(factory);
        ExtractedPagesRepository pages = new ExtractedPagesRepository(mongo);
        pages.initializeIndexes();
        service = new ExtractionCommitService(mongo,
                new TransactionTemplate(new MongoTransactionManager(factory)), pages);
    }

    @AfterAll
    static void close() throws Exception {
        if (factory != null) factory.destroy();
    }

    private String fixture(String state, String token, Instant lease) {
        String id = UUID.randomUUID().toString();
        token = token + id;
        mongo.getCollection("documents").insertOne(new Document("_id", id).append("tenantId", "tenant-a")
                .append("documentVersion", 1).append("status", state));
        mongo.getCollection("ingestion_jobs").insertOne(new Document("_id", id).append("tenantId", "tenant-a")
                .append("documentId", id).append("documentVersion", 1).append("status", "PROCESSING")
                .append("attemptToken", token).append("ownerId", "worker-a").append("fencingToken", 1L));
        mongo.getCollection("extraction_message_attempts").insertOne(new Document("_id", id)
                .append("tenantId", "tenant-a").append("documentId", id).append("documentVersion", 1)
                .append("state", "PROCESSING").append("registration", "D03_REGISTERED")
                .append("commitPhase", "PREPARED").append("commitOperationId", token)
                .append("attemptToken", token).append("reservationId", token)
                .append("ownerId", "worker-a").append("fencingToken", 1L).append("leaseUntil", Date.from(lease))
                .append("reservationSource", new Document("stream", "document-ingestion").append("group", "fixture").append("messageId", id)));
        return id;
    }

    private static boolean hasMongoWriteErrorCode(Throwable failure, Set<Integer> errorCodes) {
        Throwable cause = failure;
        while (cause != null) {
            if (cause instanceof MongoWriteException mongoWriteException
                    && errorCodes.contains(mongoWriteException.getError().getCode())) {
                return true;
            }
            cause = cause.getCause();
        }
        return false;
    }


    @Test
    void multiplePagesMayExceedOneBsonDocumentInTotal() {
        int maximum = mongo.executeCommand(new Document("hello", 1)).getInteger("maxBsonObjectSize");
        int pageCharacters = (maximum / 2 / 3) + 1024;
        String text = "ệ".repeat(pageCharacters);
        String id = fixture("PROCESSING", "token-a", Instant.now().plusSeconds(120));

        service.commitSourceBound("tenant-a", id, 1, id, "token-a" + id, "worker-a", 1,
                List.of(new ExtractedPage(1, text), new ExtractedPage(2, text)));

        assertEquals(2, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        assertEquals(2, mongo.getCollection("documents").find(new Document("_id", id)).first().getInteger("pageCount"));
        assertEquals("EXTRACTED", mongo.getCollection("extraction_message_attempts")
                .find(new Document("_id", id)).first().getString("state"));
    }

    @Test
    void oversizedPageRollsBackAllWritesAndPreservesOwnership() {
        int maximum = mongo.executeCommand(new Document("hello", 1)).getInteger("maxBsonObjectSize");
        String oversized = "x".repeat(maximum);
        String id = fixture("PROCESSING", "token-a", Instant.now().plusSeconds(120));
        Document page = new Document("tenantId", "tenant-a").append("documentId", id)
                .append("documentVersion", 1).append("pageNumber", 1).append("extractedText", "previous");
        mongo.getCollection("extracted_pages").insertOne(page);

        RuntimeException failure = assertThrows(RuntimeException.class, () -> service.commitSourceBound("tenant-a", id, 1, id,
                "token-a" + id, "worker-a", 1,
                List.of(new ExtractedPage(1, "replacement"), new ExtractedPage(2, oversized))));
        assertTrue(hasMongoWriteErrorCode(failure, BSON_OBJECT_TOO_LARGE_ERROR_CODES), failure.toString());

        Document saved = mongo.getCollection("extracted_pages").find(new Document("documentId", id)).first();
        assertEquals("previous", saved.getString("extractedText"));
        assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        Document attempt = mongo.getCollection("extraction_message_attempts").find(new Document("_id", id)).first();
        assertEquals(PROCESSING_STATUS, attempt.getString("state"));
        assertEquals(INITIAL_FENCING_TOKEN, attempt.getLong("fencingToken"));
        assertEquals(WORKER_ID, attempt.getString("ownerId"));
        Document job = mongo.getCollection("ingestion_jobs").find(new Document("_id", id)).first();
        assertEquals(PROCESSING_STATUS, job.getString("status"));
        assertEquals(WORKER_ID, job.getString("ownerId"));
        assertEquals(INITIAL_FENCING_TOKEN, job.getLong("fencingToken"));
        assertEquals(null, mongo.getCollection("documents").find(new Document("_id", id)).first().get("pageCount"));
        assertEquals(0, mongo.getCollection("extraction_message_audit").countDocuments(new Document("documentId", id)));
    }


    @Test
    void metadataAtBsonBoundaryPreservesPreviousDocumentOnTransactionFailure() {
        int maximum = mongo.executeCommand(new Document("hello", 1)).getInteger("maxBsonObjectSize");
        String id = fixture("PROCESSING", "token-a", Instant.now().plusSeconds(120));
        String metadata = "m".repeat(maximum - 4096);
        var transactions = new TransactionTemplate(new MongoTransactionManager(factory));
        transactions.executeWithoutResult(status -> mongo.getCollection("documents").updateOne(
                new Document("_id", id), new Document("$set", new Document("metadata", metadata))));

        String oversized = "m".repeat(maximum);
        RuntimeException failure = assertThrows(RuntimeException.class, () -> transactions.executeWithoutResult(status -> {
            mongo.getCollection("documents").updateOne(new Document("_id", id),
                    new Document("$set", new Document("status", "DELETING")));
            mongo.getCollection("documents").updateOne(new Document("_id", id),
                    new Document("$set", new Document("metadata", oversized)));
        }));
        assertTrue(hasMongoWriteErrorCode(failure, BSON_OBJECT_TOO_LARGE_ERROR_CODES), failure.toString());
        Document saved = mongo.getCollection("documents").find(new Document("_id", id)).first();
        assertEquals("PROCESSING", saved.getString("status"));
        assertEquals(metadata, saved.getString("metadata"));
        assertEquals("PROCESSING", mongo.getCollection("extraction_message_attempts")
                .find(new Document("_id", id)).first().getString("state"));
    }

    @Test
    void successfulCommitStoresPagesAndKeepsProcessing() {
        String id = fixture("PROCESSING", "token-a", Instant.now().plusSeconds(60));
        service.commit("tenant-a", id, 1, id, "token-a" + id, "worker-a", 1, List.of(new ExtractedPage(1, "Việt")));
        assertEquals("PROCESSING", mongo.getCollection("documents").find(new Document("_id", id)).first().getString("status"));
        assertEquals("EXTRACTED", mongo.getCollection("extraction_message_attempts").find(new Document("_id", id)).first().getString("state"));
        assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        assertThrows(IllegalStateException.class, () -> service.commit("tenant-a", id, 1, id, "token-a" + id, "worker-a", 1, List.of(new ExtractedPage(1, "Việt"))));
    }

    @Test
    void sourceBoundSuccessAndAuditCommitAtomically() {
        String id = fixture("PROCESSING", "token-a", Instant.now().plusSeconds(60));
        Document source = new Document("stream", "document-ingestion").append("group", "test-group")
                .append("messageId", id);
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", id),
                new Document("$set", new Document("reservationSource", source)));
        service.commit("tenant-a", id, 1, id, "token-a" + id, "worker-a", 1, List.of(new ExtractedPage(1, "synthetic")));
        Document audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        assertEquals("EXTRACTION_COMMITTED", audit.getString("decision"));
        assertEquals("tenant-a", audit.getString("tenantId"));
        assertEquals(id, audit.getString("documentId"));
        assertEquals("token-a" + id, audit.getString("reservationId"));
        assertEquals(1L, audit.getLong("fencingToken"));
        assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
    }

    @Test
    void duplicateAuditIdentityRollsBackPagesAndAttemptCompletion() {
        String id = fixture("PROCESSING", "token-a", Instant.now().plusSeconds(60));
        Document source = new Document("stream", "document-ingestion").append("group", "test-group")
                .append("messageId", id);
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", id),
                new Document("$set", new Document("reservationSource", source)));
        mongo.getCollection("extraction_message_audit").insertOne(new Document("_id", source));
        assertThrows(RuntimeException.class, () -> service.commit("tenant-a", id, 1, id,
                "token-a" + id, "worker-a", 1, List.of(new ExtractedPage(1, "synthetic"))));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        assertEquals("PROCESSING", mongo.getCollection("extraction_message_attempts").find(new Document("_id", id)).first().getString("state"));
        assertEquals(null, mongo.getCollection("documents").find(new Document("_id", id)).first().get("pageCount"));
    }

    @Test
    void directCommitWithoutPrepareIsRejectedWithoutSideEffects() {
        String id = fixture("PROCESSING", "token-a", Instant.now().plusSeconds(60));
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", id),
                new Document("$unset", new Document("commitPhase", "").append("commitOperationId", "")));
        assertThrows(IllegalStateException.class, () -> service.commit("tenant-a", id, 1, id,
                "token-a" + id, "worker-a", 1, List.of(new ExtractedPage(1, "synthetic"))));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        assertEquals("PROCESSING", mongo.getCollection("extraction_message_attempts").find(new Document("_id", id)).first().getString("state"));
        assertEquals(null, mongo.getCollection("documents").find(new Document("_id", id)).first().get("pageCount"));
        assertEquals(0, mongo.getCollection("extraction_message_audit").countDocuments(new Document("documentId", id)));
    }

    @Test
    void sourceBoundWorkerCommitRejectsMissingSourceAndRollsBack() {
        String id = fixture("PROCESSING", "token-a", Instant.now().plusSeconds(60));
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", id),
                new Document("$unset", new Document("reservationSource", "")));
        assertThrows(IllegalStateException.class, () -> service.commitSourceBound("tenant-a", id, 1, id,
                "token-a" + id, "worker-a", 1, List.of(new ExtractedPage(1, "synthetic"))));
        assertThrows(IllegalStateException.class, () -> service.commit("tenant-a", id, 1, id,
                "token-a" + id, "worker-a", 1, List.of(new ExtractedPage(1, "synthetic"))));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        assertEquals("PROCESSING", mongo.getCollection("extraction_message_attempts").find(new Document("_id", id)).first().getString("state"));
        assertEquals(null, mongo.getCollection("documents").find(new Document("_id", id)).first().get("pageCount"));
        assertEquals(0, mongo.getCollection("extraction_message_audit").countDocuments(new Document("documentId", id)));
    }

    @Test
    void matchingObservationPromotesWithoutLosingHistory() {
        String id = fixture("PROCESSING", "token-a", Instant.now().plusSeconds(60));
        String token = "token-a" + id;
        Document source = new Document("stream", "document-ingestion").append("group", "test-group").append("messageId", id);
        Date observed = Date.from(Instant.now());
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", id),
                new Document("$set", new Document("reservationSource", source)));
        mongo.getCollection("extraction_message_audit").insertOne(new Document("_id", source)
                .append("tenantId", "tenant-a").append("documentId", id).append("documentVersion", 1)
                .append("jobId", id).append("decision", "OBSERVED").append("observedAt", observed));
        service.commitSourceBound("tenant-a", id, 1, id, token, "worker-a", 1, List.of(new ExtractedPage(1, "synthetic")));
        Document audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        assertEquals("EXTRACTION_COMMITTED", audit.getString("decision"));
        assertEquals(observed, audit.getDate("observedAt"));
        assertEquals(token, audit.getString("reservationId"));
        assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        assertThrows(IllegalStateException.class, () -> service.commitSourceBound("tenant-a", id, 1, id, token,
                "worker-a", 1, List.of(new ExtractedPage(1, "replacement"))));
        assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        assertEquals("EXTRACTION_COMMITTED", mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first().getString("decision"));
    }

    @Test
    void staleTokenExpiredLeaseOrDeletedDocumentCannotCommit() {
        String stale = fixture("PROCESSING", "new-token", Instant.now().plusSeconds(60));
        String expired = fixture("PROCESSING", "token-a", Instant.now().minusSeconds(1));
        String deleted = fixture("DELETED", "token-a", Instant.now().plusSeconds(60));
        assertThrows(IllegalStateException.class, () -> service.commit("tenant-a", stale, 1, stale, "old-token", "worker-a", 1, List.of(new ExtractedPage(1, "x"))));
        assertThrows(IllegalStateException.class, () -> service.commit("tenant-a", expired, 1, expired, "token-a" + expired, "worker-a", 1, List.of(new ExtractedPage(1, "x"))));
        assertThrows(IllegalStateException.class, () -> service.commit("tenant-a", deleted, 1, deleted, "token-a" + deleted, "worker-a", 1, List.of(new ExtractedPage(1, "x"))));
        assertEquals("PROCESSING", mongo.getCollection("extraction_message_attempts").find(new Document("_id", deleted)).first().getString("state"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", deleted)));
    }

    @Test
    void simulatedLostResponseAfterCommitRecoversOperationIdentity() throws Exception {
        String id = fixture("PROCESSING", "token-a", Instant.now().plusSeconds(60));
        var template = new TransactionTemplate(new MongoTransactionManager(factory)) {
            private boolean first = true;
            @Override public <T> T execute(org.springframework.transaction.support.TransactionCallback<T> callback) {
                T result = super.execute(callback);
                if (first) {
                    first = false;
                    com.mongodb.MongoException lost = new com.mongodb.MongoException("simulated response loss after commit");
                    lost.addLabel("UnknownTransactionCommitResult");
                    throw lost;
                }
                return result;
            }
        };
        ExtractionCommitService recovering = new ExtractionCommitService(mongo, template, new ExtractedPagesRepository(mongo));
        recovering.commit("tenant-a", id, 1, id, "token-a" + id, "worker-a", 1,
                List.of(new ExtractedPage(1, "Việt"), new ExtractedPage(2, "")));
        var independent = new SimpleMongoClientDatabaseFactory(System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI"));
        try {
            MongoTemplate reader = new MongoTemplate(independent);
            Document attempt = reader.getCollection("extraction_message_attempts").find(new Document("_id", id)).first();
            assertEquals("token-a" + id, attempt.getString("extractionOperationId"));
            assertEquals("EXTRACTED", attempt.getString("state"));
            assertEquals(2, reader.getCollection("extracted_pages").countDocuments(
                    new Document("documentId", id).append("extractionOperationId", "token-a" + id)));
        } finally { independent.destroy(); }
    }

    @Test
    void sourceAuditIsReconciledAfterSimulatedCommitResponseLoss() {
        String id = fixture("PROCESSING", "token-a", Instant.now().plusSeconds(60));
        Document source = new Document("stream", "document-ingestion").append("group", "recovery-group")
                .append("messageId", id);
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", id),
                new Document("$set", new Document("reservationSource", source)));
        var template = new TransactionTemplate(new MongoTransactionManager(factory)) {
            @Override public <T> T execute(org.springframework.transaction.support.TransactionCallback<T> callback) {
                T result = super.execute(callback);
                com.mongodb.MongoException lost = new com.mongodb.MongoException("simulated loss after commit");
                lost.addLabel("UnknownTransactionCommitResult");
                throw lost;
            }
        };
        var recovering = new ExtractionCommitService(mongo, template, new ExtractedPagesRepository(mongo));
        recovering.commit("tenant-a", id, 1, id, "token-a" + id, "worker-a", 1,
                List.of(new ExtractedPage(1, "synthetic")));
        assertEquals(1, mongo.getCollection("extraction_message_audit").countDocuments(new Document("_id", source)));
        assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        assertEquals("EXTRACTED", mongo.getCollection("extraction_message_attempts").find(new Document("_id", id)).first().getString("state"));
    }

    @Test
    void sourceBoundUnknownCommitDoesNotConfirmIfSourceDisappears() {
        String id = fixture("PROCESSING", "token-a", Instant.now().plusSeconds(60));
        Document source = new Document("stream", "document-ingestion").append("group", "source-loss")
                .append("messageId", id);
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", id),
                new Document("$set", new Document("reservationSource", source)));
        var template = new TransactionTemplate(new MongoTransactionManager(factory)) {
            @Override public <T> T execute(org.springframework.transaction.support.TransactionCallback<T> callback) {
                T result = super.execute(callback);
                mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", id),
                        new Document("$unset", new Document("reservationSource", "")));
                com.mongodb.MongoException lost = new com.mongodb.MongoException("simulated loss after commit");
                lost.addLabel("UnknownTransactionCommitResult");
                throw lost;
            }
        };
        var recovering = new ExtractionCommitService(mongo, template, new ExtractedPagesRepository(mongo));
        assertThrows(RuntimeException.class, () -> recovering.commitSourceBound("tenant-a", id, 1, id,
                "token-a" + id, "worker-a", 1, List.of(new ExtractedPage(1, "synthetic"))));
        assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        assertEquals(1, mongo.getCollection("extraction_message_audit").countDocuments(new Document("_id", source)));
        assertEquals("EXTRACTED", mongo.getCollection("extraction_message_attempts").find(new Document("_id", id)).first().getString("state"));
    }

    @Test
    void committedOperationIsNotReportedAsRollbackAfterLifecycleChanges() {
        String id = fixture("PROCESSING", "token-a", Instant.now().plusSeconds(60));
        var template = new TransactionTemplate(new MongoTransactionManager(factory)) {
            @Override public <T> T execute(org.springframework.transaction.support.TransactionCallback<T> callback) {
                T result = super.execute(callback);
                mongo.getCollection("documents").updateOne(new Document("_id", id),
                        new Document("$set", new Document("status", "DELETED")));
                com.mongodb.MongoException lost = new com.mongodb.MongoException("simulated loss after commit");
                lost.addLabel("UnknownTransactionCommitResult");
                throw lost;
            }
        };
        ExtractionCommitService recovering = new ExtractionCommitService(mongo, template, new ExtractedPagesRepository(mongo));
        IllegalStateException result = assertThrows(IllegalStateException.class, () -> recovering.commit(
                "tenant-a", id, 1, id, "token-a" + id, "worker-a", 1, List.of(new ExtractedPage(1, "text"))));
        assertEquals("Extraction committed but current result is not verified usable", result.getMessage());
        assertEquals("EXTRACTED", mongo.getCollection("extraction_message_attempts")
                .find(new Document("_id", id)).first().getString("state"));
        assertEquals("DELETED", mongo.getCollection("documents").find(new Document("_id", id)).first().getString("status"));
    }
}
