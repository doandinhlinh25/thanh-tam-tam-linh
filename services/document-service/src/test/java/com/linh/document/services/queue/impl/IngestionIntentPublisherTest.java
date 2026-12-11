package com.linh.document.services.queue.impl;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import com.linh.document.entity.Documents;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.repository.IngestionPublicationClaims;
import java.util.Optional;
import org.bson.Document;
import org.junit.jupiter.api.Test;

/** Kiểm tra fail-closed khi thiếu registration hoặc kết quả publish chưa xác định. */
class IngestionIntentPublisherTest {
    private final ExtractionAttemptsRepository attempts = mock(ExtractionAttemptsRepository.class);
    private final IngestionPublicationClaims claims = mock(IngestionPublicationClaims.class);
    private final RedisIngestionQueueImpl queue = mock(RedisIngestionQueueImpl.class);
    private final IngestionIntentPublisher publisher = new IngestionIntentPublisher(attempts, claims, queue);
    private final Documents document = new Documents("doc", "tenant", "course", "user", "key", "a.pdf", 1,
            "a".repeat(64), "storage", "COURSE", "UPLOADED", 1, null, null, null, null);

    @Test void unknownRegistrationNeverPublishes() {
        assertThrows(IllegalStateException.class, () -> publisher.publish(document, 1000));
        verifyNoInteractions(queue, claims);
    }

    @Test void reconciliationRequiresVerifiedRegistrationAndNeverPublishes() {
        assertThrows(IllegalStateException.class, () -> publisher.claimForReconciliation(document, "recovery", 1000));
        verifyNoInteractions(claims, queue);
        when(attempts.findVerified("tenant", "doc", 1, "ingest-doc-v-1"))
                .thenReturn(Optional.of(new Document("registration", "D03_REGISTERED")));
        when(claims.claimRecovery("ingest-doc-v-1", "tenant", "doc", 1, "recovery", 1000))
                .thenReturn(Optional.of(new Document()));
        assertTrue(publisher.claimForReconciliation(document, "recovery", 1000));
        verifyNoInteractions(queue);
    }

    @Test void publicationConfirmsOnlyAfterDurableRedisResult() {
        when(attempts.findVerified("tenant", "doc", 1, "ingest-doc-v-1"))
                .thenReturn(Optional.of(new Document("registration", "D03_REGISTERED")));
        when(claims.claim(eq("ingest-doc-v-1"), eq("tenant"), eq("doc"), eq(1), anyString(), eq(1000L)))
                .thenReturn(Optional.of(new Document()));
        when(queue.enqueueDurably(document, 3000)).thenReturn(true);
        when(claims.confirm(eq("ingest-doc-v-1"), eq("tenant"), eq("doc"), eq(1), anyString()))
                .thenReturn(true);
        assertTrue(publisher.publish(document, 1000));
        var order = inOrder(queue, claims);
        order.verify(claims).claim(eq("ingest-doc-v-1"), eq("tenant"), eq("doc"), eq(1), anyString(), eq(1000L));
        order.verify(queue).enqueueDurably(document, 3000);
        order.verify(claims).confirm(eq("ingest-doc-v-1"), eq("tenant"), eq("doc"), eq(1), anyString());
    }

    @Test void unconfirmedRedisResultNeverConfirmsIntent() {
        when(attempts.findVerified("tenant", "doc", 1, "ingest-doc-v-1"))
                .thenReturn(Optional.of(new Document("registration", "D03_REGISTERED")));
        when(claims.claim(eq("ingest-doc-v-1"), eq("tenant"), eq("doc"), eq(1), anyString(), eq(1000L)))
                .thenReturn(Optional.of(new Document()));
        when(queue.enqueueDurably(document, 3000)).thenReturn(false);
        assertFalse(publisher.publish(document, 1000));
        verify(claims).markUncertain(eq("ingest-doc-v-1"), anyString());
        verify(claims, never()).confirm(anyString(), anyString(), anyString(), anyInt(), anyString());
    }

    @Test void realMongoAndRedisConfirmOneRegisteredPublication() throws Exception {
        String mongoUri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        String port = System.getenv("P03_REDIS_PORT");
        org.junit.jupiter.api.Assumptions.assumeTrue(mongoUri != null && port != null, "isolated Mongo and Redis required");
        assertEquals("127.0.0.1", java.net.URI.create(mongoUri).getHost());
        assertEquals("/d03_pages_fixture", java.net.URI.create(mongoUri).getPath());
        var mongoFactory = new org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory(mongoUri);
        var config = new org.springframework.data.redis.connection.RedisStandaloneConfiguration("127.0.0.1", Integer.parseInt(port));
        var options = io.lettuce.core.ClientOptions.builder().autoReconnect(false).build();
        var client = org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration.builder().clientOptions(options).build();
        var redisFactory = new org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory(config, client);
        redisFactory.setShareNativeConnection(false);
        redisFactory.afterPropertiesSet();
        try {
            var mongo = new org.springframework.data.mongodb.core.MongoTemplate(mongoFactory);
            var redis = new org.springframework.data.redis.core.StringRedisTemplate(redisFactory);
            redis.afterPropertiesSet();
            String id = java.util.UUID.randomUUID().toString();
            Documents record = new Documents(id, "tenant", "course", "user", "key", "a.pdf", 1,
                    "a".repeat(64), "storage", "COURSE", "UPLOADED", 1, null, null, null, null);
            String job = com.linh.document.utils.IngestionJobIds.forDocument(record);
            mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).insertOne(new Document("_id", job)
                    .append("tenantId", "tenant").append("documentId", id).append("documentVersion", 1)
                    .append("registration", "D03_REGISTERED").append("attemptCount", 0).append("fencingToken", 0L));
            mongo.getCollection(com.linh.document.repository.DocumentsRepository.INGESTION_INTENTS).insertOne(new Document("_id", job)
                    .append("jobId", job).append("tenantId", "tenant").append("documentId", id)
                    .append("documentVersion", 1).append("state", "PENDING"));
            var actual = new IngestionIntentPublisher(new ExtractionAttemptsRepository(mongo),
                    new IngestionPublicationClaims(mongo), new RedisIngestionQueueImpl(redis, new com.fasterxml.jackson.databind.ObjectMapper()));
            long before = redis.opsForStream().size(com.linh.document.constants.DocumentContract.INGEST_STREAM);
            assertTrue(actual.publish(record, 60000));
            assertFalse(actual.publish(record, 60000));
            assertEquals(before + 1, redis.opsForStream().size(com.linh.document.constants.DocumentContract.INGEST_STREAM));
            Document intent = mongo.getCollection(com.linh.document.repository.DocumentsRepository.INGESTION_INTENTS)
                    .find(new Document("_id", job)).first();
            Document ledger = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(new Document("_id", job)).first();
            assertEquals("CONFIRMED", intent.getString("state"));
            assertEquals(0, ledger.getInteger("attemptCount"));
            assertEquals(0L, ledger.getLong("fencingToken"));
        } finally { redisFactory.destroy(); mongoFactory.destroy(); }
    }

    @Test void failedPublishIsMarkedUncertain() {
        when(attempts.findVerified("tenant", "doc", 1, "ingest-doc-v-1"))
                .thenReturn(Optional.of(new Document("registration", "D03_REGISTERED")));
        when(claims.claim(eq("ingest-doc-v-1"), eq("tenant"), eq("doc"), eq(1), anyString(), eq(1000L)))
                .thenReturn(Optional.of(new Document()));
        doThrow(new IllegalStateException("redis unavailable")).when(queue).enqueueDurably(document, 3000);
        assertThrows(IllegalStateException.class, () -> publisher.publish(document, 1000));
        verify(claims).markUncertain(eq("ingest-doc-v-1"), anyString());
    }
}
