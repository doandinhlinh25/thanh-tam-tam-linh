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
