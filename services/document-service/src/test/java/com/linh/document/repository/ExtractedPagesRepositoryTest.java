package com.linh.document.repository;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.linh.document.services.extraction.ExtractedPage;
import java.net.URI;
import java.util.List;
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

/** Kiểm tra atomic replacement và unique index trên MongoDB replica set sandbox. */
class ExtractedPagesRepositoryTest {
    private static SimpleMongoClientDatabaseFactory factory;
    private static MongoTemplate mongo;
    private static ExtractedPagesRepository pages;
    private static TransactionTemplate transactions;

    @BeforeAll
    static void connect() {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null, "Dedicated loopback MongoDB fixture required");
        URI parsed = URI.create(uri);
        assertEquals("127.0.0.1", parsed.getHost());
        assertEquals("/d03_pages_fixture", parsed.getPath());
        factory = new SimpleMongoClientDatabaseFactory(uri);
        mongo = new MongoTemplate(factory);
        pages = new ExtractedPagesRepository(mongo);
        pages.initializeIndexes();
        pages.initializeIndexes();
        transactions = new TransactionTemplate(new MongoTransactionManager(factory));
    }

    @AfterAll
    static void close() throws Exception {
        if (factory != null) factory.destroy();
    }

    @Test
    void replacementPreservesUnicodeEmptyPagesAndIsIdempotent() {
        String document = UUID.randomUUID().toString();
        List<ExtractedPage> input = List.of(new ExtractedPage(1, "Tiếng Việt"), new ExtractedPage(2, ""));
        transactions.executeWithoutResult(status -> pages.replaceInTransaction("tenant-a", document, 1, "job", input));
        transactions.executeWithoutResult(status -> pages.replaceInTransaction("tenant-a", document, 1, "job", input));
        List<Document> saved = mongo.getCollection(ExtractedPagesRepository.COLLECTION)
                .find(new Document("tenantId", "tenant-a").append("documentId", document))
                .sort(new Document("pageNumber", 1)).into(new java.util.ArrayList<>());
        assertEquals(2, saved.size());
        assertEquals("Tiếng Việt", saved.get(0).getString("extractedText"));
        assertEquals("", saved.get(1).getString("extractedText"));
    }

    @Test
    void rollbackPreservesPreviousPages() {
        String document = UUID.randomUUID().toString();
        transactions.executeWithoutResult(status -> pages.replaceInTransaction("tenant-a", document, 1, "job",
                List.of(new ExtractedPage(1, "before"))));
        assertThrows(IllegalStateException.class, () -> transactions.executeWithoutResult(status -> {
            pages.replaceInTransaction("tenant-a", document, 1, "job", List.of(new ExtractedPage(1, "after")));
            throw new IllegalStateException("rollback fixture");
        }));
        Document saved = mongo.getCollection(ExtractedPagesRepository.COLLECTION)
                .find(new Document("tenantId", "tenant-a").append("documentId", document)).first();
        assertEquals("before", saved.getString("extractedText"));
    }

    @Test
    void requiresTransactionAndRejectsInvalidPageSequence() {
        assertThrows(IllegalStateException.class, () -> pages.replaceInTransaction("tenant", "doc", 1,
                "job", List.of(new ExtractedPage(1, "text"))));
        assertThrows(IllegalArgumentException.class, () -> transactions.executeWithoutResult(status ->
                pages.replaceInTransaction("tenant", "doc", 1, "job", List.of(new ExtractedPage(2, "text")))));
    }

    @Test
    void uniqueIndexPreventsDuplicateIdentityAndKeepsTenantsSeparate() {
        String document = UUID.randomUUID().toString();
        transactions.executeWithoutResult(status -> pages.replaceInTransaction("tenant-a", document, 1, "job-a",
                List.of(new ExtractedPage(1, "a"))));
        transactions.executeWithoutResult(status -> pages.replaceInTransaction("tenant-b", document, 1, "job-b",
                List.of(new ExtractedPage(1, "b"))));
        assertEquals(2, mongo.getCollection(ExtractedPagesRepository.COLLECTION)
                .countDocuments(new Document("documentId", document)));
        assertThrows(com.mongodb.MongoWriteException.class, () -> mongo.getCollection(ExtractedPagesRepository.COLLECTION)
                .insertOne(new Document("tenantId", "tenant-a").append("documentId", document)
                        .append("documentVersion", 1).append("pageNumber", 1)));
    }
}
