package com.linh.document.repository;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.net.URI;
import java.util.UUID;
import org.bson.Document;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;

/** Kiểm tra namespace và index của ledger bằng MongoDB fixture riêng. */
class ExtractionAttemptsRepositoryTest {
    private static SimpleMongoClientDatabaseFactory factory;
    private static MongoTemplate mongo;
    private static ExtractionAttemptsRepository attempts;

    @BeforeAll
    static void connect() {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null, "Dedicated loopback MongoDB fixture required");
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        assertEquals("/d03_pages_fixture", URI.create(uri).getPath());
        factory = new SimpleMongoClientDatabaseFactory(uri);
        mongo = new MongoTemplate(factory);
        attempts = new ExtractionAttemptsRepository(mongo);
        attempts.initializeIndexes();
        attempts.initializeIndexes();
    }

    @AfterAll
    static void close() throws Exception {
        if (factory != null) factory.destroy();
    }

    @Test
    void unknownHistoryIsNotCreatedAndJobIdentityIsScoped() {
        String id = UUID.randomUUID().toString();
        assertTrue(attempts.findVerified("tenant-a", id, 1, id).isEmpty());
        mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).insertOne(new Document("_id", id)
                .append("tenantId", "tenant-a").append("documentId", id).append("documentVersion", 1)
                .append("reservationId", "reservation-" + id));
        assertTrue(attempts.findVerified("tenant-a", id, 1, id).isPresent());
        assertFalse(attempts.findVerified("tenant-b", id, 1, id).isPresent());
        assertFalse(attempts.findVerified("tenant-a", id, 2, id).isPresent());
        assertThrows(com.mongodb.MongoWriteException.class, () -> mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                .insertOne(new Document("_id", "duplicate-" + id).append("tenantId", "tenant-a")
                        .append("documentId", id).append("documentVersion", 1)));
    }
}
