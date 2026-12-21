package com.linh.document.services.business;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.springframework.data.mongodb.core.query.Criteria.where;
import static org.springframework.data.mongodb.core.query.Query.query;

import com.linh.document.exception.DocumentException;
import com.linh.document.services.storage.IDocumentObjectStore;
import java.net.URI;
import java.util.List;
import java.util.UUID;
import org.bson.Document;
import org.bson.types.ObjectId;
import org.junit.jupiter.api.*;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.transaction.support.TransactionTemplate;

class CourseDeletionMongoTest {
    static SimpleMongoClientDatabaseFactory factory;
    static MongoTemplate mongo;
    static TransactionTemplate tx;
    final String tenant = new ObjectId().toHexString(), course = new ObjectId().toHexString();
    final String owner = new ObjectId().toHexString(), actor = new ObjectId().toHexString();
    final String id = UUID.randomUUID().toString(), key = tenant + "/" + course + "/" + id + "/1.pdf";
    final IDocumentObjectStore objects = mock(IDocumentObjectStore.class);
    DocumentOperationsService operations;
    CourseDocumentDeletion service;

    @BeforeAll static void start() {
        String uri = System.getenv("DOCUMENT_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null);
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        assertEquals("/document_sandbox", URI.create(uri).getPath());
        factory = new SimpleMongoClientDatabaseFactory(uri);
        mongo = new MongoTemplate(factory);
        tx = new TransactionTemplate(new MongoTransactionManager(factory));
        new com.linh.document.repository.DocumentsRepository(mongo, tx).initializeIndexes();
    }

    @BeforeEach void seed() {
        operations = new DocumentOperationsService(mongo, tx, objects, true, true, true);
        service = new CourseDocumentDeletion(mongo, operations);
        mongo.insert(new Document("_id", id).append("tenantId", tenant).append("courseId", course)
                .append("accessScope", "COURSE").append("uploaderUserId", owner).append("idempotencyKey", id)
                .append("status", "COMPLETED").append("indexStatus", "READY").append("activeGeneration", "g")
                .append("activeVectorIndex", new Document("indexVersion", "v1")).append("storageKey", key)
                .append("documentVersion", 1).append("artifactExcerpt", "private"), "documents");
    }

    @AfterEach void clear() {
        for (var name : List.of("documents", CourseDocumentDeletion.JOBS, "document_operation_audit",
                "extraction_message_attempts", "ingestion_jobs", "extraction_publication_intents"))
            mongo.remove(query(where("tenantId").is(tenant)), name);
    }

    @AfterAll static void close() throws Exception { if (factory != null) factory.destroy(); }

    Document current() { return mongo.findById(id, Document.class, "documents"); }

    @Test void acceptsOnceAndFencesPendingWork() {
        var row = new Document("documentId", id).append("tenantId", tenant).append("documentVersion", 1);
        mongo.insert(new Document(row).append("state", "EXTRACTED").append("fencingToken", 3L)
                .append("publishClaim", "claim"), "extraction_message_attempts");
        mongo.insert(new Document(row).append("state", "CLAIMED").append("claimToken", "token"),
                "extraction_publication_intents");
        mongo.insert(new Document(row).append("status", "PROCESSING"), "ingestion_jobs");
        var result = service.accept(tenant, course, id, actor);
        assertEquals(result, service.accept(tenant, course, id, actor));
        assertEquals(result, service.progress(tenant, course, id));
        assertEquals("DELETING", result.get("status"));
        assertFalse(result.toString().contains(key));
        var doc = current();
        assertEquals("DELETING", doc.getString("status"));
        assertNotNull(doc.get("deletedAt"));
        assertNull(doc.get("activeVectorIndex"));
        assertNull(doc.get("artifactExcerpt"));
        assertThrows(DocumentException.class, () -> operations.document(tenant, course, id));
        assertEquals(1, mongo.count(query(where("tenantId").is(tenant)), "document_operation_audit"));
        var filter = query(where("documentId").is(id));
        var attempt = mongo.findOne(filter, Document.class, "extraction_message_attempts");
        assertEquals(4L, attempt.getLong("fencingToken"));
        assertNull(attempt.get("publishClaim"));
        assertEquals("CANCELLED", mongo.findOne(filter, Document.class, "ingestion_jobs").get("status"));
        assertEquals("CANCELLED", mongo.findOne(filter, Document.class, "extraction_publication_intents").get("state"));
    }

    @Test void rejectsOtherScopesAndDoesNotLeakProgress() {
        assertThrows(DocumentException.class, () -> service.progress(tenant, course, id));
        assertThrows(DocumentException.class, () -> service.accept(owner, course, id, actor));
        assertThrows(DocumentException.class, () -> service.accept(tenant, owner, id, actor));
        assertEquals("COMPLETED", current().getString("status"));
        service.accept(tenant, course, id, actor);
        assertThrows(DocumentException.class, () -> service.progress(tenant, owner, id));
    }
}
