package com.linh.document.services.queue.impl;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.constants.DocumentContract;
import com.linh.document.entity.Documents;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.utils.IngestionJobIds;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.connection.stream.Consumer;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.connection.stream.ReadOffset;
import org.springframework.data.redis.connection.stream.StreamOffset;
import org.springframework.data.redis.connection.stream.StreamReadOptions;
import org.springframework.data.redis.core.StringRedisTemplate;

/** Real child-JVM termination and reconciliation against sandbox durable state. */
class WorkerProcessRestartTest {
    @Test void killedWorkerReservationIsReconciledByNewJvmWithoutAnotherAttempt() throws Exception { exercise("RESERVE"); }
    @Test void killedPreparedWorkerIsFencedByNewJvmScheduler() throws Exception { exercise("PREPARE"); }
    @Test void killedAfterPageCommitIsReconciledByNewJvm() throws Exception { exercise("COMMIT"); }

    private void exercise(String mode) throws Exception {
        boolean prepared = "PREPARE".equals(mode);
        boolean committed = "COMMIT".equals(mode);
        String base = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        String port = System.getenv("P03_REDIS_PORT");
        Assumptions.assumeTrue(base != null && port != null, "Dedicated MongoDB and Redis fixtures required");
        assertEquals("127.0.0.1", URI.create(base).getHost());
        assertEquals("/d03_pages_fixture", URI.create(base).getPath());
        String id = UUID.randomUUID().toString();
        String tenant = "process-restart-" + id;
        String job = IngestionJobIds.forIdentity(id, 1);
        String group = "d03-process-restart-" + id;
        String owner = "worker-" + id;
        String uri = base.replace("/d03_pages_fixture", "/d03_process_restart_" + id.replace("-", ""));
        var factory = new SimpleMongoClientDatabaseFactory(uri);
        var redisFactory = new LettuceConnectionFactory(new RedisStandaloneConfiguration("127.0.0.1", Integer.parseInt(port)));
        redisFactory.afterPropertiesSet();
        var redis = new StringRedisTemplate(redisFactory);
        redis.afterPropertiesSet();
        Process first = null;
        Process second = null;
        try {
            var mongo = new MongoTemplate(factory);
            var configuration = new com.linh.document.configuration.MongoPersistenceConfiguration();
            var transactions = configuration.documentTransactions(configuration.documentTransactionManager(factory));
            var documents = new DocumentsRepository(mongo, transactions);
            Documents saved = documents.createIfAbsent(new Documents(id, tenant, "course", "user", id,
                    "synthetic.pdf", 10, "a".repeat(64), tenant + "/synthetic.pdf", "COURSE", "UPLOADED", 1, null, null, null, null));
            documents.markQueued(saved);
            String stream = DocumentContract.INGEST_STREAM;
            redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "bootstrap")));
            redis.opsForStream().createGroup(stream, ReadOffset.latest(), group);
            String payload = new ObjectMapper().writeValueAsString(Map.of("event", DocumentContract.INGEST_EVENT,
                    "eventVersion", DocumentContract.EVENT_VERSION, "tenantId", tenant, "documentId", id,
                    "documentVersion", 1, "jobId", job));
            String message = redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", payload))).getValue();
            boolean delivered = false;
            long deliveryDeadline = System.nanoTime() + Duration.ofSeconds(10).toNanos();
            while (!delivered && System.nanoTime() < deliveryDeadline) {
                var records = redis.<String, String>opsForStream().read(Consumer.from(group, owner),
                        StreamReadOptions.empty().count(100).block(Duration.ofSeconds(1)),
                        StreamOffset.create(stream, ReadOffset.lastConsumed()));
                if (records != null) {
                    delivered = records.stream().anyMatch(record -> message.equals(record.getId().getValue()));
                }
            }
            assertTrue(delivered, "The test's source message must be delivered");
            first = start(uri, tenant, id, job, owner, group, message, mode);
            String ready = prepared ? "PREPARED_READY" : committed ? "COMMITTED_READY" : "RESERVATION_READY";
            assertTrue(awaitLine(first, ready, Duration.ofSeconds(30)),
                    "first worker did not persist its checkpoint");
            first.destroyForcibly();
            assertTrue(first.waitFor(20, TimeUnit.SECONDS));
            Document afterCrash = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
            assertNotNull(afterCrash);
            assertEquals(1, afterCrash.getInteger("attemptCount"));
            assertEquals(1L, afterCrash.getLong("fencingToken"));
            assertEquals(1, afterCrash.getList("reservationHistory", Document.class).size());
            assertEquals(1, redis.opsForStream().pending(stream, group,
                    org.springframework.data.domain.Range.closed(message, message), 1).size());
            if (prepared) {
                assertEquals("PREPARED", afterCrash.getString("commitPhase"));
                mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job),
                        new Document("$set", new Document("leaseUntil", new java.util.Date(0))));
            }
            second = start(uri, tenant, id, job, owner, group, message, prepared ? "RECOVER" : committed ? "RECONCILE_COMMIT" : "RECONCILE");
            String resolution = prepared ? "RECOVERY_FENCED" : committed ? "COMMIT_COMMITTED" : "RESOLUTION_CURRENT";
            assertTrue(awaitLine(second, resolution, Duration.ofSeconds(40)),
                    "new worker did not reconcile the durable operation");
            assertTrue(second.waitFor(20, TimeUnit.SECONDS));
            assertEquals(0, second.exitValue());
            Document afterRestart = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
            assertEquals(afterCrash.getString("reservationId"), afterRestart.getString("reservationId"));
            assertEquals(1, afterRestart.getInteger("attemptCount"));
            assertEquals(1L, afterRestart.getLong("fencingToken"));
            assertEquals(1, afterRestart.getList("reservationHistory", Document.class).size());
            if (prepared) {
                assertEquals("FENCED", afterRestart.getString("commitPhase"));
                assertEquals("RETRY_WAIT", afterRestart.getString("state"));
                Document source = new Document("stream", stream).append("group", group).append("messageId", message);
                Document audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
                assertTrue(audit.getList("unresolvedReasons", String.class).contains("OPERATION_FENCED"));
                var pages = new com.linh.document.repository.ExtractedPagesRepository(mongo);
                var commits = new com.linh.document.services.extraction.impl.ExtractionCommitService(mongo, transactions, pages);
                assertThrows(IllegalStateException.class, () -> commits.commitSourceBound(tenant, id, 1, job,
                        afterCrash.getString("reservationId"), owner, 1,
                        java.util.List.of(new com.linh.document.services.extraction.ExtractedPage(1, "stale"))));
            }
            assertEquals(1, redis.opsForStream().pending(stream, group,
                    org.springframework.data.domain.Range.closed(message, message), 1).size());
            assertEquals(committed ? 1 : 0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
            if (committed) {
                assertEquals("EXTRACTED", afterRestart.getString("state"));
                Document committedDocument = mongo.getCollection("documents").find(new Document("_id", id)).first();
                assertEquals("PROCESSING", committedDocument.getString("status"));
                assertEquals(1, committedDocument.getInteger("pageCount"));
                Document source = new Document("stream", stream).append("group", group).append("messageId", message);
                assertEquals("EXTRACTION_COMMITTED", mongo.getCollection("extraction_message_audit")
                        .find(new Document("_id", source)).first().getString("decision"));
                Document page = mongo.getCollection("extracted_pages").find(new Document("documentId", id)).first();
                assertEquals("synthetic committed page", page.getString("extractedText"));
            }
        } finally {
            try {
                try {
                    if (first != null && first.isAlive()) { first.destroyForcibly(); first.waitFor(20, TimeUnit.SECONDS); }
                } finally {
                    if (second != null && second.isAlive()) { second.destroyForcibly(); second.waitFor(20, TimeUnit.SECONDS); }
                }
            } finally {
                try {
                    redis.opsForStream().destroyGroup(DocumentContract.INGEST_STREAM, group);
                } finally {
                    redisFactory.destroy(); factory.destroy();
                }
            }
        }
    }

    private Process start(String uri, String tenant, String document, String job, String owner, String group,
            String message, String operation) throws Exception {
        String classpath = System.getProperty("surefire.test.class.path");
        assertNotNull(classpath, "Surefire test classpath required for child JVM");
        String java = Path.of(System.getProperty("java.home"), "bin", "java.exe").toString();
        return new ProcessBuilder(java, "-cp", classpath, WorkerRestartProbe.class.getName(), uri, tenant,
                document, job, owner, group, message, operation).redirectErrorStream(true).start();
    }

    private boolean awaitLine(Process process, String expected, Duration timeout) throws Exception {
        var reader = new BufferedReader(new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8));
        long deadline = System.nanoTime() + timeout.toNanos();
        while (System.nanoTime() < deadline) {
            while (reader.ready()) {
                String line = reader.readLine();
                if (expected.equals(line)) return true;
            }
            if (!process.isAlive() && !reader.ready()) return false;
            Thread.sleep(25);
        }
        return false;
    }
}
