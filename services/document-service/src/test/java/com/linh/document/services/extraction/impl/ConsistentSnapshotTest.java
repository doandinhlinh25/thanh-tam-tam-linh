package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;
import java.net.URI;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;

/** Kiểm tra snapshot session thực khi lifecycle đổi trong lúc đang đọc. */
class ConsistentSnapshotTest {
    @Test void readsOneSnapshotAcrossConcurrentLifecycleChange() throws Exception {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null, "Dedicated MongoDB fixture required");
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        assertEquals("/d03_pages_fixture", URI.create(uri).getPath());
        var factory = new SimpleMongoClientDatabaseFactory(uri);
        try {
            var mongo = new MongoTemplate(factory);
            String id = UUID.randomUUID().toString();
            mongo.getCollection("documents").insertOne(new Document("_id", id).append("status", "PROCESSING"));
            var established = new CountDownLatch(1);
            var changed = new CountDownLatch(1);
            try (var pool = Executors.newSingleThreadExecutor()) {
                var result = pool.submit(() -> ConsistentSnapshot.read(mongo, (db, session) -> {
                    String first = db.getCollection("documents").find(session, new Document("_id", id)).first().getString("status");
                    established.countDown();
                    try { if (!changed.await(10, TimeUnit.SECONDS)) throw new IllegalStateException("barrier timeout"); }
                    catch (InterruptedException error) { Thread.currentThread().interrupt(); throw new IllegalStateException(error); }
                    String second = db.getCollection("documents").find(session, new Document("_id", id)).first().getString("status");
                    return first + "/" + second;
                }));
                assertTrue(established.await(10, TimeUnit.SECONDS));
                mongo.getCollection("documents").updateOne(new Document("_id", id),
                        new Document("$set", new Document("status", "DELETED")));
                changed.countDown();
                assertEquals("PROCESSING/PROCESSING", result.get(20, TimeUnit.SECONDS));
                assertEquals("DELETED", mongo.getCollection("documents").find(new Document("_id", id)).first().getString("status"));
            } finally { changed.countDown(); }
        } finally { factory.destroy(); }
    }
}
