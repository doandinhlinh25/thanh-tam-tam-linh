package com.linh.document.services.queue.impl;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.constants.DocumentContract;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.repository.ExtractionMessageAuditRepository;
import com.linh.document.services.extraction.impl.ExtractionReservationService;
import java.util.Map;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;

/** Test-owned separate JVM used to exercise durable reservation across process termination. */
public final class WorkerRestartProbe {
    private WorkerRestartProbe() { }

    /**
     * Runs one explicitly selected sandbox reservation or reconciliation probe.
     * @param args fixture URI, tenant, document, job, owner, group, message ID and operation
     * @throws Exception if the sandbox operation cannot be completed
     */
    public static void main(String[] args) throws Exception {
        if (args.length != 8) throw new IllegalArgumentException("Invalid probe arguments");
        var factory = new SimpleMongoClientDatabaseFactory(args[0]);
        try {
            var mongo = new MongoTemplate(factory);
            var configuration = new com.linh.document.configuration.MongoPersistenceConfiguration();
            var transactions = configuration.documentTransactions(configuration.documentTransactionManager(factory));
            var reservations = new ExtractionReservationService(mongo, transactions);
            var worker = new RedisExtractionWorker(new ExtractionAttemptsRepository(mongo), reservations,
                    new ObjectMapper(), new ExtractionMessageAuditRepository(mongo));
            String payload = new ObjectMapper().writeValueAsString(Map.of("event", DocumentContract.INGEST_EVENT,
                    "eventVersion", DocumentContract.EVENT_VERSION, "tenantId", args[1], "documentId", args[2],
                    "documentVersion", 1, "jobId", args[3]));
            String token = worker.reservationIdentity(DocumentContract.INGEST_STREAM, args[5], args[6], payload, args[4]);
            if ("RESERVE".equals(args[7]) || "PREPARE".equals(args[7]) || "COMMIT".equals(args[7])) {
                var reservation = worker.reserveMessage(DocumentContract.INGEST_STREAM, args[5], args[6], payload, args[4], token)
                        .orElseThrow(() -> new IllegalStateException("Reservation not granted"));
                if ("PREPARE".equals(args[7]) || "COMMIT".equals(args[7])) {
                    long fence = ((Number) reservation.get("fencingToken")).longValue();
                    if (!reservations.prepareCommit(args[1], args[2], 1, args[3], args[4], token, fence)) {
                        throw new IllegalStateException("Preparation not granted");
                    }
                    if ("COMMIT".equals(args[7])) {
                        var pages = new com.linh.document.repository.ExtractedPagesRepository(mongo);
                        pages.initializeIndexes();
                        new com.linh.document.services.extraction.impl.ExtractionCommitService(mongo, transactions, pages)
                                .commitSourceBound(args[1], args[2], 1, args[3], token, args[4], fence,
                                        java.util.List.of(new com.linh.document.services.extraction.ExtractedPage(1, "synthetic committed page")));
                        System.out.println("COMMITTED_READY");
                    } else {
                        System.out.println("PREPARED_READY");
                    }
                } else {
                    System.out.println("RESERVATION_READY");
                }
                System.out.flush();
                new java.util.concurrent.CountDownLatch(1).await();
            } else if ("RECONCILE".equals(args[7])) {
                System.out.println("RESOLUTION_" + reservations.reconcile(args[1], args[2], 1, args[3], args[4], token));
                System.out.flush();
            } else if ("RECOVER".equals(args[7])) {
                recover(mongo, transactions, reservations, args[3]);
            } else if ("RECONCILE_COMMIT".equals(args[7])) {
                var processor = processor(mongo, transactions, reservations);
                var ledger = mongo.getCollection("extraction_message_attempts").find(new org.bson.Document("_id", args[3])).first();
                System.out.println("COMMIT_" + processor.reconcile(ledger));
                System.out.flush();
            } else {
                throw new IllegalArgumentException("Unknown probe operation");
            }
        } finally { factory.destroy(); }
    }

    private static com.linh.document.services.extraction.impl.DocumentExtractionProcessor processor(MongoTemplate mongo,
            org.springframework.transaction.support.TransactionTemplate transactions, ExtractionReservationService reservations) {
        var documents = new com.linh.document.repository.DocumentsRepository(mongo, transactions);
        var pages = new com.linh.document.repository.ExtractedPagesRepository(mongo);
        var commits = new com.linh.document.services.extraction.impl.ExtractionCommitService(mongo, transactions, pages);
        var storage = org.mockito.Mockito.mock(com.linh.document.services.storage.IDocumentObjectStore.class);
        var extractor = org.mockito.Mockito.mock(com.linh.document.services.extraction.IPdfTextExtractor.class);
        return new com.linh.document.services.extraction.impl.DocumentExtractionProcessor(documents, reservations,
                storage, extractor, commits, 1048576, new ExtractionMessageAuditRepository(mongo));
    }

    private static void recover(MongoTemplate mongo, org.springframework.transaction.support.TransactionTemplate transactions,
            ExtractionReservationService reservations, String job) throws Exception {
        var processor = processor(mongo, transactions, reservations);
        try (var context = new org.springframework.context.annotation.AnnotationConfigApplicationContext()) {
            context.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("fixture", Map.of(
                    "document.extraction.recovery.enabled", "true", "document.extraction.recovery.delay-ms", "1000")));
            context.registerBean(MongoTemplate.class, () -> mongo);
            context.registerBean(com.linh.document.services.extraction.impl.DocumentExtractionProcessor.class, () -> processor);
            context.registerBean(com.linh.document.services.extraction.impl.PreparedAttemptService.class,
                    () -> new com.linh.document.services.extraction.impl.PreparedAttemptService(mongo, transactions));
            context.registerBean(com.linh.document.services.extraction.impl.ExtractionReservationService.class, () -> reservations);
            context.register(Class.forName("com.linh.document.services.extraction.impl.PreparedRecoveryScheduler"));
            context.refresh();
            long deadline = System.nanoTime() + java.time.Duration.ofSeconds(20).toNanos();
            org.bson.Document ledger;
            do {
                ledger = mongo.getCollection("extraction_message_attempts").find(new org.bson.Document("_id", job)).first();
                if ("FENCED".equals(ledger.getString("commitPhase"))) break;
                Thread.sleep(25);
            } while (System.nanoTime() < deadline);
            if (!"FENCED".equals(ledger.getString("commitPhase"))) throw new IllegalStateException("Recovery did not fence operation");
            System.out.println("RECOVERY_FENCED");
            System.out.flush();
        }
    }
}
