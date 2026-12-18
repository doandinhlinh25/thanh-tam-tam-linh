package com.linh.document.services.extraction.impl;

import static org.awaitility.Awaitility.await;
import static org.junit.jupiter.api.Assertions.*;

import com.linh.document.configuration.MongoPersistenceConfiguration;
import com.linh.document.entity.Documents;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractedPagesRepository;
import com.linh.document.services.extraction.ExtractedPage;
import com.linh.document.utils.IngestionJobIds;
import com.mongodb.MongoException;
import com.mongodb.ReadConcern;
import com.mongodb.TransactionOptions;
import com.mongodb.WriteConcern;
import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoClients;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.bson.Document;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;

/** Verifies majority committed extraction state across an actual sandbox primary stepdown. */
class MongoReplicaFailoverTest {
    private static final List<Integer> PORTS = List.of(27151, 27152, 27153);
    private static final String SET = "d03-failover";
    private static final String SEEDS = "127.0.0.1:27151,127.0.0.1:27152,127.0.0.1:27153";

    @Test void transactionCachePressureRollsBackExtractionWithoutChangingOwnership() throws Exception {
        String binary = System.getenv("D03_MONGO_BINARY");
        String data = System.getenv("D03_MONGO_DATA_DIR");
        Assumptions.assumeTrue(binary != null && data != null, "Dedicated native MongoDB required");
        try (var replica = NativeReplica.startSingle(Path.of(binary), Path.of(data));
                var client = MongoClients.create("mongodb://127.0.0.1:27154/?replicaSet=" + SET
                        + "&serverSelectionTimeoutMS=30000&readConcernLevel=majority")) {
            var admin = client.getDatabase("admin");
            // This parameter changes retry classification, not the cache capacity or the injected error.
            admin.runCommand(new Document("setParameter", 1).append("transactionTooLargeForCacheThreshold", 0.0));
            String database = "d03_cache_" + UUID.randomUUID().toString().replace("-", "");
            var factory = new SimpleMongoClientDatabaseFactory(client, database);
            var mongo = new MongoTemplate(factory);
            var config = new MongoPersistenceConfiguration();
            var transactions = config.documentTransactions(config.documentTransactionManager(factory));
            var documents = new DocumentsRepository(mongo, transactions);
            documents.initializeIndexes();
            var pages = new ExtractedPagesRepository(mongo);
            pages.initializeIndexes();
            var reservations = new ExtractionReservationService(mongo, transactions);
            var commits = new ExtractionCommitService(mongo, transactions, pages);
            String document = register(documents);
            String job = IngestionJobIds.forIdentity(document, 1);
            String operation = "cache-" + document;
            reservations.reserveWithSource("tenant", document, 1, job, "worker", operation,
                    300000, 5000, 5, "document-ingestion", "group", "1-0").orElseThrow();
            assertTrue(reservations.prepareCommit("tenant", document, 1, job, "worker", operation, 1));
            var db = client.getDatabase(database);
            var ledger = db.getCollection("extraction_message_attempts");
            Document before = ledger.find(new Document("_id", job)).first();
            byte[] bytes = new byte[384 * 1024];
            new java.util.Random(17).nextBytes(bytes);
            String content = java.util.Base64.getEncoder().encodeToString(bytes);
            List<ExtractedPage> extracted = new ArrayList<>();
            int page = 1;
            for (; page <= 320; page++) {
                extracted.add(new ExtractedPage(page, content));
            }
            RuntimeException failure = assertThrows(RuntimeException.class, () ->
                    commits.commitSourceBound("tenant", document, 1, job, operation, "worker", 1, extracted));
            boolean cacheFailure = false;
            for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
                if (cause instanceof MongoException error && error.getCode() == 388) cacheFailure = true;
            }
            assertTrue(cacheFailure, "Expected a real TransactionTooLargeForCache error");
            Document after = ledger.find(new Document("_id", job)).first();
            assertEquals(before.get("reservationHistory"), after.get("reservationHistory"));
            assertEquals(before.get("attemptCount"), after.get("attemptCount"));
            assertEquals(before.get("fencingToken"), after.get("fencingToken"));
            assertEquals(before.get("ownerId"), after.get("ownerId"));
            assertEquals("PREPARED", after.getString("commitPhase"));
            assertEquals(0, db.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
            Document current = db.getCollection(DocumentsRepository.DOCUMENTS).find(new Document("_id", document)).first();
            assertEquals("PROCESSING", current.getString("status"));
            assertNull(current.get("pageCount"));
            assertEquals(ExtractionCommitService.CommitResolution.UNKNOWN,
                    commits.reconcileCommitted("tenant", document, 1, job, operation, "worker", 1));
        }
    }

    @Test void committedPagesAndTerminalIntentSurvivePrimaryStepdown() throws Exception {
        String binary = System.getenv("D03_MONGO_BINARY");
        String data = System.getenv("D03_MONGO_DATA_DIR");
        Assumptions.assumeTrue(binary != null && data != null, "Dedicated native MongoDB replica set required");
        try (var replica = NativeReplica.start(Path.of(binary), Path.of(data));
                MongoClient client = MongoClients.create("mongodb://" + SEEDS + "/?replicaSet=" + SET
                        + "&serverSelectionTimeoutMS=30000&readConcernLevel=majority")) {
            String database = "d03_failover_" + UUID.randomUUID().toString().replace("-", "");
            var factory = new SimpleMongoClientDatabaseFactory(client, database);
            var mongo = new MongoTemplate(factory);
            var config = new MongoPersistenceConfiguration();
            var transactions = config.documentTransactions(config.documentTransactionManager(factory));
            var documents = new DocumentsRepository(mongo, transactions);
            documents.initializeIndexes();
            var pages = new ExtractedPagesRepository(mongo);
            pages.initializeIndexes();
            var reservations = new ExtractionReservationService(mongo, transactions);
            var commits = new ExtractionCommitService(mongo, transactions, pages);
            String extracted = register(documents);
            String failed = register(documents);
            String prepared = register(documents);
            String extractedJob = IngestionJobIds.forIdentity(extracted, 1);
            String failedJob = IngestionJobIds.forIdentity(failed, 1);
            String preparedJob = IngestionJobIds.forIdentity(prepared, 1);
            reservations.reserveWithSource("tenant", extracted, 1, extractedJob, "worker", "extract-" + extracted,
                    60000, 5000, 5, "document-ingestion", "group", "1-0").orElseThrow();
            assertTrue(reservations.prepareCommit("tenant", extracted, 1, extractedJob, "worker", "extract-" + extracted, 1));
            commits.commitSourceBound("tenant", extracted, 1, extractedJob, "extract-" + extracted, "worker", 1,
                    List.of(new ExtractedPage(1, "synthetic failover fixture")));
            Document failure = reservations.reserveWithSource("tenant", failed, 1, failedJob, "worker", "fail-" + failed,
                    60000, 5000, 5, "document-ingestion", "group", "2-0").orElseThrow();
            assertTrue(reservations.decideTerminalExtractionFailure(failure, "PDF_INVALID"));
            reservations.reserveWithSource("tenant", prepared, 1, preparedJob, "worker", "prepared-" + prepared,
                    60000, 5000, 5, "document-ingestion", "group", "3-0").orElseThrow();
            assertTrue(reservations.prepareCommit("tenant", prepared, 1, preparedJob, "worker", "prepared-" + prepared, 1));

            String oldPrimary = client.getDatabase("admin").runCommand(new Document("hello", 1)).getString("primary");
            assertNotNull(oldPrimary);
            try (var session = client.startSession();
                    MongoClient direct = MongoClients.create("mongodb://" + oldPrimary + "/?directConnection=true")) {
                session.startTransaction(TransactionOptions.builder().writeConcern(WriteConcern.MAJORITY).build());
                client.getDatabase(database).getCollection("transaction_probe").insertOne(session, new Document("_id", "uncommitted"));
                try {
                    direct.getDatabase("admin").runCommand(new Document("replSetStepDown", 20).append("force", true));
                } catch (MongoException expectedDuringStepdown) {
                    // A stepdown may close the command connection; verify the election below.
                }
                await().atMost(Duration.ofSeconds(60)).pollInterval(Duration.ofMillis(500)).ignoreExceptionsInstanceOf(MongoException.class)
                        .until(() -> {
                            String primary = client.getDatabase("admin").runCommand(new Document("hello", 1)).getString("primary");
                            return primary != null && !primary.equals(oldPrimary);
                        });
                assertThrows(MongoException.class, session::commitTransaction);
            }
            var db = client.getDatabase(database).withReadConcern(ReadConcern.MAJORITY);
            assertEquals(0, db.getCollection("transaction_probe").countDocuments());
            assertEquals(1, db.getCollection("extracted_pages").countDocuments(new Document("documentId", extracted)));
            assertEquals("PROCESSING", db.getCollection("documents").find(new Document("_id", extracted)).first().getString("status"));
            Document ledger = db.getCollection("extraction_message_attempts").find(new Document("_id", extractedJob)).first();
            assertNotNull(ledger);
            assertEquals("COMMITTED", ledger.getString("commitPhase"));
            assertEquals(1, ledger.getInteger("attemptCount"));
            assertEquals(1L, ledger.getLong("fencingToken"));
            assertEquals(1, ledger.getList("reservationHistory", Document.class).size());
            Document terminal = db.getCollection(DocumentsRepository.INGESTION_INTENTS).find(new Document("_id", failedJob)).first();
            assertNotNull(terminal);
            assertEquals("PENDING", terminal.get("deadLetterPublication", Document.class).getString("state"));
            assertEquals("PDF_INVALID", terminal.get("terminalPublication", Document.class).getString("reason"));
            assertEquals(3, db.getCollection("extraction_message_audit").countDocuments(new Document("tenantId", "tenant")));
            assertTrue(reservations.reserveWithSource("tenant", extracted, 1, extractedJob, "other", "new-" + extracted,
                    60000, 5000, 5, "document-ingestion", "group", "3-0").isEmpty());
            assertThrows(IllegalStateException.class, () -> commits.commitSourceBound("tenant", prepared, 1, preparedJob,
                    "prepared-" + prepared, "stale", 2, List.of(new ExtractedPage(1, "stale"))));
            commits.commitSourceBound("tenant", prepared, 1, preparedJob, "prepared-" + prepared, "worker", 1,
                    List.of(new ExtractedPage(1, "synthetic recovered fixture")));
            assertEquals(1, db.getCollection("extracted_pages").countDocuments(new Document("documentId", prepared)));
            Document recovered = db.getCollection("extraction_message_attempts").find(new Document("_id", preparedJob)).first();
            assertEquals(1, recovered.getInteger("attemptCount"));
            assertEquals(1L, recovered.getLong("fencingToken"));

            String unavailable = register(documents);
            String unavailableJob = IngestionJobIds.forIdentity(unavailable, 1);
            Document beforeOutage = db.getCollection("extraction_message_attempts")
                    .find(new Document("_id", unavailableJob)).first();
            assertNotNull(beforeOutage);
            replica.stopNodes();
            try (MongoClient disconnected = MongoClients.create("mongodb://" + SEEDS + "/?replicaSet=" + SET
                    + "&serverSelectionTimeoutMS=1500&connectTimeoutMS=1000")) {
                var offlineFactory = new SimpleMongoClientDatabaseFactory(disconnected, database);
                var offlineMongo = new MongoTemplate(offlineFactory);
                var offlineTransactions = config.documentTransactions(config.documentTransactionManager(offlineFactory));
                var offlineReservations = new ExtractionReservationService(offlineMongo, offlineTransactions);
                assertThrows(RuntimeException.class, () -> offlineReservations.reserveWithSource("tenant", unavailable, 1,
                        unavailableJob, "worker", "outage-" + unavailable, 60000, 5000, 5,
                        "document-ingestion", "group", "4-0"));
            }
            replica.restartNodes();
            Document afterOutage = db.getCollection("extraction_message_attempts")
                    .find(new Document("_id", unavailableJob)).first();
            assertNotNull(afterOutage);
            assertEquals(beforeOutage.get("attemptCount"), afterOutage.get("attemptCount"));
            assertEquals(beforeOutage.get("fencingToken"), afterOutage.get("fencingToken"));
            assertEquals(beforeOutage.get("reservationHistory"), afterOutage.get("reservationHistory"));
            assertEquals(0, db.getCollection("extracted_pages").countDocuments(new Document("documentId", unavailable)));
            reservations.reserveWithSource("tenant", unavailable, 1, unavailableJob, "worker", "outage-" + unavailable,
                    60000, 5000, 5, "document-ingestion", "group", "4-0").orElseThrow();
            Document resumed = db.getCollection("extraction_message_attempts").find(new Document("_id", unavailableJob)).first();
            assertEquals(1, resumed.getInteger("attemptCount"));
            assertEquals(1L, resumed.getLong("fencingToken"));
        }
    }

    private String register(DocumentsRepository documents) {
        String id = UUID.randomUUID().toString();
        Documents uploaded = documents.createIfAbsent(new Documents(id, "tenant", "course", "user", id,
                "fixture.pdf", 10, "a".repeat(64), "tenant/" + id, "COURSE", "UPLOADED", 1, null, null, null, null));
        documents.markQueued(uploaded);
        return id;
    }

    /** Owns only the three processes and data directory explicitly assigned to this test. */
    private static final class NativeReplica implements AutoCloseable {
        private final List<Process> processes = new ArrayList<>();
        private Path binary;
        private Path run;

        static NativeReplica startSingle(Path binaryPath, Path dataPath) throws Exception {
            Path binary = binaryPath.toAbsolutePath().normalize();
            Path data = dataPath.toAbsolutePath().normalize();
            if (!Files.isRegularFile(binary) || !data.startsWith(binary.getParent()) || data.equals(binary.getParent())) {
                throw new IllegalStateException("Native MongoDB requires a separate data directory beside the binary");
            }
            requireUnusedPort(27154);
            Files.createDirectories(data);
            var replica = new NativeReplica();
            replica.binary = binary;
            replica.run = Files.createDirectory(data.resolve(UUID.randomUUID().toString()));
            try {
                replica.startNode(binary, replica.run, 27154);
                try (var direct = MongoClients.create("mongodb://127.0.0.1:27154/?directConnection=true&serverSelectionTimeoutMS=1000")) {
                    await().atMost(Duration.ofSeconds(60)).pollInterval(Duration.ofMillis(500)).ignoreExceptionsInstanceOf(MongoException.class)
                            .until(() -> direct.getDatabase("admin").runCommand(new Document("ping", 1)).getDouble("ok") == 1.0);
                    direct.getDatabase("admin").runCommand(new Document("replSetInitiate", new Document("_id", SET)
                            .append("members", List.of(new Document("_id", 0).append("host", "127.0.0.1:27154")))));
                    await().atMost(Duration.ofSeconds(60)).pollInterval(Duration.ofMillis(500)).ignoreExceptionsInstanceOf(MongoException.class)
                            .until(() -> Boolean.TRUE.equals(direct.getDatabase("admin").runCommand(new Document("hello", 1))
                                    .getBoolean("isWritablePrimary")));
                }
                return replica;
            } catch (Exception | AssertionError error) {
                replica.close();
                throw error;
            }
        }

        static NativeReplica start(Path binaryPath, Path dataPath) throws Exception {
            Path binary = binaryPath.toAbsolutePath().normalize();
            Path data = dataPath.toAbsolutePath().normalize();
            if (!Files.isRegularFile(binary) || !data.startsWith(binary.getParent()) || data.equals(binary.getParent())) {
                throw new IllegalStateException("Native MongoDB requires a separate data directory beside the binary");
            }
            PORTS.forEach(NativeReplica::requireUnusedPort);
            Files.createDirectories(data);
            Path run = Files.createDirectory(data.resolve(UUID.randomUUID().toString()));
            var replica = new NativeReplica();
            replica.binary = binary;
            replica.run = run;
            try {
                for (Integer port : PORTS) replica.startNode(binary, run, port);
                try (MongoClient direct = MongoClients.create("mongodb://127.0.0.1:27151/?directConnection=true&serverSelectionTimeoutMS=1000")) {
                    await().atMost(Duration.ofSeconds(60)).pollInterval(Duration.ofMillis(500)).ignoreExceptionsInstanceOf(MongoException.class)
                            .until(() -> direct.getDatabase("admin").runCommand(new Document("ping", 1)).getDouble("ok") == 1.0);
                    direct.getDatabase("admin").runCommand(new Document("replSetInitiate", new Document("_id", SET)
                            .append("members", List.of(new Document("_id", 0).append("host", "127.0.0.1:27151"),
                                    new Document("_id", 1).append("host", "127.0.0.1:27152"),
                                    new Document("_id", 2).append("host", "127.0.0.1:27153")))));
                }
                try (MongoClient client = MongoClients.create("mongodb://" + SEEDS + "/?replicaSet=" + SET + "&serverSelectionTimeoutMS=1000")) {
                    await().atMost(Duration.ofSeconds(90)).pollInterval(Duration.ofMillis(500)).ignoreExceptionsInstanceOf(MongoException.class)
                            .until(() -> Boolean.TRUE.equals(client.getDatabase("admin").runCommand(new Document("hello", 1)).getBoolean("isWritablePrimary")));
                }
                return replica;
            } catch (Exception | AssertionError error) {
                replica.close();
                throw error;
            }
        }

        private void startNode(Path binary, Path run, int port) throws Exception {
            Path node = Files.createDirectories(run.resolve("node-" + port));
            processes.add(new ProcessBuilder(binary.toString(), "--dbpath", node.toString(), "--bind_ip", "127.0.0.1",
                    "--port", Integer.toString(port), "--replSet", SET, "--wiredTigerCacheSizeGB", "0.25",
                    "--setParameter", "diagnosticDataCollectionEnabled=false", "--quiet")
                    .redirectOutput(ProcessBuilder.Redirect.DISCARD).redirectError(ProcessBuilder.Redirect.DISCARD).start());
        }

        private static void requireUnusedPort(int port) {
            try (var socket = new Socket()) {
                socket.connect(new InetSocketAddress("127.0.0.1", port), 300);
                throw new IllegalStateException("Sandbox MongoDB port already in use: " + port);
            } catch (java.net.ConnectException unused) {
                // No listener on the assigned loopback port.
            } catch (java.io.IOException error) {
                throw new IllegalStateException("Cannot verify sandbox port", error);
            }
        }

        void restartNodes() throws Exception {
            for (Integer port : PORTS) {
                requireUnusedPort(port);
                startNode(binary, run, port);
            }
            try (MongoClient client = MongoClients.create("mongodb://" + SEEDS + "/?replicaSet=" + SET
                    + "&serverSelectionTimeoutMS=1000")) {
                await().atMost(Duration.ofSeconds(90)).pollInterval(Duration.ofMillis(500))
                        .ignoreExceptionsInstanceOf(MongoException.class)
                        .until(() -> Boolean.TRUE.equals(client.getDatabase("admin")
                                .runCommand(new Document("hello", 1)).getBoolean("isWritablePrimary")));
            }
        }

        void stopNodes() throws Exception {
            for (Process process : processes) {
                process.destroy();
                if (!process.waitFor(15, TimeUnit.SECONDS)) {
                    process.destroyForcibly();
                    if (!process.waitFor(10, TimeUnit.SECONDS)) throw new IllegalStateException("MongoDB sandbox did not stop");
                }
            }
            processes.clear();
        }

        @Override public void close() throws Exception {
            stopNodes();
        }
    }
}
