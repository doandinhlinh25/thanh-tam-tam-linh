package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;
import java.net.URI;
import java.util.UUID;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.transaction.support.TransactionTemplate;
import com.linh.document.repository.ExtractedPagesRepository;
import com.linh.document.services.extraction.ExtractedPage;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/** Kiểm tra reservation trên MongoDB replica set sandbox. */
class ExtractionReservationServiceTest {
    private static SimpleMongoClientDatabaseFactory factory;
    private static MongoTemplate mongo;
    private static ExtractionReservationService service;
    private static ExtractionCommitService commits;

    @BeforeAll static void connect() {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null, "Dedicated loopback MongoDB fixture required");
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        assertEquals("/d03_pages_fixture", URI.create(uri).getPath());
        factory = new SimpleMongoClientDatabaseFactory(uri);
        mongo = new MongoTemplate(factory);
        service = new ExtractionReservationService(mongo,
                new TransactionTemplate(new MongoTransactionManager(factory)));
        ExtractedPagesRepository pages = new ExtractedPagesRepository(mongo);
        pages.initializeIndexes();
        commits = new ExtractionCommitService(mongo,
                new TransactionTemplate(new MongoTransactionManager(factory)), pages);
    }

    private static String job(String document) {
        return com.linh.document.utils.IngestionJobIds.forIdentity(document, 1);
    }

    @AfterAll static void close() throws Exception { if (factory != null) factory.destroy(); }

    @Test void retryDeadlinesAdvanceAndAttemptSixIsNeverGranted() {
        String id = registeredFixture();
        long[] expectedDelays = {5000, 15000, 30000, 60000, 60000};
        Document reservation;
        for (int index = 0; index < expectedDelays.length; index++) {
            reservation = service.reserve("t", id, 1, job(id), "worker", "scheduled-" + id + "-" + index,
                    60000, 5000, 5).orElseThrow();
            assertEquals(index + 1, reservation.getInteger("attemptCount"));
            assertEquals(index + 1L, reservation.getLong("fencingToken"));
            assertEquals(expectedDelays[index], reservation.getDate("nextEligibleAt").getTime()
                    - reservation.getDate("leaseUntil").getTime());
            assertTrue(service.renew("t", id, 1, job(id), "worker", "scheduled-" + id + "-" + index, 60000, 5000));
            reservation = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
            assertEquals(expectedDelays[index], reservation.getDate("nextEligibleAt").getTime()
                    - reservation.getDate("leaseUntil").getTime());
            assertEquals(index + 1, reservation.getInteger("attemptCount"));
            assertTrue(service.reserve("t", id, 1, job(id), "other", "premature-" + id + "-" + index,
                    60000, 5000, 5).isEmpty());
            mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job(id)),
                    new Document("$set", new Document("leaseUntil", new java.util.Date(0))
                            .append("nextEligibleAt", new java.util.Date(0))));
        }
        assertTrue(service.reserve("t", id, 1, job(id), "other", "sixth-" + id, 60000, 5000, 5).isEmpty());
        reservation = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
        assertEquals(5, reservation.getInteger("attemptCount"));
        assertEquals(5L, reservation.getLong("fencingToken"));
        assertEquals(5, reservation.getList("reservationHistory", Document.class).size());
    }

    @Test void uncommittedRegistrationIsInvisibleToIndependentMainClaim() throws Exception {
        String id = UUID.randomUUID().toString();
        String tenant = "registration-race-" + id;
        var input = new com.linh.document.entity.Documents(id, tenant, "course", "uploader", "race-" + id,
                "fixture.pdf", 1, "a".repeat(64), tenant + "/fixture.pdf", "COURSE", "UPLOADED", 1,
                null, null, null, null);
        String jobId = com.linh.document.utils.IngestionJobIds.forDocument(input);
        var transactions = new TransactionTemplate(new MongoTransactionManager(factory));
        var repository = new com.linh.document.repository.DocumentsRepository(mongo, transactions);
        var storage = org.mockito.Mockito.mock(com.linh.document.services.storage.IDocumentObjectStore.class);
        var operations = new com.linh.document.services.business.DocumentOperationsService(mongo, transactions, storage, true, true, true);
        var lifecycle = new com.linh.document.services.business.IngestionLifecycleService(mongo, transactions, operations, storage);
        CountDownLatch registrationWritten = new CountDownLatch(1);
        CountDownLatch releaseCommit = new CountDownLatch(1);
        try (var pool = Executors.newSingleThreadExecutor()) {
            var registration = pool.submit(() -> transactions.execute(status -> {
                assertNotNull(repository.createIfAbsent(input));
                registrationWritten.countDown();
                try {
                    if (!releaseCommit.await(20, TimeUnit.SECONDS)) throw new IllegalStateException("registration barrier timeout");
                } catch (InterruptedException error) {
                    Thread.currentThread().interrupt();
                    throw new IllegalStateException(error);
                }
                return true;
            }));
            try {
                assertTrue(registrationWritten.await(20, TimeUnit.SECONDS));
                var failure = assertThrows(com.linh.document.exception.DocumentException.class,
                        () -> lifecycle.claim(jobId, null));
                assertEquals("RESOURCE_NOT_FOUND", failure.code());
                assertEquals(0, mongo.getCollection("ingestion_attempts").countDocuments(new Document("jobId", jobId)));
                assertEquals(0, mongo.getCollection("extraction_message_attempts").countDocuments(new Document("_id", jobId)));
            } finally { releaseCommit.countDown(); }
            assertTrue(registration.get(30, TimeUnit.SECONDS));
        }
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", jobId)).first();
        assertEquals("D03_REGISTERED", ledger.getString("registration"));
        assertEquals(0, ledger.getInteger("attemptCount"));
        assertEquals(0L, ledger.getLong("fencingToken"));
        assertEquals(1, mongo.getCollection("ingestion_jobs").countDocuments(new Document("_id", jobId)));
        assertEquals(1, mongo.getCollection("extraction_publication_intents").countDocuments(new Document("_id", jobId)));
        assertEquals(0, mongo.getCollection("ingestion_attempts").countDocuments(new Document("jobId", jobId)));
        org.mockito.Mockito.verifyNoInteractions(storage);
    }

    @Test void mainClaimAndD03ReservationCompeteWithoutIndependentMainAttempt() throws Exception {
        String id = registeredFixture();
        var storage = org.mockito.Mockito.mock(com.linh.document.services.storage.IDocumentObjectStore.class);
        var transactions = new TransactionTemplate(new MongoTransactionManager(factory));
        var operations = new com.linh.document.services.business.DocumentOperationsService(mongo, transactions, storage, true, true, true);
        var lifecycle = new com.linh.document.services.business.IngestionLifecycleService(mongo, transactions, operations, storage);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var legacy = pool.submit(() -> {
                ready.countDown();
                if (!start.await(10, TimeUnit.SECONDS)) throw new IllegalStateException("barrier timeout");
                return assertThrows(com.linh.document.exception.DocumentException.class,
                        () -> lifecycle.claim(job(id), null)).code();
            });
            var d03 = pool.submit(() -> {
                ready.countDown();
                if (!start.await(10, TimeUnit.SECONDS)) throw new IllegalStateException("barrier timeout");
                return service.reserveWithSource("t", id, 1, job(id), "worker", "race-" + id,
                        60000, 5000, 5, "document-ingestion", "race-" + id, "1-0").orElseThrow();
            });
            assertTrue(ready.await(10, TimeUnit.SECONDS));
            start.countDown();
            assertEquals("PROCESSING_CONFLICT", legacy.get(30, TimeUnit.SECONDS));
            assertEquals(1, d03.get(30, TimeUnit.SECONDS).getInteger("attemptCount"));
        }
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
        assertEquals(1, ledger.getInteger("attemptCount"));
        assertEquals(1L, ledger.getLong("fencingToken"));
        assertEquals(1, ledger.getList("reservationHistory", Document.class).size());
        assertEquals(0, mongo.getCollection("ingestion_attempts").countDocuments(new Document("jobId", job(id))));
        assertEquals("PROCESSING", mongo.getCollection("documents").find(new Document("_id", id)).first().getString("status"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        org.mockito.Mockito.verifyNoInteractions(storage);
    }

    @Test void legacyTerminalEventCannotChangeARegisteredD03Document() {
        String id = registeredFixture();
        String legacyAttempt = "legacy-" + id;
        mongo.getCollection("ingestion_attempts").insertOne(new Document("_id", legacyAttempt).append("jobId", job(id))
                .append("tenantId", "t").append("documentId", id).append("documentVersion", 1).append("status", "PROCESSING"));
        mongo.getCollection("documents").updateOne(new Document("_id", id), new Document("$set",
                new Document("status", "PROCESSING").append("currentAttemptId", legacyAttempt)));
        var storage = org.mockito.Mockito.mock(com.linh.document.services.storage.IDocumentObjectStore.class);
        var transactions = new TransactionTemplate(new MongoTransactionManager(factory));
        var operations = new com.linh.document.services.business.DocumentOperationsService(mongo, transactions, storage, true, true, true);
        var lifecycle = new com.linh.document.services.business.IngestionLifecycleService(mongo, transactions, operations, storage);
        assertThrows(com.linh.document.exception.DocumentException.class, () -> lifecycle.event(job(id), legacyAttempt,
                "lease", "COMPLETED", 1, 0, null, true, legacyAttempt));
        assertEquals("PROCESSING", mongo.getCollection("documents").find(new Document("_id", id)).first().getString("status"));
        assertEquals("PROCESSING", mongo.getCollection("ingestion_attempts").find(new Document("_id", legacyAttempt)).first().getString("status"));
        assertEquals(0, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first().getInteger("attemptCount"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        assertEquals(0, mongo.getCollection("ingestion_outbox").countDocuments(new Document("jobId", job(id))));
    }

    @Test void registeredJobReservesOnceAndReplayKeepsSameBudget() {
        String id = UUID.randomUUID().toString();
        mongo.getCollection("documents").insertOne(new Document("_id", id).append("tenantId", "t")
                .append("documentVersion", 1).append("status", "QUEUED"));
        mongo.getCollection("ingestion_jobs").insertOne(new Document("_id", job(id)).append("tenantId", "t")
                .append("documentId", id).append("documentVersion", 1).append("status", "QUEUED"));
        mongo.getCollection("extraction_message_attempts").insertOne(new Document("_id", job(id))
                .append("tenantId", "t").append("documentId", id).append("documentVersion", 1)
                .append("registration", "D03_REGISTERED").append("state", "REGISTERED")
                .append("attemptCount", 0).append("fencingToken", 0L));
        Document first = service.reserve("t", id, 1, job(id), "worker-a", "reservation-" + id, 60000, 5000, 5).orElseThrow();
        assertEquals(1, first.getInteger("attemptCount"));
        assertEquals(1L, first.getLong("fencingToken"));
        assertFalse(service.renew("t", id, 1, job(id), "worker-b", "reservation-" + id, 60000, 5000));
        assertTrue(service.renew("t", id, 1, job(id), "worker-a", "reservation-" + id, 60000, 5000));
        assertEquals(1, service.reserve("t", id, 1, job(id), "worker-a", "reservation-" + id, 60000, 5000, 5)
                .orElseThrow().getInteger("attemptCount"));
        assertEquals(1L, service.reserve("t", id, 1, job(id), "worker-a", "reservation-" + id, 60000, 5000, 5)
                .orElseThrow().getLong("fencingToken"));
        assertTrue(service.reserve("t", id, 1, job(id), "worker-b", "other-" + id, 60000, 5000, 5).isEmpty());
        assertEquals("PROCESSING", mongo.getCollection("documents").find(new Document("_id", id)).first().getString("status"));
        assertEquals("reservation-" + id, mongo.getCollection("ingestion_jobs").find(new Document("_id", job(id))).first().getString("attemptToken"));
    }

    @Test void unknownRegistrationIsNeverCreated() {
        String id = UUID.randomUUID().toString();
        assertTrue(service.reserve("t", id, 1, job(id), "worker", "reservation-" + id, 60000, 5000, 5).isEmpty());
        assertEquals(0, mongo.getCollection("extraction_message_attempts").countDocuments(new Document("_id", job(id))));
        assertEquals(ExtractionReservationService.ReservationResolution.UNKNOWN,
                service.reconcile("t", id, 1, job(id), "worker", "reservation-" + id));
    }

    @Test void missingDocumentRollsBackAttemptReservation() {
        String id = UUID.randomUUID().toString();
        mongo.getCollection("extraction_message_attempts").insertOne(new Document("_id", job(id))
                .append("tenantId", "t").append("documentId", id).append("documentVersion", 1)
                .append("registration", "D03_REGISTERED").append("state", "REGISTERED")
                .append("attemptCount", 0).append("fencingToken", 0L));
        assertThrows(IllegalStateException.class, () -> service.reserve("t", id, 1, job(id),
                "worker", "reservation-" + id, 60000, 5000, 5));
        Document saved = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
        assertEquals(0, saved.getInteger("attemptCount"));
        assertEquals("REGISTERED", saved.getString("state"));
    }

    @Test void simulatedLostResponseAfterRealCommitReconcilesSameReservation() throws Exception {
        String id = registeredFixture();
        var manager = new MongoTransactionManager(factory);
        var template = new TransactionTemplate(manager) {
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
        ExtractionReservationService recovering = new ExtractionReservationService(mongo, template);
        Document result = recovering.reserve("t", id, 1, job(id), "worker", "lost-" + id,
                60000, 5000, 5).orElseThrow();
        assertEquals(1, result.getInteger("attemptCount"));
        assertEquals(1L, result.getLong("fencingToken"));
        var independent = new SimpleMongoClientDatabaseFactory(System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI"));
        try {
            Document stored = new MongoTemplate(independent).getCollection("extraction_message_attempts")
                    .find(new Document("_id", job(id))).first();
            assertEquals("lost-" + id, stored.getString("reservationId"));
            assertEquals(1, stored.getInteger("attemptCount"));
        } finally { independent.destroy(); }
    }

    private String registeredFixture() {
        String id = UUID.randomUUID().toString();
        mongo.getCollection("documents").insertOne(new Document("_id", id).append("tenantId", "t")
                .append("documentVersion", 1).append("status", "QUEUED"));
        mongo.getCollection("ingestion_jobs").insertOne(new Document("_id", job(id)).append("tenantId", "t")
                .append("documentId", id).append("documentVersion", 1).append("status", "QUEUED"));
        mongo.getCollection("extraction_message_attempts").insertOne(new Document("_id", job(id))
                .append("tenantId", "t").append("documentId", id).append("documentVersion", 1)
                .append("registration", "D03_REGISTERED").append("state", "REGISTERED")
                .append("attemptCount", 0).append("fencingToken", 0L));
        return id;
    }

    @Test void commitBeforeTakeoverLeavesTerminalAttemptAndPages() {
        String id = registeredFixture();
        service.reserveWithSource("t", id, 1, job(id), "a", "a-" + id, 60000, 5000, 5,
                "document-ingestion", "race-" + id, "1-0").orElseThrow();
        assertTrue(service.prepareCommit("t", id, 1, job(id), "a", "a-" + id, 1));
        commits.commit("t", id, 1, job(id), "a-" + id, "a", 1, List.of(new ExtractedPage(1, "a")));
        assertTrue(service.reserve("t", id, 1, job(id), "b", "b-" + id, 60000, 5000, 5).isEmpty());
        assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        assertEquals("EXTRACTED", mongo.getCollection("extraction_message_attempts")
                .find(new Document("_id", job(id))).first().getString("state"));
    }

    @Test void extractionCommitWinsOverlappingStaleTakeover() throws Exception {
        String id = registeredFixture();
        String token = "winner-" + id;
        service.reserveWithSource("t", id, 1, job(id), "a", token, 5000, 0, 5,
                "document-ingestion", "race-" + id, "1-0").orElseThrow();
        assertTrue(service.prepareCommit("t", id, 1, job(id), "a", token, 1));
        CountDownLatch snapshotReady = new CountDownLatch(1);
        CountDownLatch commitDone = new CountDownLatch(1);
        TransactionTemplate outer = new TransactionTemplate(new MongoTransactionManager(factory));
        try (var pool = Executors.newSingleThreadExecutor()) {
            var takeover = pool.submit(() -> {
                try {
                    outer.executeWithoutResult(status -> {
                        Document snapshot = mongo.findById(job(id), Document.class, "extraction_message_attempts");
                        assertEquals("PROCESSING", snapshot.getString("state"));
                        snapshotReady.countDown();
                        try {
                            if (!commitDone.await(20, TimeUnit.SECONDS)) throw new IllegalStateException("commit timeout");
                            long remaining = snapshot.getDate("leaseUntil").getTime() - System.currentTimeMillis() + 250;
                            if (remaining > 0) Thread.sleep(remaining);
                        } catch (InterruptedException error) {
                            Thread.currentThread().interrupt(); throw new IllegalStateException(error);
                        }
                        service.fenceExpiredPrepared("t", id, 1, job(id), "a", token, 1,
                                new Document("stream", "document-ingestion").append("group", "race-" + id).append("messageId", "1-0"));
                    });
                    return false;
                } catch (RuntimeException error) {
                    Throwable current = error;
                    while (current != null) {
                        if (current instanceof com.mongodb.MongoException mongoError
                                && mongoError.hasErrorLabel("TransientTransactionError")) return true;
                        current = current.getCause();
                    }
                    throw error;
                }
            });
            try {
                assertTrue(snapshotReady.await(20, TimeUnit.SECONDS));
                commits.commit("t", id, 1, job(id), token, "a", 1, List.of(new ExtractedPage(1, "winner")));
            } finally { commitDone.countDown(); }
            assertTrue(takeover.get(30, TimeUnit.SECONDS));
        }
        Document attempt = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
        Document job = mongo.getCollection("ingestion_jobs").find(new Document("_id", job(id))).first();
        Document page = mongo.getCollection("extracted_pages").find(new Document("documentId", id)).first();
        assertEquals("EXTRACTED", attempt.getString("state"));
        assertEquals(1, attempt.getInteger("attemptCount"));
        assertEquals(1L, attempt.getLong("fencingToken"));
        assertEquals(token, job.getString("attemptToken"));
        assertNotNull(page);
        assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        assertTrue(service.reserve("t", id, 1, job(id), "b", "loser-" + id, 60000, 0, 5).isEmpty());
    }

    @Test void preparedUnknownCommitBlocksTakeoverAfterLeaseExpiry() {
        String id = registeredFixture();
        String token = "prepared-" + id;
        service.reserveWithSource("t", id, 1, job(id), "a", token, 60000, 0, 5,
                "document-ingestion", "g-" + id, "1-0").orElseThrow();
        assertTrue(service.prepareCommit("t", id, 1, job(id), "a", token, 1));
        var audits = new com.linh.document.repository.ExtractionMessageAuditRepository(mongo);
        assertEquals("DUPLICATE_OUTCOME_UNKNOWN", audits.observeDuplicate("document-ingestion", "g-" + id,
                "1-0", "t", id, 1, job(id)));
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job(id)),
                new Document("$set", new Document("leaseUntil", new java.util.Date(0))
                        .append("nextEligibleAt", new java.util.Date(0))));
        assertTrue(service.reserveWithSource("t", id, 1, job(id), "b", "new-" + id, 60000, 0, 5,
                "document-ingestion", "g-" + id, "2-0").isEmpty());
        assertEquals(ExtractionReservationService.ReservationResolution.UNKNOWN,
                service.reconcile("t", id, 1, job(id), "a", token));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
        assertEquals("PREPARED", ledger.getString("commitPhase"));
        assertEquals(1, ledger.getInteger("attemptCount"));
        assertEquals(1L, ledger.getLong("fencingToken"));
        assertEquals(token, mongo.getCollection("ingestion_jobs").find(new Document("_id", job(id))).first().getString("attemptToken"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
    }

    @Test void prepareCommitRollsBackWhenLifecycleIsDeleting() {
        String id = registeredFixture();
        String token = "lifecycle-" + id;
        service.reserveWithSource("t", id, 1, job(id), "a", token, 60000, 0, 5,
                "document-ingestion", "g-" + id, "1-0").orElseThrow();
        mongo.getCollection("documents").updateOne(new Document("_id", id), new Document("$set", new Document("status", "DELETING")));
        assertThrows(IllegalStateException.class, () -> service.prepareCommit("t", id, 1, job(id), "a", token, 1));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
        assertFalse(ledger.containsKey("commitPhase"));
        assertEquals(1, ledger.getInteger("attemptCount"));
        assertEquals(1L, ledger.getLong("fencingToken"));
        assertEquals("DELETING", mongo.getCollection("documents").find(new Document("_id", id)).first().getString("status"));
    }

    @Test void expiredPreparedIntentCanBeFencedWithoutClaimingRollback() {
        String id = registeredFixture();
        String token = "fence-" + id;
        Document source = new Document("stream", "document-ingestion").append("group", "g-" + id).append("messageId", "1-0");
        service.reserveWithSource("t", id, 1, job(id), "old", token, 60000, 0, 5,
                "document-ingestion", "g-" + id, "1-0").orElseThrow();
        assertTrue(service.prepareCommit("t", id, 1, job(id), "old", token, 1));
        assertFalse(service.fenceExpiredPrepared("t", id, 1, job(id), "old", token, 1, source));
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job(id)),
                new Document("$set", new Document("leaseUntil", new java.util.Date(0)).append("nextEligibleAt", new java.util.Date(0))));
        assertTrue(service.fenceExpiredPrepared("t", id, 1, job(id), "old", token, 1, source));
        assertThrows(IllegalStateException.class, () -> commits.commitSourceBound("t", id, 1, job(id), token,
                "old", 1, List.of(new ExtractedPage(1, "stale"))));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
        assertEquals("FENCED", ledger.getString("commitPhase"));
        assertEquals("RETRY_WAIT", ledger.getString("state"));
        assertEquals(1, ledger.getInteger("attemptCount"));
        assertEquals(1L, ledger.getLong("fencingToken"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        Document audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        assertEquals("OBSERVED", audit.getString("decision"));
        assertTrue(audit.getList("unresolvedReasons", String.class).contains("WORKER_LEASE_EXPIRED"));
        assertEquals("RETRY_WAIT", audit.get("retryDecision", Document.class).getString("outcome"));
        Document next = service.reserveWithSource("t", id, 1, job(id), "new", "new-" + id, 60000, 0, 5,
                "document-ingestion", "g-" + id, "2-0").orElseThrow();
        assertEquals(2, next.getInteger("attemptCount"));
        assertEquals(2L, next.getLong("fencingToken"));
    }

    @Test void expiredPreparedFifthAttemptCreatesTerminalObligationWithoutSixthExecution() {
        String id = registeredFixture();
        String job = job(id);
        String group = "fifth-prepared-" + id;
        for (int attempt = 1; attempt < 5; attempt++) {
            String reservation = "reservation-" + id + "-" + attempt;
            String message = attempt + "-0";
            Document reserved = service.reserveWithSource("t", id, 1, job, "worker-" + attempt, reservation, 60000, 0, 5,
                    "document-ingestion", group, message).orElseThrow();
            mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job),
                    new Document("$set", new Document("leaseUntil", new java.util.Date(0)).append("nextEligibleAt", new java.util.Date(0))));
            assertTrue(service.recoverExpiredUnprepared(reserved));
            mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job),
                    new Document("$set", new Document("nextEligibleAt", new java.util.Date(0))));
        }
        String token = "reservation-" + id + "-5";
        Document source = new Document("stream", "document-ingestion").append("group", group).append("messageId", "5-0");
        service.reserveWithSource("t", id, 1, job, "worker-5", token, 60000, 0, 5,
                "document-ingestion", group, "5-0").orElseThrow();
        assertTrue(service.prepareCommit("t", id, 1, job, "worker-5", token, 5));
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job),
                new Document("$set", new Document("leaseUntil", new java.util.Date(0))));
        mongo.getCollection("extraction_publication_intents").insertOne(new Document("_id", job)
                .append("tenantId", "t").append("documentId", id).append("documentVersion", 1).append("jobId", job));

        assertTrue(service.fenceExpiredPrepared("t", id, 1, job, "worker-5", token, 5, source));
        assertFalse(service.fenceExpiredPrepared("t", id, 1, job, "worker-5", token, 5, source));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        Document intent = mongo.getCollection("extraction_publication_intents").find(new Document("_id", job)).first();
        Document audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        assertEquals("FAILED", ledger.getString("state"));
        assertEquals("RETRY_EXHAUSTED", ledger.getString("terminalReason"));
        assertEquals(5, ledger.getInteger("attemptCount"));
        assertEquals("PENDING", intent.get("terminalPublication", Document.class).getString("state"));
        assertEquals("TERMINAL", audit.getString("decision"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        assertTrue(service.reserve("t", id, 1, job, "next-worker", "sixth-" + id, 60000, 0, 5).isEmpty());
    }

    @Test void restartedProcessorFencesPreparedWithoutS3OrNewAttempt() {
        String id = registeredFixture();
        String token = "restart-" + id;
        Document reservation = service.reserveWithSource("t", id, 1, job(id), "old", token, 60000, 0, 5,
                "document-ingestion", "restart-" + id, "1-0").orElseThrow();
        assertTrue(service.prepareCommit("t", id, 1, job(id), "old", token, 1));
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job(id)),
                new Document("$set", new Document("leaseUntil", new java.util.Date(0)).append("nextEligibleAt", new java.util.Date(0))));
        var storage = org.mockito.Mockito.mock(com.linh.document.services.storage.IDocumentObjectStore.class);
        var processor = new DocumentExtractionProcessor(org.mockito.Mockito.mock(com.linh.document.repository.DocumentsRepository.class),
                service, storage, org.mockito.Mockito.mock(com.linh.document.services.extraction.IPdfTextExtractor.class),
                commits, 1048576, new com.linh.document.repository.ExtractionMessageAuditRepository(mongo));
        assertEquals(DocumentExtractionProcessor.RecoveryState.FENCED_FOR_RETRY, processor.recoverPrepared(reservation));
        org.mockito.Mockito.verifyNoInteractions(storage);
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
        assertEquals("FENCED", ledger.getString("commitPhase"));
        assertEquals(1, ledger.getInteger("attemptCount"));
        assertEquals(1L, ledger.getLong("fencingToken"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
    }

    @Test void recoveryAfterCommittedExtractionDoesNotFenceOrRepeat() {
        String id = registeredFixture();
        String token = "committed-" + id;
        Document reservation = service.reserveWithSource("t", id, 1, job(id), "old", token, 60000, 0, 5,
                "document-ingestion", "committed-" + id, "1-0").orElseThrow();
        assertTrue(service.prepareCommit("t", id, 1, job(id), "old", token, 1));
        commits.commitSourceBound("t", id, 1, job(id), token, "old", 1, List.of(new ExtractedPage(1, "synthetic")));
        var storage = org.mockito.Mockito.mock(com.linh.document.services.storage.IDocumentObjectStore.class);
        var processor = new DocumentExtractionProcessor(org.mockito.Mockito.mock(com.linh.document.repository.DocumentsRepository.class),
                service, storage, org.mockito.Mockito.mock(com.linh.document.services.extraction.IPdfTextExtractor.class),
                commits, 1048576, new com.linh.document.repository.ExtractionMessageAuditRepository(mongo));
        assertEquals(DocumentExtractionProcessor.RecoveryState.COMMITTED, processor.recoverPrepared(reservation));
        org.mockito.Mockito.verifyNoInteractions(storage);
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
        assertEquals("COMMITTED", ledger.getString("commitPhase"));
        assertEquals(1, ledger.getInteger("attemptCount"));
        assertEquals(1L, ledger.getLong("fencingToken"));
        assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
    }

    @Test void recoveryCannotFenceAfterLifecycleChanges() {
        String id = registeredFixture();
        String token = "fence-life-" + id;
        Document source = new Document("stream", "document-ingestion").append("group", "g-" + id).append("messageId", "1-0");
        service.reserveWithSource("t", id, 1, job(id), "old", token, 60000, 0, 5,
                "document-ingestion", "g-" + id, "1-0").orElseThrow();
        assertTrue(service.prepareCommit("t", id, 1, job(id), "old", token, 1));
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job(id)),
                new Document("$set", new Document("leaseUntil", new java.util.Date(0)).append("nextEligibleAt", new java.util.Date(0))));
        mongo.getCollection("documents").updateOne(new Document("_id", id), new Document("$set", new Document("status", "DELETING")));
        assertThrows(IllegalStateException.class, () -> service.fenceExpiredPrepared("t", id, 1, job(id), "old", token, 1, source));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
        assertEquals("PREPARED", ledger.getString("commitPhase"));
        assertEquals("PROCESSING", ledger.getString("state"));
        assertEquals(1, ledger.getInteger("attemptCount"));
        assertEquals(1L, ledger.getLong("fencingToken"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
    }

    @Test void takeoverBeforeOldCommitRejectsOldOwner() {
        String id = registeredFixture();
        service.reserve("t", id, 1, job(id), "a", "a-" + id, 60000, 5000, 5).orElseThrow();
        assertEquals(ExtractionReservationService.ReservationResolution.CURRENT,
                service.reconcile("t", id, 1, job(id), "a", "a-" + id));
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job(id)),
                new Document("$set", new Document("leaseUntil", new java.util.Date(0))
                        .append("nextEligibleAt", new java.util.Date(0))));
        Document second = service.reserve("t", id, 1, job(id), "b", "b-" + id, 60000, 5000, 5).orElseThrow();
        assertEquals(2, second.getInteger("attemptCount"));
        assertEquals(2L, second.getLong("fencingToken"));
        assertEquals(ExtractionReservationService.ReservationResolution.SUPERSEDED,
                service.reconcile("t", id, 1, job(id), "a", "a-" + id));
        assertThrows(IllegalStateException.class, () -> commits.commit("t", id, 1, job(id), "a-" + id,
                "a", 1, List.of(new ExtractedPage(1, "stale"))));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        assertEquals("b", mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first().getString("ownerId"));
    }

    @Test void budgetRejectsSixthReservationAfterEligibleTakeovers() {
        String id = registeredFixture();
        for (int count = 1; count <= 5; count++) {
            Document attempt = service.reserve("t", id, 1, job(id), "worker-" + count,
                    "r-" + count + "-" + id, 60000, 5000, 5).orElseThrow();
            assertEquals(count, attempt.getInteger("attemptCount"));
            assertEquals((long) count, attempt.getLong("fencingToken"));
            mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job(id)),
                    new Document("$set", new Document("leaseUntil", new java.util.Date(0))
                            .append("nextEligibleAt", new java.util.Date(0))));
        }
        assertTrue(service.reserve("t", id, 1, job(id), "worker-6", "r-6-" + id,
                60000, 5000, 5).isEmpty());
        assertEquals(5, mongo.getCollection("extraction_message_attempts")
                .find(new Document("_id", job(id))).first().getInteger("attemptCount"));
    }

    @Test void versionOrDeletionAfterReconciliationRejectsOldCommit() {
        for (String transition : List.of("VERSION", "DELETING", "DELETED")) {
            String id = registeredFixture();
            String token = "reservation-" + id;
            service.reserve("t", id, 1, job(id), "worker", token, 60000, 5000, 5).orElseThrow();
            assertEquals(ExtractionReservationService.ReservationResolution.CURRENT,
                    service.reconcile("t", id, 1, job(id), "worker", token));
            Document mutation = "VERSION".equals(transition) ? new Document("documentVersion", 2)
                    : new Document("status", transition);
            mongo.getCollection("documents").updateOne(new Document("_id", id), new Document("$set", mutation));
            assertThrows(IllegalStateException.class, () -> service.reserve("t", id, 1, job(id),
                    "worker", token, 60000, 5000, 5));
            assertThrows(IllegalStateException.class, () -> commits.commit("t", id, 1, job(id), token,
                    "worker", 1, List.of(new ExtractedPage(1, "stale"))));
            assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
            Document attempt = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
            assertEquals("PROCESSING", attempt.getString("state"));
            assertEquals(1, attempt.getInteger("attemptCount"));
            assertEquals(token, mongo.getCollection("ingestion_jobs").find(new Document("_id", job(id))).first().getString("attemptToken"));
        }
    }

    @Test void ownershipAfterReconciliationRejectsOldCommit() {
        String id = registeredFixture();
        String token = "a-" + id;
        service.reserve("t", id, 1, job(id), "a", token, 60000, 5000, 5).orElseThrow();
        assertEquals(ExtractionReservationService.ReservationResolution.CURRENT,
                service.reconcile("t", id, 1, job(id), "a", token));
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job(id)),
                new Document("$set", new Document("leaseUntil", new java.util.Date(0))
                        .append("nextEligibleAt", new java.util.Date(0))));
        service.reserve("t", id, 1, job(id), "b", "b-" + id, 60000, 5000, 5).orElseThrow();
        assertThrows(IllegalStateException.class, () -> commits.commit("t", id, 1, job(id), token,
                "a", 1, List.of(new ExtractedPage(1, "stale"))));
        Document attempt = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
        assertEquals("b", attempt.getString("ownerId"));
        assertEquals(2, attempt.getInteger("attemptCount"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
    }

    @Test void simultaneousInitialRequestsNeverCreateTwoAttempts() throws Exception {
        String id = registeredFixture();
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var a = pool.submit(() -> {
                ready.countDown();
                if (!start.await(10, TimeUnit.SECONDS)) throw new IllegalStateException("start timeout");
                try { return service.reserve("t", id, 1, job(id), "a", "a-" + id, 60000, 5000, 5).isPresent(); }
                catch (org.springframework.dao.ConcurrencyFailureException error) { return false; }
                catch (com.mongodb.MongoException error) {
                    assertTrue(error.hasErrorLabel("TransientTransactionError")); return false;
                }
            });
            var b = pool.submit(() -> {
                ready.countDown();
                if (!start.await(10, TimeUnit.SECONDS)) throw new IllegalStateException("start timeout");
                try { return service.reserve("t", id, 1, job(id), "b", "b-" + id, 60000, 5000, 5).isPresent(); }
                catch (org.springframework.dao.ConcurrencyFailureException error) { return false; }
                catch (com.mongodb.MongoException error) {
                    assertTrue(error.hasErrorLabel("TransientTransactionError")); return false;
                }
            });
            assertTrue(ready.await(10, TimeUnit.SECONDS));
            start.countDown();
            assertNotEquals(a.get(20, TimeUnit.SECONDS), b.get(20, TimeUnit.SECONDS));
        }
        Document saved = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
        assertEquals(1, saved.getInteger("attemptCount"));
        assertEquals(1L, saved.getLong("fencingToken"));
        assertEquals(1, mongo.getCollection("extraction_message_attempts").countDocuments(new Document("_id", job(id))));
    }

    @Test void expiredRenewalCompetesWithTakeoverWithoutRevivingOldOwner() throws Exception {
        String id = registeredFixture();
        String oldToken = "old-" + id;
        service.reserve("t", id, 1, job(id), "a", oldToken, 60000, 0, 5).orElseThrow();
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job(id)),
                new Document("$set", new Document("leaseUntil", new java.util.Date(0))
                        .append("nextEligibleAt", new java.util.Date(0))));
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var renewal = pool.submit(() -> {
                ready.countDown();
                if (!start.await(10, TimeUnit.SECONDS)) throw new IllegalStateException("start timeout");
                return service.renew("t", id, 1, job(id), "a", oldToken, 60000, 0);
            });
            var takeover = pool.submit(() -> {
                ready.countDown();
                if (!start.await(10, TimeUnit.SECONDS)) throw new IllegalStateException("start timeout");
                return service.reserve("t", id, 1, job(id), "b", "new-" + id, 60000, 0, 5);
            });
            assertTrue(ready.await(10, TimeUnit.SECONDS));
            start.countDown();
            assertFalse(renewal.get(20, TimeUnit.SECONDS));
            assertEquals(2L, takeover.get(20, TimeUnit.SECONDS).orElseThrow().getLong("fencingToken"));
        }
        Document attempt = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
        Document job = mongo.getCollection("ingestion_jobs").find(new Document("_id", job(id))).first();
        assertEquals("b", attempt.getString("ownerId"));
        assertEquals(2, attempt.getInteger("attemptCount"));
        assertEquals(2L, attempt.getLong("fencingToken"));
        assertEquals("new-" + id, job.getString("attemptToken"));
        assertFalse(service.renew("t", id, 1, job(id), "a", oldToken, 60000, 0));
    }

    @Test void staleSnapshotTransactionCannotCommitAfterTakeover() throws Exception {
        String id = registeredFixture();
        String tokenA = "a-" + id;
        service.reserveWithSource("t", id, 1, job(id), "a", tokenA, 60000, 5000, 5,
                "document-ingestion", "stale-" + id, "1-0").orElseThrow();
        assertTrue(service.prepareCommit("t", id, 1, job(id), "a", tokenA, 1));
        CountDownLatch snapshotReady = new CountDownLatch(1);
        CountDownLatch takeoverDone = new CountDownLatch(1);
        TransactionTemplate outer = new TransactionTemplate(new MongoTransactionManager(factory));
        try (var pool = Executors.newSingleThreadExecutor()) {
            var staleCommit = pool.submit(() -> {
                try {
                    outer.executeWithoutResult(status -> {
                        var ledger = mongo.findById(job(id), Document.class, "extraction_message_attempts");
                        assertEquals("a", ledger.getString("ownerId"));
                        snapshotReady.countDown();
                        try {
                            if (!takeoverDone.await(20, TimeUnit.SECONDS)) throw new IllegalStateException("takeover timeout");
                        } catch (InterruptedException error) {
                            Thread.currentThread().interrupt(); throw new IllegalStateException(error);
                        }
                        commits.commit("t", id, 1, job(id), tokenA, "a", 1, List.of(new ExtractedPage(1, "stale")));
                    });
                    return false;
                } catch (RuntimeException expectedConflict) {
                    Throwable current = expectedConflict;
                    while (current != null) {
                        if (current instanceof com.mongodb.MongoException mongoError
                                && mongoError.hasErrorLabel("TransientTransactionError")) return true;
                        current = current.getCause();
                    }
                    throw expectedConflict;
                }
            });
            try {
                assertTrue(snapshotReady.await(20, TimeUnit.SECONDS));
                mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job(id)),
                        new Document("$set", new Document("leaseUntil", new java.util.Date(0))
                                .append("nextEligibleAt", new java.util.Date(0))));
                assertTrue(service.fenceExpiredPrepared("t", id, 1, job(id), "a", tokenA, 1,
                        new Document("stream", "document-ingestion").append("group", "stale-" + id).append("messageId", "1-0")));
                Document ownerB = service.reserve("t", id, 1, job(id), "b", "b-" + id, 60000, 5000, 5).orElseThrow();
                assertEquals(2L, ownerB.getLong("fencingToken"));
            } finally { takeoverDone.countDown(); }
            assertTrue(staleCommit.get(30, TimeUnit.SECONDS));
        }
        Document attempt = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
        assertEquals("b", attempt.getString("ownerId"));
        assertEquals(2, attempt.getInteger("attemptCount"));
        assertEquals("PROCESSING", attempt.getString("state"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        assertEquals("b-" + id, mongo.getCollection("ingestion_jobs").find(new Document("_id", job(id))).first().getString("attemptToken"));
    }

    @Test void lifecycleMutationConflictsWithOverlappingExtractionTransaction() throws Exception {
        for (String transition : List.of("VERSION", "DELETING", "DELETED")) {
            String id = registeredFixture();
            String token = "lifecycle-" + id;
            service.reserveWithSource("t", id, 1, job(id), "worker", token, 60000, 5000, 5,
                    "document-ingestion", "lifecycle-" + id, "1-0").orElseThrow();
            assertTrue(service.prepareCommit("t", id, 1, job(id), "worker", token, 1));
            CountDownLatch snapshotReady = new CountDownLatch(1);
            CountDownLatch mutationDone = new CountDownLatch(1);
            TransactionTemplate outer = new TransactionTemplate(new MongoTransactionManager(factory));
            try (var pool = Executors.newSingleThreadExecutor()) {
                var staleCommit = pool.submit(() -> {
                    try {
                        outer.executeWithoutResult(status -> {
                            Document document = mongo.findById(id, Document.class, "documents");
                            assertEquals(1, document.getInteger("documentVersion"));
                            assertEquals("PROCESSING", document.getString("status"));
                            snapshotReady.countDown();
                            try {
                                if (!mutationDone.await(20, TimeUnit.SECONDS)) throw new IllegalStateException("mutation timeout");
                            } catch (InterruptedException error) {
                                Thread.currentThread().interrupt(); throw new IllegalStateException(error);
                            }
                            commits.commit("t", id, 1, job(id), token, "worker", 1,
                                    List.of(new ExtractedPage(1, "stale")));
                        });
                        return false;
                    } catch (RuntimeException conflict) {
                        Throwable current = conflict;
                        while (current != null) {
                            if (current instanceof com.mongodb.MongoException mongoError
                                    && mongoError.hasErrorLabel("TransientTransactionError")) return true;
                            current = current.getCause();
                        }
                        throw conflict;
                    }
                });
                try {
                    assertTrue(snapshotReady.await(20, TimeUnit.SECONDS));
                    Document mutation = "VERSION".equals(transition) ? new Document("documentVersion", 2)
                            : new Document("status", transition);
                    assertEquals(1, mongo.getCollection("documents").updateOne(new Document("_id", id),
                            new Document("$set", mutation)).getModifiedCount());
                } finally { mutationDone.countDown(); }
                assertTrue(staleCommit.get(30, TimeUnit.SECONDS));
            }
            Document attempt = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
            assertEquals("PROCESSING", attempt.getString("state"));
            assertEquals(1, attempt.getInteger("attemptCount"));
            assertEquals(token, mongo.getCollection("ingestion_jobs").find(new Document("_id", job(id))).first().getString("attemptToken"));
            assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        }
    }

    @Test void transientServerFailureRetriesWithoutSpendingAnExtraAttempt() {
        Assumptions.assumeTrue("true".equals(System.getenv("DOCUMENT_MONGO_FAULT_TEST")),
                "Test-only MongoDB failpoint fixture required");
        String id = registeredFixture();
        Document options = new Document("configureFailPoint", "failCommand")
                .append("mode", new Document("times", 1))
                .append("data", new Document("failCommands", List.of("findAndModify"))
                        .append("errorCode", 112)
                        .append("errorLabels", List.of("TransientTransactionError")));
        factory.getMongoDatabase("admin").runCommand(options);
        try {
            Document reserved = service.reserve("t", id, 1, job(id), "worker", "fault-" + id,
                    60000, 5000, 5).orElseThrow();
            assertEquals(1, reserved.getInteger("attemptCount"));
            assertEquals(1L, reserved.getLong("fencingToken"));
            Document durable = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
            assertEquals("fault-" + id, durable.getString("reservationId"));
            assertEquals(1, durable.getInteger("attemptCount"));
        } finally {
            factory.getMongoDatabase("admin")
                    .runCommand(new Document("configureFailPoint", "failCommand").append("mode", "off"));
        }
    }
}
