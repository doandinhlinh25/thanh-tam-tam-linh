package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractedPagesRepository;
import com.linh.document.repository.ExtractionMessageAuditRepository;
import com.linh.document.services.extraction.ExtractedPage;
import com.linh.document.services.extraction.IPdfTextExtractor;
import com.linh.document.services.storage.IDocumentObjectStore;
import java.net.URI;
import java.time.Duration;
import java.util.Date;
import java.util.List;
import java.util.UUID;
import org.bson.Document;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.transaction.support.TransactionTemplate;
import static org.awaitility.Awaitility.await;

/** Kiểm tra scheduler với MongoDB sandbox và dữ liệu tách biệt. */
class PreparedRecoverySchedulerIntegrationTest {
    private static String job(String document) {
        return com.linh.document.utils.IngestionJobIds.forIdentity(document, 1);
    }

    @Test
    void schedulerPreparesStorageRetryOnlyAfterRealDeadline() throws Exception {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        String port = System.getenv("P03_REDIS_PORT");
        Assumptions.assumeTrue(uri != null && port != null, "Dedicated MongoDB and Redis fixtures required");
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        String database = "d03_auto_retry_" + UUID.randomUUID().toString().replace("-", "");
        String isolatedUri = uri.replace("/d03_pages_fixture", "/" + database);
        assertNotEquals(uri, isolatedUri);
        SimpleMongoClientDatabaseFactory factory = new SimpleMongoClientDatabaseFactory(isolatedUri);
        var redisConfig = new org.springframework.data.redis.connection.RedisStandaloneConfiguration("127.0.0.1", Integer.parseInt(port));
        var lettuceOptions = io.lettuce.core.ClientOptions.builder().autoReconnect(false).build();
        var lettuceConfig = org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration.builder().clientOptions(lettuceOptions).build();
        var redisFactory = new org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory(redisConfig, lettuceConfig);
        redisFactory.setShareNativeConnection(false);
        redisFactory.afterPropertiesSet();
        try {
            MongoTemplate mongo = new MongoTemplate(factory);
            TransactionTemplate transactions = new TransactionTemplate(new MongoTransactionManager(factory));
            var documents = new DocumentsRepository(mongo, transactions);
            var reservations = new ExtractionReservationService(mongo, transactions);
            String id = UUID.randomUUID().toString();
            String tenant = "tenant-" + id;
            String token = "reservation-" + id;
            var uploaded = documents.createIfAbsent(new com.linh.document.entity.Documents(id, tenant, "course", "user", id,
                    "synthetic.pdf", 10, "a".repeat(64), tenant + "/" + id, "COURSE", "UPLOADED", 1, null, null, null, null));
            documents.markQueued(uploaded);
            var redis = new org.springframework.data.redis.core.StringRedisTemplate(redisFactory);
            redis.afterPropertiesSet();
            var publisher = new com.linh.document.services.queue.impl.IngestionIntentPublisher(
                    new com.linh.document.repository.ExtractionAttemptsRepository(mongo),
                    new com.linh.document.repository.IngestionPublicationClaims(mongo),
                    new com.linh.document.services.queue.impl.RedisIngestionQueueImpl(redis, new com.fasterxml.jackson.databind.ObjectMapper()));
            assertTrue(publisher.publish(uploaded, 60000));
            Document reservation = reservations.reserveWithSource(tenant, id, 1, job(id), "worker", token, 60000, 5000, 5,
                    "document-ingestion", "g-" + id, "1-0").orElseThrow();
            assertTrue(reservations.decideStorageConnectionRetry(reservation));
            Document initial = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
            assertEquals(5000L, initial.getDate("nextEligibleAt").getTime() - initial.getDate("retryDecisionAt").getTime());
            assertFalse(initial.containsKey("preparedAttemptId"));
            var preparedService = new PreparedAttemptService(mongo, transactions);
            assertFalse(preparedService.prepareAutomatic(initial));
            Document stale = new Document(initial).append("ownerId", "stale-worker");
            assertFalse(preparedService.prepareAutomatic(stale));
            assertEquals(1, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first().getInteger("attemptCount"));
            var processor = mock(DocumentExtractionProcessor.class);
            new ApplicationContextRunner().withUserConfiguration(PreparedRecoveryScheduler.class)
                    .withBean(MongoTemplate.class, () -> mongo)
                    .withBean(DocumentExtractionProcessor.class, () -> processor)
                    .withBean(PreparedAttemptService.class, () -> preparedService)
                    .withBean(ExtractionReservationService.class, () -> reservations)
                    .withPropertyValues("document.extraction.recovery.enabled=true", "document.extraction.recovery.delay-ms=1000")
                    .run(context -> await().atMost(Duration.ofSeconds(15)).untilAsserted(() -> assertNotNull(
                            mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first().getString("preparedAttemptId"))));
            Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
            String prepared = ledger.getString("preparedAttemptId");
            assertTrue(preparedService.prepareAutomatic(initial));
            Document attempt = mongo.getCollection("ingestion_attempts").find(new Document("_id", prepared)).first();
            Document intent = mongo.getCollection("extraction_publication_intents").find(new Document("_id", job(id))).first();
            assertEquals(1, ledger.getInteger("attemptCount"));
            assertEquals(1L, ledger.getLong("fencingToken"));
            assertEquals("PREPARED", attempt.getString("status"));
            assertEquals(false, attempt.getBoolean("manual"));
            assertFalse(attempt.getDate("createdAt").before(initial.getDate("nextEligibleAt")));
            assertEquals(prepared, intent.getString("preparedAttemptId"));
            assertEquals("PREPARED", intent.getString("retryPreparationState"));
            assertFalse(intent.containsKey("retryPublicationState"));
            assertEquals("RETRY_PENDING", mongo.getCollection("documents").find(new Document("_id", id)).first().getString("status"));
            assertEquals("RETRY_PENDING", mongo.getCollection("ingestion_jobs").find(new Document("_id", job(id))).first().getString("status"));
            assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        } finally { redisFactory.destroy(); factory.destroy(); }
    }

    @Test
    void enabledSchedulerFencesExpiredPreparedIntentAndPreparesRetryWithoutNewExecution() throws Exception {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null, "Dedicated MongoDB fixture required");
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        String database = "d03_recovery_" + UUID.randomUUID().toString().replace("-", "");
        String isolatedUri = uri.replace("/d03_pages_fixture", "/" + database);
        assertNotEquals(uri, isolatedUri);
        SimpleMongoClientDatabaseFactory factory = new SimpleMongoClientDatabaseFactory(isolatedUri);
        try {
            MongoTemplate mongo = new MongoTemplate(factory);
            TransactionTemplate transactions = new TransactionTemplate(new MongoTransactionManager(factory));
            ExtractionReservationService reservations = new ExtractionReservationService(mongo, transactions);
            ExtractedPagesRepository pages = new ExtractedPagesRepository(mongo);
            ExtractionCommitService commits = new ExtractionCommitService(mongo, transactions, pages);
            IDocumentObjectStore storage = mock(IDocumentObjectStore.class);
            DocumentExtractionProcessor processor = new DocumentExtractionProcessor(mock(DocumentsRepository.class),
                    reservations, storage, mock(IPdfTextExtractor.class), commits, 1048576,
                    new ExtractionMessageAuditRepository(mongo));
            String id = UUID.randomUUID().toString();
            String token = "reservation-" + id;
            Document source = new Document("stream", "document-ingestion").append("group", "g-" + id).append("messageId", "1-0");
            mongo.getCollection("documents").insertOne(new Document("_id", id).append("tenantId", "t")
                    .append("documentVersion", 1).append("status", "QUEUED"));
            mongo.getCollection("ingestion_jobs").insertOne(new Document("_id", job(id)).append("tenantId", "t")
                    .append("documentId", id).append("documentVersion", 1).append("status", "QUEUED"));
            mongo.getCollection("extraction_message_attempts").insertOne(new Document("_id", job(id)).append("tenantId", "t")
                    .append("documentId", id).append("documentVersion", 1).append("registration", "D03_REGISTERED")
                    .append("state", "REGISTERED").append("attemptCount", 0).append("fencingToken", 0L));
            reservations.reserveWithSource("t", id, 1, job(id), "worker", token, 60000, 0, 5,
                    "document-ingestion", "g-" + id, "1-0").orElseThrow();
            assertTrue(reservations.prepareCommit("t", id, 1, job(id), "worker", token, 1));
            mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job(id)),
                    new Document("$set", new Document("leaseUntil", new Date(0)).append("nextEligibleAt", new Date(0))));
            mongo.getCollection("extraction_publication_intents").insertOne(new Document("_id", job(id))
                    .append("tenantId", "t").append("documentId", id).append("documentVersion", 1)
                    .append("jobId", job(id)).append("state", "CONFIRMED"));
            new ApplicationContextRunner().withUserConfiguration(PreparedRecoveryScheduler.class)
                    .withBean(MongoTemplate.class, () -> mongo)
                    .withBean(DocumentExtractionProcessor.class, () -> processor)
                    .withBean(PreparedAttemptService.class, () -> new PreparedAttemptService(mongo, transactions))
                    .withBean(ExtractionReservationService.class, () -> reservations)
                    .withPropertyValues("document.extraction.recovery.enabled=true", "document.extraction.recovery.delay-ms=1000")
                    .run(context -> await().atMost(Duration.ofSeconds(15)).untilAsserted(() -> {
                        Document recovered = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
                        assertNotNull(recovered.getString("preparedAttemptId"));
                        assertNotEquals(token, recovered.getString("preparedAttemptId"));
                        assertEquals("RETRY_WAIT", recovered.getString("state"));
                    }));
            Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
            assertEquals("RETRY_WAIT", ledger.getString("state"));
            assertEquals("FENCED", ledger.getString("commitPhase"));
            assertEquals("WORKER_LEASE_EXPIRED", ledger.getString("retryFailureReason"));
            assertEquals(token, ledger.getString("retryFailureReservationId"));
            assertEquals(1L, ledger.getLong("retryFailureFencingToken"));
            assertEquals(1, ledger.getInteger("attemptCount"));
            assertEquals(1L, ledger.getLong("fencingToken"));
            assertEquals("PREPARED", mongo.getCollection("ingestion_attempts")
                    .find(new Document("_id", ledger.getString("preparedAttemptId"))).first().getString("status"));
            Document audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
            assertEquals("OBSERVED", audit.getString("decision"));
            assertTrue(audit.getList("retryDecisions", Document.class).stream()
                    .anyMatch(decision -> "WORKER_LEASE_EXPIRED".equals(decision.getString("reason"))
                            && "RETRY_WAIT".equals(decision.getString("outcome"))));
            assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
            assertEquals("OBSERVED", mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first().getString("decision"));
            assertThrows(IllegalStateException.class, () -> commits.commitSourceBound("t", id, 1, job(id), token,
                    "worker", 1, List.of(new ExtractedPage(1, "stale"))));
            verifyNoInteractions(storage);
        } finally { factory.destroy(); }
    }
}
