package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;

import com.linh.document.utils.IngestionJobIds;
import java.net.URI;
import java.util.UUID;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.transaction.support.TransactionTemplate;

/** Kiểm tra chuẩn bị identity bằng transaction MongoDB sandbox. */
class PreparedAttemptServiceTest {
    private static SimpleMongoClientDatabaseFactory factory;
    private static MongoTemplate mongo;
    private static PreparedAttemptService service;

    @BeforeAll static void connect() {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null, "Dedicated MongoDB fixture required");
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        assertEquals("/d03_pages_fixture", URI.create(uri).getPath());
        factory = new SimpleMongoClientDatabaseFactory(uri);
        mongo = new MongoTemplate(factory);
        service = new PreparedAttemptService(mongo, new TransactionTemplate(new MongoTransactionManager(factory)));
    }

    @AfterAll static void close() throws Exception { if (factory != null) factory.destroy(); }

    @Test void preparesOneDurableIdentityWithoutSpendingAttempt() {
        String document = UUID.randomUUID().toString();
        String tenant = "prepared-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String attempt = "attempt-" + document;
        fixture(tenant, document, job, 2, "FAILED");
        assertTrue(service.prepare(tenant, document, 1, job, attempt, "actor", "key"));
        assertTrue(service.prepare(tenant, document, 1, job, attempt, "actor", "key"));
        assertThrows(IllegalStateException.class, () -> service.prepare(tenant, document, 1, job, attempt, "other", "key"));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals(2, ledger.getInteger("attemptCount"));
        assertEquals(2L, ledger.getLong("fencingToken"));
        assertEquals(attempt, ledger.getString("preparedAttemptId"));
        assertEquals(attempt, mongo.getCollection("extraction_publication_intents").find(new Document("_id", job)).first().getString("preparedAttemptId"));
        assertEquals(1, mongo.getCollection("ingestion_attempts").countDocuments(new Document("_id", attempt)));
        assertEquals("PREPARED", mongo.getCollection("ingestion_attempts").find(new Document("_id", attempt)).first().getString("status"));
        assertEquals(0, mongo.getCollection("ingestion_outbox").countDocuments(new Document("jobId", job)));
        assertEquals("FAILED", mongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
        var reservation = new ExtractionReservationService(mongo, new TransactionTemplate(new MongoTransactionManager(factory)));
        assertTrue(reservation.reserveWithSource(tenant, document, 1, job, "worker", attempt,
                60000, 5000, 5, "document-ingestion", "prepared-" + document, "1-0").isEmpty());
        assertTrue(reservation.reservePreparedWithSource(tenant, document, 1, job, "worker", "wrong-" + document,
                60000, 5000, 5, "document-ingestion", "prepared-" + document, "1-0").isEmpty());
        mongo.getCollection("documents").updateOne(new Document("_id", document),
                new Document("$set", new Document("status", "QUEUED")));
        mongo.getCollection("ingestion_jobs").updateOne(new Document("_id", job),
                new Document("$set", new Document("status", "QUEUED")));
        // Explicit fixture confirmation: no Redis durability claim is made by this repository test.
        mongo.getCollection("extraction_publication_intents").updateOne(new Document("_id", job),
                new Document("$set", new Document("retryPublicationState", "CONFIRMED").append("retryPublicationId", attempt)));
        Document granted = reservation.reservePreparedWithSource(tenant, document, 1, job, "worker", attempt,
                60000, 5000, 5, "document-ingestion", "prepared-" + document, "1-0").orElseThrow();
        assertEquals(3, granted.getInteger("attemptCount"));
        assertEquals(3L, granted.getLong("fencingToken"));
        Document repeated = reservation.reservePreparedWithSource(tenant, document, 1, job, "worker", attempt,
                60000, 5000, 5, "document-ingestion", "prepared-" + document, "1-0").orElseThrow();
        assertEquals(3, repeated.getInteger("attemptCount"));
        assertEquals(3L, repeated.getLong("fencingToken"));
        assertEquals(1, repeated.getList("reservationHistory", Document.class).size());
        assertTrue(reservation.reserveWithSource(tenant, document, 1, job, "worker", attempt,
                60000, 5000, 5, "document-ingestion", "prepared-" + document, "1-0").isEmpty());
        assertEquals("PROCESSING", mongo.getCollection("ingestion_attempts").find(new Document("_id", attempt)).first().getString("status"));
        assertTrue(service.prepare(tenant, document, 1, job, attempt, "actor", "key"));
        assertEquals(3, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
    }

    @Test void exhaustionAndLifecycleChangeNeverLeavePreparedRecords() {
        String document = UUID.randomUUID().toString();
        String tenant = "prepared-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        fixture(tenant, document, job, 5, "FAILED");
        assertFalse(service.prepare(tenant, document, 1, job, "exhausted-" + document, "actor", "key"));
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job),
                new Document("$set", new Document("attemptCount", 2)));
        mongo.getCollection("documents").updateOne(new Document("_id", document),
                new Document("$set", new Document("status", "DELETING")));
        assertThrows(IllegalStateException.class, () -> service.prepare(tenant, document, 1, job, "stale-" + document, "actor", "key"));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertFalse(ledger.containsKey("preparedAttemptId"));
        assertEquals(5L, ledger.getLong("fencingToken"));
        assertEquals(0, mongo.getCollection("ingestion_attempts").countDocuments(new Document("jobId", job)));
        assertFalse(mongo.getCollection("extraction_publication_intents").find(new Document("_id", job)).first().containsKey("preparedAttemptId"));
    }

    @Test void unresolvedPublicationRollsBackEveryPreparationWrite() {
        String document = UUID.randomUUID().toString();
        String tenant = "prepared-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        fixture(tenant, document, job, 2, "FAILED");
        mongo.getCollection("extraction_publication_intents").updateOne(new Document("_id", job),
                new Document("$set", new Document("state", "RECONCILIATION_REQUIRED")));
        assertThrows(IllegalStateException.class,
                () -> service.prepare(tenant, document, 1, job, "attempt-" + document, "actor", "key"));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertFalse(ledger.containsKey("preparedAttemptId"));
        assertEquals(2, ledger.getInteger("attemptCount"));
        assertEquals(2L, ledger.getLong("fencingToken"));
        assertFalse(mongo.getCollection("documents").find(new Document("_id", document)).first().containsKey("extractionRevision"));
        assertFalse(mongo.getCollection("ingestion_jobs").find(new Document("_id", job)).first().containsKey("extractionRevision"));
        assertEquals(0, mongo.getCollection("ingestion_attempts").countDocuments(new Document("jobId", job)));
    }

    @Test void fencingPreparedOperationFinishesOnlyItsExecutionAttempt() { exerciseFencedProjection(false); }
    @Test void inconsistentPreparedProjectionRollsBackTheFence() { exerciseFencedProjection(true); }

    @Test void fencedPreparedAttemptCanBeReplacedWithoutResettingBudget() {
        String document = UUID.randomUUID().toString();
        String tenant = "fenced-retry-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String first = "first-" + document;
        String second = "second-" + document;
        String group = "fenced-retry-" + document;
        fixture(tenant, document, job, 2, "FAILED");
        assertTrue(service.prepare(tenant, document, 1, job, first, "actor", "key1"));
        mongo.getCollection("documents").updateOne(new Document("_id", document), new Document("$set", new Document("status", "QUEUED")));
        mongo.getCollection("ingestion_jobs").updateOne(new Document("_id", job), new Document("$set", new Document("status", "QUEUED")));
        mongo.getCollection("extraction_publication_intents").updateOne(new Document("_id", job), new Document("$set",
                new Document("retryPublicationState", "CONFIRMED").append("retryPublicationId", first)));
        var reservations = new ExtractionReservationService(mongo, new TransactionTemplate(new MongoTransactionManager(factory)));
        Document reserved = reservations.reservePreparedWithSource(tenant, document, 1, job, "worker", first,
                60000, 5000, 5, "document-ingestion", group, "1-0").orElseThrow();
        long fence = reserved.getLong("fencingToken");
        assertTrue(reservations.prepareCommit(tenant, document, 1, job, "worker", first, fence));
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job),
                new Document("$set", new Document("leaseUntil", new java.util.Date(0))));
        Document source = new Document("stream", "document-ingestion").append("group", group).append("messageId", "1-0");
        assertTrue(reservations.fenceExpiredPrepared(tenant, document, 1, job, "worker", first, fence, source));
        // Synthetic lifecycle transition only: runtime failure classification remains a separate dependency.
        mongo.getCollection("documents").updateOne(new Document("_id", document), new Document("$set", new Document("status", "FAILED")));
        mongo.getCollection("ingestion_jobs").updateOne(new Document("_id", job), new Document("$set", new Document("status", "FAILED")));
        mongo.getCollection("extraction_publication_intents").updateOne(new Document("_id", job),
                new Document("$set", new Document("retryPublicationState", "RECONCILIATION_REQUIRED")));
        assertFalse(service.prepare(tenant, document, 1, job, second, "actor", "key2"));
        assertEquals(first, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getString("preparedAttemptId"));
        mongo.getCollection("extraction_publication_intents").updateOne(new Document("_id", job),
                new Document("$set", new Document("retryPublicationState", "CONFIRMED")));
        assertThrows(IllegalStateException.class, () -> service.prepare(tenant, document, 1, job, second, "actor", "key1"));
        assertEquals(first, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getString("preparedAttemptId"));
        assertFalse(service.prepare(tenant, document, 1, job, second, "actor", "key2"));
        assertEquals(first, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getString("preparedAttemptId"));
        assertFalse(mongo.getCollection("extraction_publication_intents").find(new Document("_id", job)).first().containsKey("retryPublicationHistory"));
        // Move the synthetic deadline into the past; this does not model waiting in production.
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job),
                new Document("$set", new Document("nextEligibleAt", new java.util.Date(0))));
        assertTrue(service.prepare(tenant, document, 1, job, second, "actor", "key2"));
        assertTrue(service.prepare(tenant, document, 1, job, second, "actor", "key2"));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        Document intent = mongo.getCollection("extraction_publication_intents").find(new Document("_id", job)).first();
        assertEquals(3, ledger.getInteger("attemptCount"));
        assertEquals(3L, ledger.getLong("fencingToken"));
        assertEquals(second, ledger.getString("preparedAttemptId"));
        assertEquals(1, ledger.getList("reservationHistory", Document.class).size());
        assertEquals(first, intent.getList("retryPublicationHistory", Document.class).get(0).getString("publicationId"));
        assertEquals(second, intent.getString("preparedAttemptId"));
        assertFalse(intent.containsKey("retryPublicationState"));
        assertEquals("FAILED", mongo.getCollection("ingestion_attempts").find(new Document("_id", first)).first().getString("status"));
        assertEquals("PREPARED", mongo.getCollection("ingestion_attempts").find(new Document("_id", second)).first().getString("status"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
    }

    @Test void storageFailureFencesPreparedExecutionAndRetainsBudgetForNextIdentity() {
        String document = UUID.randomUUID().toString();
        String tenant = "storage-retry-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String first = "first-" + document;
        String second = "second-" + document;
        String group = "storage-retry-" + document;
        fixture(tenant, document, job, 1, "FAILED");
        assertTrue(service.prepare(tenant, document, 1, job, first, "actor", "key1"));
        mongo.getCollection("documents").updateOne(new Document("_id", document), new Document("$set", new Document("status", "QUEUED")));
        mongo.getCollection("ingestion_jobs").updateOne(new Document("_id", job), new Document("$set", new Document("status", "QUEUED")));
        mongo.getCollection("extraction_publication_intents").updateOne(new Document("_id", job), new Document("$set",
                new Document("retryPublicationState", "CONFIRMED").append("retryPublicationId", first)));
        var reservations = new ExtractionReservationService(mongo, new TransactionTemplate(new MongoTransactionManager(factory)));
        Document reserved = reservations.reservePreparedWithSource(tenant, document, 1, job, "worker", first,
                60000, 5000, 5, "document-ingestion", group, "1-0").orElseThrow();
        assertTrue(reservations.decideStorageConnectionRetry(reserved));
        assertFalse(reservations.decideStorageConnectionRetry(reserved));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals("RETRY_WAIT", ledger.getString("state"));
        assertEquals("FENCED", ledger.getString("commitPhase"));
        assertEquals(2, ledger.getInteger("attemptCount"));
        assertEquals(2L, ledger.getLong("fencingToken"));
        assertEquals(15000L, ledger.getDate("nextEligibleAt").getTime() - ledger.getDate("retryDecisionAt").getTime());
        Document oldAttempt = mongo.getCollection("ingestion_attempts").find(new Document("_id", first)).first();
        assertEquals("FAILED", oldAttempt.getString("status"));
        assertEquals("STORAGE_CONNECTION_UNAVAILABLE", oldAttempt.getString("failureCode"));
        // Synthetic lifecycle and deadline setup only; automatic scheduling is not asserted here.
        mongo.getCollection("documents").updateOne(new Document("_id", document), new Document("$set", new Document("status", "FAILED")));
        mongo.getCollection("ingestion_jobs").updateOne(new Document("_id", job), new Document("$set", new Document("status", "FAILED")));
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job),
                new Document("$set", new Document("nextEligibleAt", new java.util.Date(0))));
        assertTrue(service.prepare(tenant, document, 1, job, second, "actor", "key2"));
        ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals(2, ledger.getInteger("attemptCount"));
        assertEquals(2L, ledger.getLong("fencingToken"));
        assertEquals(second, ledger.getString("preparedAttemptId"));
        assertEquals(1, ledger.getList("reservationHistory", Document.class).size());
        assertEquals("PREPARED", mongo.getCollection("ingestion_attempts").find(new Document("_id", second)).first().getString("status"));
    }

    private void exerciseFencedProjection(boolean inconsistent) {
        String document = UUID.randomUUID().toString();
        String tenant = "fenced-projection-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String attempt = "attempt-" + document;
        String group = "fenced-" + document;
        fixture(tenant, document, job, 2, "FAILED");
        assertTrue(service.prepare(tenant, document, 1, job, attempt, "actor", "key"));
        mongo.getCollection("documents").updateOne(new Document("_id", document), new Document("$set", new Document("status", "QUEUED")));
        mongo.getCollection("ingestion_jobs").updateOne(new Document("_id", job), new Document("$set", new Document("status", "QUEUED")));
        mongo.getCollection("extraction_publication_intents").updateOne(new Document("_id", job), new Document("$set",
                new Document("retryPublicationState", "CONFIRMED").append("retryPublicationId", attempt)));
        var reservations = new ExtractionReservationService(mongo, new TransactionTemplate(new MongoTransactionManager(factory)));
        Document reserved = reservations.reservePreparedWithSource(tenant, document, 1, job, "worker", attempt,
                60000, 5000, 5, "document-ingestion", group, "1-0").orElseThrow();
        long fence = reserved.getLong("fencingToken");
        assertTrue(reservations.prepareCommit(tenant, document, 1, job, "worker", attempt, fence));
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job),
                new Document("$set", new Document("leaseUntil", new java.util.Date(0))));
        if (inconsistent) mongo.getCollection("ingestion_attempts").updateOne(new Document("_id", attempt),
                new Document("$set", new Document("ownerId", "other-worker")));
        Document source = new Document("stream", "document-ingestion").append("group", group).append("messageId", "1-0");
        if (inconsistent) {
            assertThrows(IllegalStateException.class, () -> reservations.fenceExpiredPrepared(tenant, document, 1, job,
                    "worker", attempt, fence, source));
        } else {
            assertTrue(reservations.fenceExpiredPrepared(tenant, document, 1, job, "worker", attempt, fence, source));
        }
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        Document projection = mongo.getCollection("ingestion_attempts").find(new Document("_id", attempt)).first();
        assertEquals(inconsistent ? "PREPARED" : "FENCED", ledger.getString("commitPhase"));
        assertEquals(inconsistent ? "PROCESSING" : "RETRY_WAIT", ledger.getString("state"));
        assertEquals(3, ledger.getInteger("attemptCount"));
        assertEquals(3L, ledger.getLong("fencingToken"));
        assertEquals(inconsistent ? "PROCESSING" : "FAILED", projection.getString("status"));
        if (!inconsistent) {
            assertEquals("WORKER_LEASE_EXPIRED", projection.getString("failureCode"));
            assertNotNull(projection.getDate("finishedAt"));
            assertTrue(mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first()
                    .getList("unresolvedReasons", String.class).contains("OPERATION_FENCED"));
        }
        assertEquals("PROCESSING", mongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
        assertEquals("PROCESSING", mongo.getCollection("ingestion_jobs").find(new Document("_id", job)).first().getString("status"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
    }

    private void fixture(String tenant, String document, String job, int count, String status) {
        mongo.getCollection("documents").insertOne(new Document("_id", document).append("tenantId", tenant)
                .append("documentVersion", 1).append("status", status));
        mongo.getCollection("ingestion_jobs").insertOne(new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", 1).append("status", status));
        mongo.getCollection("extraction_message_attempts").insertOne(new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", 1).append("registration", "D03_REGISTERED")
                .append("state", "RETRY_WAIT").append("attemptCount", count).append("fencingToken", (long) count)
                .append("nextEligibleAt", new java.util.Date(0)));
        mongo.getCollection("extraction_publication_intents").insertOne(new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", 1).append("state", "CONFIRMED"));
    }
}
