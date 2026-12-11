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

    @Test void recoveryClaimHasOneOwnerAndExpiredClaimCanBeTakenOverWithoutReplay() throws Exception {
        String id = UUID.randomUUID().toString();
        mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).insertOne(new Document("_id", id)
                .append("tenantId", "tenant-a").append("documentId", id).append("documentVersion", 1)
                .append("state", "RECONCILIATION_REQUIRED").append("claimToken", "publication-token"));
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var a = pool.submit(() -> { ready.countDown(); start.await(); return claims.claimRecovery(id, "tenant-a", id, 1, "a", 60000); });
            var b = pool.submit(() -> { ready.countDown(); start.await(); return claims.claimRecovery(id, "tenant-a", id, 1, "b", 60000); });
            assertTrue(ready.await(10, java.util.concurrent.TimeUnit.SECONDS));
            start.countDown();
            assertNotEquals(a.get(10, java.util.concurrent.TimeUnit.SECONDS).isPresent(),
                    b.get(10, java.util.concurrent.TimeUnit.SECONDS).isPresent());
        }
        assertTrue(claims.claimRecovery(id, "tenant-b", id, 1, "intruder", 60000).isEmpty());
        assertTrue(claims.claimRecovery(id, "tenant-a", id, 1, "later", 60000).isEmpty());
        mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).updateOne(new Document("_id", id),
                new Document("$set", new Document("recoveryLeaseUntil", java.util.Date.from(java.time.Instant.EPOCH))));
        assertTrue(claims.claimRecovery(id, "tenant-a", id, 1, "later", 60000).isPresent());
        Document saved = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).find(new Document("_id", id)).first();
        assertEquals("later", saved.getString("recoveryClaimToken"));
        assertEquals("publication-token", saved.getString("claimToken"));
        assertEquals("RECONCILIATION_REQUIRED", saved.getString("state"));
        assertTrue(claims.claim(id, "tenant-a", id, 1, "publish", 60000).isEmpty());
    }

    @Test void recoveryRenewalCannotRestoreExpiredOrSupersededOwner() {
        String id = UUID.randomUUID().toString();
        mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).insertOne(new Document("_id", id)
                .append("tenantId", "tenant-a").append("documentId", id).append("documentVersion", 1)
                .append("state", "RECONCILIATION_REQUIRED"));
        assertTrue(claims.claimRecovery(id, "tenant-a", id, 1, "old", 60000).isPresent());
        assertFalse(claims.renewRecovery(id, "tenant-b", id, 1, "old", 60000));
        assertTrue(claims.renewRecovery(id, "tenant-a", id, 1, "old", 60000));
        mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).updateOne(new Document("_id", id),
                new Document("$set", new Document("recoveryLeaseUntil", java.util.Date.from(java.time.Instant.EPOCH))));
        assertFalse(claims.renewRecovery(id, "tenant-a", id, 1, "old", 60000));
        assertTrue(claims.claimRecovery(id, "tenant-a", id, 1, "new", 60000).isPresent());
        assertFalse(claims.renewRecovery(id, "tenant-a", id, 1, "old", 60000));
        assertTrue(claims.renewRecovery(id, "tenant-a", id, 1, "new", 60000));
        Document saved = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).find(new Document("_id", id)).first();
        assertEquals("new", saved.getString("recoveryClaimToken"));
        assertEquals("RECONCILIATION_REQUIRED", saved.getString("state"));
    }

    @Test void confirmationRequiresMatchingLiveClaimAndPublicationIdentity() {
        String id = UUID.randomUUID().toString();
        mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).insertOne(new Document("_id", id)
                .append("jobId", id).append("tenantId", "tenant-a").append("documentId", id)
                .append("documentVersion", 1).append("state", "PENDING"));
        assertTrue(claims.claim(id, "tenant-a", id, 1, "old", 60000).isPresent());
        assertFalse(claims.confirm(id, "tenant-b", id, 1, "old"));
        assertFalse(claims.confirm(id, "tenant-a", id, 1, "wrong"));
        mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).updateOne(new Document("_id", id),
                new Document("$set", new Document("leaseUntil", java.util.Date.from(java.time.Instant.EPOCH))));
        assertFalse(claims.confirm(id, "tenant-a", id, 1, "old"));
        assertTrue(claims.markExpiredUncertain(id));
        assertTrue(claims.claimRecovery(id, "tenant-a", id, 1, "new", 60000).isPresent());
        assertFalse(claims.confirm(id, "tenant-a", id, 1, "old"));
        Document saved = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).find(new Document("_id", id)).first();
        assertEquals("RECONCILIATION_REQUIRED", saved.getString("state"));
        assertEquals("new", saved.getString("recoveryClaimToken"));
        String live = UUID.randomUUID().toString();
        mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).insertOne(new Document("_id", live)
                .append("jobId", live).append("tenantId", "tenant-a").append("documentId", live)
                .append("documentVersion", 1).append("state", "PENDING"));
        assertTrue(claims.claim(live, "tenant-a", live, 1, "live", 60000).isPresent());
        assertTrue(claims.confirm(live, "tenant-a", live, 1, "live"));
        assertFalse(claims.confirm(live, "tenant-a", live, 1, "live"));
        assertEquals("CONFIRMED", mongo.getCollection(DocumentsRepository.INGESTION_INTENTS)
                .find(new Document("_id", live)).first().getString("state"));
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
