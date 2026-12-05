package com.linh.document.repository;

import static org.junit.jupiter.api.Assertions.*;
import java.net.URI;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;

/** Kiểm tra claim đồng thời trên MongoDB fixture riêng. */
class IngestionPublicationClaimsTest {
    private static SimpleMongoClientDatabaseFactory factory;
    private static MongoTemplate mongo;
    private static IngestionPublicationClaims claims;

    @BeforeAll static void connect() {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null, "Dedicated loopback MongoDB fixture required");
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        assertEquals("/d03_pages_fixture", URI.create(uri).getPath());
        factory = new SimpleMongoClientDatabaseFactory(uri);
        mongo = new MongoTemplate(factory);
        claims = new IngestionPublicationClaims(mongo);
    }

    @AfterAll static void close() throws Exception { if (factory != null) factory.destroy(); }

    @Test void concurrentClaimsHaveOneWinnerAndOldTokenCannotChangeState() throws Exception {
        String id = UUID.randomUUID().toString();
        mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).insertOne(new Document("_id", id)
                .append("tenantId", "tenant-a").append("documentId", id)
                .append("documentVersion", 1).append("state", "PENDING"));
        CountDownLatch start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var a = pool.submit(() -> { start.await(); return claims.claim(id, "tenant-a", id, 1, "a", 60000); });
            var b = pool.submit(() -> { start.await(); return claims.claim(id, "tenant-a", id, 1, "b", 60000); });
            start.countDown();
            var first = a.get(); var second = b.get();
            assertNotEquals(first.isPresent(), second.isPresent());
            String winner = first.isPresent() ? "a" : "b";
            String loser = first.isPresent() ? "b" : "a";
            assertFalse(claims.markUncertain(id, loser));
            assertTrue(claims.markUncertain(id, winner));
            assertEquals("RECONCILIATION_REQUIRED", mongo.getCollection(DocumentsRepository.INGESTION_INTENTS)
                    .find(new Document("_id", id)).first().getString("state"));
        }
    }

    @Test void expiredClaimIsIsolatedForReconciliationRatherThanRepublished() {
        String id = UUID.randomUUID().toString();
        mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).insertOne(new Document("_id", id)
                .append("tenantId", "tenant-a").append("documentId", id).append("documentVersion", 1)
                .append("state", "CLAIMED").append("claimToken", "old")
                .append("leaseUntil", java.util.Date.from(java.time.Instant.EPOCH)));
        assertTrue(claims.markExpiredUncertain(id));
        assertFalse(claims.markUncertain(id, "old"));
        assertTrue(claims.claim(id, "tenant-a", id, 1, "new", 60000).isEmpty());
        assertEquals("RECONCILIATION_REQUIRED", mongo.getCollection(DocumentsRepository.INGESTION_INTENTS)
                .find(new Document("_id", id)).first().getString("state"));
    }
}
