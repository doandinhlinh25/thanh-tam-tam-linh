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
    void enabledSchedulerFencesExpiredPreparedIntentWithoutNewAttempt() throws Exception {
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
                    new Document("$set", new Document("leaseUntil", new Date(0))));
            new ApplicationContextRunner().withUserConfiguration(PreparedRecoveryScheduler.class)
                    .withBean(MongoTemplate.class, () -> mongo)
                    .withBean(DocumentExtractionProcessor.class, () -> processor)
                    .withPropertyValues("document.extraction.recovery.enabled=true", "document.extraction.recovery.delay-ms=1000")
                    .run(context -> await().atMost(Duration.ofSeconds(15)).untilAsserted(() -> assertEquals("FENCED",
                            mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first().getString("commitPhase"))));
            Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job(id))).first();
            assertEquals("RETRY_WAIT", ledger.getString("state"));
            assertEquals(1, ledger.getInteger("attemptCount"));
            assertEquals(1L, ledger.getLong("fencingToken"));
            assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
            assertEquals("OBSERVED", mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first().getString("decision"));
            assertThrows(IllegalStateException.class, () -> commits.commitSourceBound("t", id, 1, job(id), token,
                    "worker", 1, List.of(new ExtractedPage(1, "stale"))));
            verifyNoInteractions(storage);
        } finally { factory.destroy(); }
    }
}
