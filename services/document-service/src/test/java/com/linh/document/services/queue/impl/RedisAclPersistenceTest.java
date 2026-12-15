package com.linh.document.services.queue.impl;

import static org.junit.jupiter.api.Assertions.*;

import com.linh.document.constants.DocumentContract;
import io.lettuce.core.ClientOptions;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Range;
import org.springframework.data.redis.connection.RedisPassword;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.connection.stream.Consumer;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.connection.stream.ReadOffset;
import org.springframework.data.redis.connection.stream.StreamOffset;
import org.springframework.data.redis.connection.stream.StreamReadOptions;
import org.springframework.data.redis.core.StringRedisTemplate;

/** Checks ACL isolation and AOF replay on a dedicated, test-owned Redis process. */
class RedisAclPersistenceTest {
    private static final int PORT = 16395;

    @Test
    void linuxCrashBeforeAofSyncReconcilesWithoutEarlyAck() throws Exception {
        String rootValue = System.getenv("D03_REDIS_LINUX_ROOT");
        String mongoUri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        Assumptions.assumeTrue(rootValue != null && mongoUri != null, "Linux Redis and MongoDB sandbox required");
        var uri = java.net.URI.create(mongoUri);
        assertEquals("127.0.0.1", uri.getHost());
        assertEquals("/d03_pages_fixture", uri.getPath());
        String suffix = UUID.randomUUID().toString();
        var factory = new org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory(
                mongoUri.replace("/d03_pages_fixture", "/d03_fsync_" + suffix.replace("-", "")));
        String admin = UUID.randomUUID().toString(), worker = UUID.randomUUID().toString();
        String publisher = UUID.randomUUID().toString(), operator = UUID.randomUUID().toString();
        String producer = UUID.randomUUID().toString(), group = "fsync-" + suffix;
        String tenant = "declared-" + suffix, document = "document-" + suffix;
        String job = com.linh.document.utils.IngestionJobIds.forIdentity(document, 1);
        String source = DocumentContract.INGEST_STREAM;
        Path root = Path.of(rootValue);
        try (var server = NativeRedis.start(root.resolve("runtime/usr/local/bin/redis-server"), root.resolve("data"),
                root, admin, worker, publisher, operator, producer);
                var consumer = connection("worker", worker); var writer = connection("publisher", publisher);
                var sender = connection("producer", producer); var reader = connection("operator", operator)) {
            var mongo = new org.springframework.data.mongodb.core.MongoTemplate(factory);
            var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
            var audits = new com.linh.document.repository.ExtractionMessageAuditRepository(mongo);
            var workerRedis = template(consumer);
            try (var administrator = connection("admin", admin)) {
                var redis = template(administrator);
                redis.opsForStream().add(source, Map.of("payload", "bootstrap"));
                redis.opsForStream().createGroup(source, ReadOffset.latest(), group);
            }
            String payload = mapper.writeValueAsString(Map.of("event", DocumentContract.INGEST_EVENT,
                    "eventVersion", DocumentContract.EVENT_VERSION, "tenantId", tenant, "documentId", document,
                    "documentVersion", 1, "jobId", job));
            String messageId = template(sender).opsForStream().add(MapRecord.create(source, Map.of("payload", payload))).getValue();
            var records = workerRedis.<String, String>opsForStream().read(Consumer.from(group, "worker"),
                    StreamReadOptions.empty().count(1), StreamOffset.create(source, ReadOffset.lastConsumed()));
            assertEquals(messageId, records.get(0).getId().getValue());
            var message = records.get(0);
            mongo.getCollection("documents").insertOne(new org.bson.Document("_id", document)
                    .append("tenantId", "actual-" + suffix).append("documentVersion", 1).append("status", "PROCESSING"));
            var transactions = new org.springframework.transaction.support.TransactionTemplate(
                    new org.springframework.data.mongodb.MongoTransactionManager(factory));
            var extractionWorker = new RedisExtractionWorker(new com.linh.document.repository.ExtractionAttemptsRepository(mongo),
                    new com.linh.document.services.extraction.impl.ExtractionReservationService(mongo, transactions), mapper, audits);
            assertTrue(extractionWorker.reserveMessage(source, group, messageId, payload, "worker", "reservation-" + suffix).isEmpty());
            var acknowledger = new SafeExtractionAcknowledger(workerRedis, audits, mapper);
            assertFalse(acknowledger.acknowledgeTerminal(message, group));
            server.stop();
            Path arm = server.directory.resolve("fsync.arm");
            Path evidence = server.directory.resolve("fsync.evidence");
            Path tracer = Path.of(getClass().getResource("/redis/trace_aof_fsync.py").toURI());
            server.startTraced(tracer, arm, evidence);
            long baseline;
            try (var files = Files.list(server.directory.resolve("appendonlydir"))) {
                baseline = Files.size(files.filter(path -> path.toString().endsWith(".incr.aof")).findFirst().orElseThrow());
            }
            Files.writeString(arm, Long.toString(baseline));
            assertEquals(0, new QuarantinePublicationDispatcher(mongo, template(writer), mapper, 10, 1000, 3000)
                    .dispatchPending(10));
            assertTrue(server.process.waitFor(20, TimeUnit.SECONDS), "Traced Redis did not crash");
            assertTrue(Files.exists(evidence), "No AOF sync syscall was intercepted");
            var sync = Files.readAllLines(evidence);
            assertTrue("74".equals(sync.get(0)) || "75".equals(sync.get(0)));
            assertTrue(Long.parseLong(sync.get(1)) > Long.parseLong(sync.get(2)));
            assertFalse(acknowledger.acknowledgeTerminal(message, group));
            server.start();
            try (var recoveredConsumer = connection("worker", worker); var recoveredWriter = connection("publisher", publisher);
                    var recoveredReader = connection("operator", operator)) {
                var recoveredRedis = template(recoveredConsumer);
                var recoveredAck = new SafeExtractionAcknowledger(recoveredRedis, audits, mapper);
                assertEquals(1, recoveredRedis.opsForStream().pending(source, group, Range.closed(messageId, messageId), 1).size());
                long restored = template(recoveredReader).opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()).size();
                assertTrue(restored <= 1, "Recovery must not duplicate the terminal record");
                Thread.sleep(1100);
                assertEquals(1, new QuarantinePublicationDispatcher(mongo, template(recoveredWriter), mapper, 10, 1000, 3000)
                        .dispatchPending(10));
                assertEquals(1, template(recoveredReader).opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()).size());
                assertTrue(recoveredAck.acknowledgeTerminal(message, group));
                assertEquals(0, recoveredRedis.opsForStream().pending(source, group, Range.closed(messageId, messageId), 1).size());
            }
            assertEquals(0, mongo.getCollection("extraction_message_attempts").countDocuments());
        } finally {
            try { factory.getMongoDatabase().drop(); }
            finally { factory.destroy(); }
        }
    }

    @Test
    void linuxPendingScanWrapsEvenWhenNewMessagesKeepArriving() throws Exception {
        String rootValue = System.getenv("D03_REDIS_LINUX_ROOT");
        Assumptions.assumeTrue(rootValue != null, "Dedicated Linux Redis required");
        Path root = Path.of(rootValue);
        String admin = UUID.randomUUID().toString(), worker = UUID.randomUUID().toString();
        String publisher = UUID.randomUUID().toString(), operator = UUID.randomUUID().toString();
        String producer = UUID.randomUUID().toString(), group = "fairness-" + UUID.randomUUID();
        String owner = "fairness-worker-" + UUID.randomUUID();
        String stream = DocumentContract.INGEST_STREAM;
        try (var server = NativeRedis.start(root.resolve("runtime/usr/local/bin/redis-server"), root.resolve("data"),
                root, admin, worker, publisher, operator, producer);
                var administrator = connection("admin", admin); var consumerConnection = connection("worker", worker);
                var sender = connection("producer", producer)) {
            var administratorRedis = template(administrator);
            var workerRedis = template(consumerConnection);
            var producerRedis = template(sender);
            var consumer = Consumer.from(group, owner);
            var offset = StreamOffset.create(stream, ReadOffset.lastConsumed());
            administratorRedis.opsForStream().add(stream, Map.of("payload", "bootstrap"));
            administratorRedis.opsForStream().createGroup(stream, ReadOffset.latest(), group);
            String first = producerRedis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "{}"))).getValue();
            producerRedis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "{}")));
            assertEquals(2, workerRedis.<String, String>opsForStream().read(consumer, StreamReadOptions.empty().count(2), offset).size());
            Thread.sleep(1100L);
            var recovery = new PendingExtractionRecovery(workerRedis,
                    org.mockito.Mockito.mock(org.springframework.data.mongodb.core.MongoTemplate.class),
                    org.mockito.Mockito.mock(RedisExtractionWorker.class), null, group, owner, 1000, 1000, 1);
            recovery.scan();
            long firstDeliveryCount = workerRedis.opsForStream().pending(stream, group, Range.closed(first, first), 1)
                    .get(0).getTotalDeliveryCount();
            int arrivalsBeforeFirstRedelivery = 0;
            for (int arrival = 0; arrival < 6; arrival++) {
                Thread.sleep(1100L);
                recovery.scan();
                producerRedis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "{}")));
                assertEquals(1, workerRedis.<String, String>opsForStream()
                        .read(consumer, StreamReadOptions.empty().count(1), offset).size());
                long currentDeliveryCount = workerRedis.opsForStream().pending(stream, group, Range.closed(first, first), 1)
                        .get(0).getTotalDeliveryCount();
                if (currentDeliveryCount > firstDeliveryCount) {
                    arrivalsBeforeFirstRedelivery = arrival + 1;
                    break;
                }
            }
            assertTrue(arrivalsBeforeFirstRedelivery >= 2,
                    "New pending entries must continue arriving until the scan revisits its earliest entry");
            assertEquals(2 + arrivalsBeforeFirstRedelivery,
                    workerRedis.opsForStream().pending(stream, group).getTotalPendingMessages());
        }
    }

    @Test void restartPreservesAclPendingTerminalEntriesAndDeduplication() throws Exception {
        String binary = System.getenv("D03_REDIS_BINARY");
        String data = System.getenv("D03_REDIS_DATA_DIR");
        String linux = System.getenv("D03_REDIS_LINUX_ROOT");
        Assumptions.assumeTrue(linux != null || (binary != null && data != null), "Dedicated native Redis required");
        String adminPassword = UUID.randomUUID().toString();
        String workerPassword = UUID.randomUUID().toString();
        String publisherPassword = UUID.randomUUID().toString();
        String operatorPassword = UUID.randomUUID().toString();
        String producerPassword = UUID.randomUUID().toString();
        String source = DocumentContract.INGEST_STREAM;
        String group = "d03-persistence-" + UUID.randomUUID();
        String identity = UUID.randomUUID().toString();
        try (var server = NativeRedis.start(linux == null ? Path.of(binary) : Path.of(linux, "runtime", "usr", "local", "bin", "redis-server"),
                linux == null ? Path.of(data) : Path.of(linux, "data"), linux == null ? null : Path.of(linux),
                adminPassword, workerPassword, publisherPassword, operatorPassword, producerPassword)) {
            try (var admin = connection("admin", adminPassword); var worker = connection("worker", workerPassword);
                    var publisher = connection("publisher", publisherPassword); var operator = connection("operator", operatorPassword);
                    var producer = connection("producer", producerPassword); var anonymous = connection(null, null)) {
                var adminRedis = template(admin);
                var workerRedis = template(worker);
                var operatorRedis = template(operator);
                assertThrows(RuntimeException.class, () -> anonymous.getConnection().ping());
                template(producer).opsForStream().add(source, Map.of("payload", "synthetic"));
                adminRedis.opsForStream().createGroup(source, ReadOffset.latest(), group);
                template(producer).opsForStream().add(source, Map.of("payload", "pending"));
                var records = workerRedis.opsForStream().read(Consumer.from(group, "worker"),
                        StreamReadOptions.empty().count(1), StreamOffset.create(source, ReadOffset.lastConsumed()));
                assertEquals(1, records.size());
                assertEquals(1, workerRedis.opsForStream().claim(source, group, "worker-next",
                        Duration.ZERO, records.get(0).getId()).size());
                assertEquals(1L, workerRedis.opsForStream().pending(source, group).getTotalPendingMessages());
                assertDenied(workerRedis);
                assertRoleBoundaries(workerRedis, template(producer), operatorRedis, source, group, records.get(0).getId());
                var terminal = new TerminalStreamPublisher(template(publisher));
                assertTrue(terminal.publish(TerminalStreamPublisher.QUARANTINE_STREAM, identity, "synthetic", 3000));
                assertTrue(terminal.publish(TerminalStreamPublisher.DEAD_LETTER_STREAM, identity + "-dlq", "synthetic", 3000));
                assertEquals(1, operatorRedis.opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()).size());
                assertThrows(RuntimeException.class, () -> operatorRedis.opsForStream().add(source, Map.of("payload", "forbidden")));
            }
            server.stop();
            server.start();
            try (var worker = connection("worker", workerPassword); var publisher = connection("publisher", publisherPassword);
                    var operator = connection("operator", operatorPassword); var producer = connection("producer", producerPassword);
                    var anonymous = connection(null, null)) {
                var workerRedis = template(worker);
                var operatorRedis = template(operator);
                assertThrows(RuntimeException.class, () -> anonymous.getConnection().ping());
                assertDenied(workerRedis);
                assertEquals(1L, workerRedis.opsForStream().pending(source, group).getTotalPendingMessages());
                assertEquals(1, operatorRedis.opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()).size());
                assertEquals(1, operatorRedis.opsForStream().range(TerminalStreamPublisher.DEAD_LETTER_STREAM, Range.unbounded()).size());
                var terminal = new TerminalStreamPublisher(template(publisher));
                assertTrue(terminal.publish(TerminalStreamPublisher.QUARANTINE_STREAM, identity, "synthetic", 3000));
                assertTrue(terminal.publish(TerminalStreamPublisher.DEAD_LETTER_STREAM, identity + "-dlq", "synthetic", 3000));
                assertEquals(1, operatorRedis.opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()).size());
                assertEquals(1, operatorRedis.opsForStream().range(TerminalStreamPublisher.DEAD_LETTER_STREAM, Range.unbounded()).size());
                var pending = workerRedis.opsForStream().pending(source, group, org.springframework.data.domain.Range.unbounded(), 1);
                assertEquals(1, pending.size());
                assertRoleBoundaries(workerRedis, template(producer), operatorRedis, source, group, pending.get(0).getId());
                assertEquals(1L, workerRedis.opsForStream().acknowledge(source, group, pending.get(0).getId()));
                assertEquals(0L, workerRedis.opsForStream().pending(source, group).getTotalPendingMessages());
            }
        }
    }


    @Test
    void linuxReproducesRestrictedDefaultUserAofReplayFailure() throws Exception {
        String rootValue = System.getenv("D03_REDIS_REPRO_ROOT");
        Assumptions.assumeTrue(rootValue != null, "Dedicated Redis 7.4 Linux reproduction required");
        Path root = Path.of(rootValue);
        String admin = UUID.randomUUID().toString(), worker = UUID.randomUUID().toString();
        String publisher = UUID.randomUUID().toString(), operator = UUID.randomUUID().toString();
        String producer = UUID.randomUUID().toString(), identity = UUID.randomUUID().toString();
        try (var server = NativeRedis.start(root.resolve("runtime/usr/local/bin/redis-server"), root.resolve("data"),
                root, admin, worker, publisher, operator, producer)) {
            try (var writer = connection("publisher", publisher); var reader = connection("operator", operator)) {
                assertTrue(new TerminalStreamPublisher(template(writer))
                        .publish(TerminalStreamPublisher.QUARANTINE_STREAM, identity, "synthetic", 3000));
                assertEquals(1, template(reader).opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()).size());
            }
            server.stop();
            server.start();
            try (var reader = connection("operator", operator); var administrator = connection("admin", admin)) {
                assertTrue(Files.readString(server.directory.resolve("redis.log")).contains("NOPERM ACLs rules changed"));
                assertEquals(0, template(reader).opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()).size());
                assertEquals(null, template(administrator).opsForValue().get("document-terminal:published:" + identity));
            }
        }
    }

    @Test
    void linuxCandidateReplaysRestrictedTerminalScriptAfterGracefulRestart() throws Exception {
        String rootValue = System.getenv("D03_REDIS_LINUX_ROOT");
        Assumptions.assumeTrue(rootValue != null, "Dedicated Redis Linux candidate required");
        Path root = Path.of(rootValue);
        String admin = UUID.randomUUID().toString(), worker = UUID.randomUUID().toString();
        String publisher = UUID.randomUUID().toString(), operator = UUID.randomUUID().toString();
        String producer = UUID.randomUUID().toString(), identity = UUID.randomUUID().toString();
        String source = DocumentContract.INGEST_STREAM, group = "d03-replay-" + UUID.randomUUID();
        try (var server = NativeRedis.start(root.resolve("runtime/usr/local/bin/redis-server"), root.resolve("data"),
                root, admin, worker, publisher, operator, producer)) {
            try (var administrator = connection("admin", admin); var consumer = connection("worker", worker);
                    var writer = connection("publisher", publisher)) {
                template(administrator).opsForStream().add(source, Map.of("payload", "synthetic"));
                template(administrator).opsForStream().createGroup(source, ReadOffset.latest(), group);
                template(administrator).opsForStream().add(source, Map.of("payload", "pending"));
                assertEquals(1, template(consumer).opsForStream().read(Consumer.from(group, "worker"),
                        StreamReadOptions.empty().count(1), StreamOffset.create(source, ReadOffset.lastConsumed())).size());
                assertTrue(new TerminalStreamPublisher(template(writer))
                        .publish(TerminalStreamPublisher.QUARANTINE_STREAM, identity, "synthetic", 3000));
            }
            server.stop();
            server.start();
            try (var administrator = connection("admin", admin); var consumer = connection("worker", worker);
                    var reader = connection("operator", operator); var writer = connection("publisher", publisher)) {
                assertEquals(1L, template(consumer).opsForStream().pending(source, group).getTotalPendingMessages());
                assertEquals(1, template(reader).opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()).size());
                assertEquals(identity, template(administrator).opsForValue().get("document-terminal:published:" + identity));
                assertTrue(new TerminalStreamPublisher(template(writer))
                        .publish(TerminalStreamPublisher.QUARANTINE_STREAM, identity, "synthetic", 3000));
                assertEquals(1, template(reader).opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()).size());
                assertFalse(Files.readString(server.directory.resolve("redis.log")).contains("== CRITICAL =="));
                var pending = template(consumer).opsForStream().pending(source, group, Range.unbounded(), 1);
                assertEquals(1L, template(consumer).opsForStream().acknowledge(source, group, pending.get(0).getId()));
                assertEquals(0L, template(consumer).opsForStream().pending(source, group).getTotalPendingMessages());
            }
        }
    }

    @Test
    void linuxAofRewriteAndCrashPreservePendingAndTerminalState() throws Exception {
        String rootValue = System.getenv("D03_REDIS_LINUX_ROOT");
        Assumptions.assumeTrue(rootValue != null, "Dedicated Redis Linux candidate required");
        Path root = Path.of(rootValue);
        String admin = UUID.randomUUID().toString(), worker = UUID.randomUUID().toString();
        String publisher = UUID.randomUUID().toString(), operator = UUID.randomUUID().toString();
        String producer = UUID.randomUUID().toString(), identity = UUID.randomUUID().toString();
        String source = DocumentContract.INGEST_STREAM, group = "d03-rewrite-" + UUID.randomUUID();
        try (var server = NativeRedis.start(root.resolve("runtime/usr/local/bin/redis-server"), root.resolve("data"),
                root, admin, worker, publisher, operator, producer)) {
            try (var administrator = connection("admin", admin); var sender = connection("producer", producer);
                    var consumer = connection("worker", worker); var writer = connection("publisher", publisher)) {
                var a = template(administrator);
                a.opsForStream().add(source, Map.of("payload", "synthetic"));
                a.opsForStream().createGroup(source, ReadOffset.latest(), group);
                template(sender).opsForStream().add(source, Map.of("payload", "pending"));
                var delivered = template(consumer).opsForStream().read(Consumer.from(group, "worker"),
                        StreamReadOptions.empty().count(1), StreamOffset.create(source, ReadOffset.lastConsumed()));
                assertEquals(1, delivered.size());
                var claimed = template(consumer).opsForStream().claim(source, group, "worker-next",
                        Duration.ZERO, delivered.get(0).getId());
                assertEquals(1, claimed.size());
                try (var reader = connection("operator", operator)) {
                    assertRoleBoundaries(template(consumer), template(sender), template(reader), source, group,
                            delivered.get(0).getId());
                }
                assertTrue(new TerminalStreamPublisher(template(writer))
                        .publish(TerminalStreamPublisher.DEAD_LETTER_STREAM, identity, "synthetic", 3000));
                assertTrue(new TerminalStreamPublisher(template(writer))
                        .publish(TerminalStreamPublisher.QUARANTINE_STREAM, identity + "-quarantine", "synthetic", 3000));
                long before;
                try (var c = administrator.getConnection()) {
                    before = Long.parseLong(c.serverCommands().info("persistence").getProperty("aof_rewrites"));
                    c.execute("BGREWRITEAOF");
                }
                long deadline = System.nanoTime() + Duration.ofSeconds(30).toNanos();
                boolean rewritten = false;
                while (System.nanoTime() < deadline) {
                    try (var c = administrator.getConnection()) {
                        var info = c.serverCommands().info("persistence");
                        rewritten = Long.parseLong(info.getProperty("aof_rewrites")) > before
                                && "0".equals(info.getProperty("aof_rewrite_in_progress"))
                                && "ok".equals(info.getProperty("aof_last_bgrewrite_status"));
                    }
                    if (rewritten) break;
                    Thread.sleep(100);
                }
                assertTrue(rewritten, "AOF rewrite must complete successfully");
            }
            server.crash();
            server.start();
            try (var consumer = connection("worker", worker); var reader = connection("operator", operator);
                    var writer = connection("publisher", publisher); var administrator = connection("admin", admin);
                    var sender = connection("producer", producer)) {
                assertEquals(1L, template(consumer).opsForStream().pending(source, group).getTotalPendingMessages());
                var pending = template(consumer).opsForStream().pending(source, group, Range.unbounded(), 1);
                assertRoleBoundaries(template(consumer), template(sender), template(reader), source, group, pending.get(0).getId());
                assertEquals(2, template(consumer).opsForStream().range(source, Range.unbounded()).size());
                assertEquals(1, template(reader).opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()).size());
                assertEquals(1, template(reader).opsForStream().range(TerminalStreamPublisher.DEAD_LETTER_STREAM, Range.unbounded()).size());
                assertTrue(new TerminalStreamPublisher(template(writer))
                        .publish(TerminalStreamPublisher.DEAD_LETTER_STREAM, identity, "synthetic", 3000));
                assertEquals(1, template(reader).opsForStream().range(TerminalStreamPublisher.DEAD_LETTER_STREAM, Range.unbounded()).size());
                assertFalse(Files.readString(server.directory.resolve("redis.log")).contains("== CRITICAL =="));
                // Denying SET must fail before XADD, even though the script can run.
                String restrictedPassword = UUID.randomUUID().toString();
                String[] acl = {"SETUSER", "restricted", "on", "#" + NativeRedis.hash(restrictedPassword),
                        "-@all", "+ping", "+hello", "+client|setinfo", "+eval", "+exists", "+xadd", "+waitaof",
                        "~document-terminal:published:*", "~" + TerminalStreamPublisher.DEAD_LETTER_STREAM};
                byte[][] encoded = java.util.Arrays.stream(acl).map(value -> value.getBytes(StandardCharsets.UTF_8))
                        .toArray(byte[][]::new);
                template(administrator).execute((org.springframework.data.redis.core.RedisCallback<Object>)
                        c -> c.execute("ACL", encoded));
                String denied = UUID.randomUUID().toString();
                try (var restricted = connection("restricted", restrictedPassword)) {
                    assertThrows(RuntimeException.class, () -> new TerminalStreamPublisher(template(restricted))
                            .publish(TerminalStreamPublisher.DEAD_LETTER_STREAM, denied, "synthetic", 3000));
                }
                assertEquals(1, template(reader).opsForStream().range(TerminalStreamPublisher.DEAD_LETTER_STREAM, Range.unbounded()).size());
                assertEquals(null, template(administrator).opsForValue().get("document-terminal:published:" + denied));
                // A wrong-type stream must not leave a dedup marker for a publication that failed.
                template(administrator).opsForValue().set(TerminalStreamPublisher.QUARANTINE_STREAM, "synthetic-wrong-type");
                String failed = UUID.randomUUID().toString();
                assertThrows(RuntimeException.class, () -> new TerminalStreamPublisher(template(writer))
                        .publish(TerminalStreamPublisher.QUARANTINE_STREAM, failed, "synthetic", 3000));
                assertEquals(null, template(administrator).opsForValue().get("document-terminal:published:" + failed));
            }
        }
    }

    @Test
    void linuxUnconfirmedTerminalWritesLeaveSourcePending() throws Exception {
        String rootValue = System.getenv("D03_REDIS_LINUX_ROOT");
        Assumptions.assumeTrue(rootValue != null, "Dedicated Redis Linux candidate required");
        Path root = Path.of(rootValue);
        String admin = UUID.randomUUID().toString(), worker = UUID.randomUUID().toString();
        String publisher = UUID.randomUUID().toString(), operator = UUID.randomUUID().toString();
        String producer = UUID.randomUUID().toString(), identity = UUID.randomUUID().toString();
        String source = DocumentContract.INGEST_STREAM, group = "d03-uncertain-" + UUID.randomUUID();
        try (var server = NativeRedis.start(root.resolve("runtime/usr/local/bin/redis-server"), root.resolve("data"),
                root, admin, worker, publisher, operator, producer)) {
            try (var administrator = connection("admin", admin); var consumer = connection("worker", worker);
                    var writer = connection("publisher", publisher); var reader = connection("operator", operator)) {
                var a = template(administrator);
                a.opsForStream().add(source, Map.of("payload", "synthetic"));
                a.opsForStream().createGroup(source, ReadOffset.latest(), group);
                a.opsForStream().add(source, Map.of("payload", "pending"));
                assertEquals(1, template(consumer).opsForStream().read(Consumer.from(group, "worker"),
                        StreamReadOptions.empty().count(1), StreamOffset.create(source, ReadOffset.lastConsumed())).size());
                a.execute((org.springframework.data.redis.core.RedisCallback<Object>) c -> c.execute("CONFIG",
                        "SET".getBytes(StandardCharsets.UTF_8), "appendfsync".getBytes(StandardCharsets.UTF_8),
                        "no".getBytes(StandardCharsets.UTF_8)));
                assertFalse(new TerminalStreamPublisher(template(writer))
                        .publish(TerminalStreamPublisher.DEAD_LETTER_STREAM, identity, "synthetic", 200));
                assertEquals(1L, template(consumer).opsForStream().pending(source, group).getTotalPendingMessages());
                a.execute((org.springframework.data.redis.core.RedisCallback<Object>) c -> c.execute("CONFIG",
                        "SET".getBytes(StandardCharsets.UTF_8), "appendfsync".getBytes(StandardCharsets.UTF_8),
                        "always".getBytes(StandardCharsets.UTF_8)));
                try (var proxy = new RedisPublicationResponseLossTest.ResponseDroppingProxy(PORT, "WAITAOF");
                        var proxied = connection(proxy.port(), "publisher", publisher)) {
                    proxy.arm();
                    assertThrows(RuntimeException.class, () -> new TerminalStreamPublisher(template(proxied))
                            .publish(TerminalStreamPublisher.QUARANTINE_STREAM, identity + "-lost", "synthetic", 3000));
                    assertTrue(proxy.droppedSignal().await(10, TimeUnit.SECONDS));
                }
                assertEquals(1, template(reader).opsForStream().range(TerminalStreamPublisher.DEAD_LETTER_STREAM, Range.unbounded()).size());
                assertEquals(1, template(reader).opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()).size());
                assertEquals(1L, template(consumer).opsForStream().pending(source, group).getTotalPendingMessages());
            }
            server.stop();
            server.start();
            try (var consumer = connection("worker", worker); var reader = connection("operator", operator)) {
                assertEquals(1L, template(consumer).opsForStream().pending(source, group).getTotalPendingMessages());
                assertEquals(1, template(reader).opsForStream().range(TerminalStreamPublisher.DEAD_LETTER_STREAM, Range.unbounded()).size());
                assertEquals(1, template(reader).opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()).size());
            }
        }
    }

    @Test
    void linuxTerminalRecoveryAndAckRespectDurableQuarantine() throws Exception {
        String rootValue = System.getenv("D03_REDIS_LINUX_ROOT");
        String mongoUri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        Assumptions.assumeTrue(rootValue != null && mongoUri != null, "Linux Redis and MongoDB sandbox required");
        var uri = java.net.URI.create(mongoUri);
        assertEquals("127.0.0.1", uri.getHost());
        assertEquals("/d03_pages_fixture", uri.getPath());
        String suffix = UUID.randomUUID().toString();
        String database = "d03_linux_terminal_" + suffix.replace("-", "");
        var factory = new org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory(
                mongoUri.replace("/d03_pages_fixture", "/" + database));
        String admin = UUID.randomUUID().toString(), worker = UUID.randomUUID().toString();
        String publisher = UUID.randomUUID().toString(), operator = UUID.randomUUID().toString();
        String producer = UUID.randomUUID().toString(), group = "d03-terminal-" + suffix;
        String document = "document-" + suffix, tenant = "declared-" + suffix;
        String job = com.linh.document.utils.IngestionJobIds.forIdentity(document, 1);
        Path root = Path.of(rootValue);
        try (var server = NativeRedis.start(root.resolve("runtime/usr/local/bin/redis-server"), root.resolve("data"),
                root, admin, worker, publisher, operator, producer);
                var consumer = connection("worker", worker); var writer = connection("publisher", publisher);
                var sender = connection("producer", producer); var reader = connection("operator", operator)) {
            var mongo = new org.springframework.data.mongodb.core.MongoTemplate(factory);
            var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
            var audits = new com.linh.document.repository.ExtractionMessageAuditRepository(mongo);
            var workerRedis = template(consumer);
            String source = DocumentContract.INGEST_STREAM;
            // The group starts at the end; select only this fixture's message if other tests publish concurrently.
            try (var administrator = connection("admin", admin)) {
                template(administrator).opsForStream().add(source, Map.of("payload", "bootstrap"));
                template(administrator).opsForStream().createGroup(source, ReadOffset.latest(), group);
            }
            String payload = mapper.writeValueAsString(Map.of("event", DocumentContract.INGEST_EVENT,
                    "eventVersion", DocumentContract.EVENT_VERSION, "tenantId", tenant, "documentId", document,
                    "documentVersion", 1, "jobId", job));
            String messageId = template(sender).opsForStream().add(MapRecord.create(source, Map.of("payload", payload))).getValue();
            org.springframework.data.redis.connection.stream.MapRecord<String, String, String> message = null;
            long deadline = System.nanoTime() + Duration.ofSeconds(10).toNanos();
            while (message == null && System.nanoTime() < deadline) {
                var records = workerRedis.<String, String>opsForStream().read(Consumer.from(group, "worker"),
                        StreamReadOptions.empty().count(100).block(Duration.ofSeconds(1)),
                        StreamOffset.create(source, ReadOffset.lastConsumed()));
                if (records != null) for (var record : records) {
                    if (messageId.equals(record.getId().getValue())) message = record;
                }
            }
            assertNotNull(message);
            mongo.getCollection("documents").insertOne(new org.bson.Document("_id", document)
                    .append("tenantId", "actual-" + suffix).append("documentVersion", 1).append("status", "PROCESSING"));
            var transactions = new org.springframework.transaction.support.TransactionTemplate(
                    new org.springframework.data.mongodb.MongoTransactionManager(factory));
            var extractionWorker = new RedisExtractionWorker(
                    new com.linh.document.repository.ExtractionAttemptsRepository(mongo),
                    new com.linh.document.services.extraction.impl.ExtractionReservationService(mongo, transactions),
                    mapper, audits);
            assertTrue(extractionWorker.reserveMessage(source, group, messageId, payload, "worker", "reservation-" + suffix).isEmpty());
            assertThrows(RuntimeException.class, () -> workerRedis.opsForStream().add(
                    TerminalStreamPublisher.QUARANTINE_STREAM, Map.of("payload", "forbidden")));
            assertThrows(RuntimeException.class, () -> workerRedis.opsForStream().add(
                    TerminalStreamPublisher.DEAD_LETTER_STREAM, Map.of("payload", "forbidden")));
            var acknowledger = new SafeExtractionAcknowledger(workerRedis, audits, mapper);
            assertFalse(acknowledger.acknowledgeTerminal(message, group));
            try (var proxy = new RedisPublicationResponseLossTest.ResponseDroppingProxy(PORT, "WAITAOF");
                    var proxied = connection(proxy.port(), "publisher", publisher)) {
                proxy.arm();
                assertEquals(0, new QuarantinePublicationDispatcher(mongo, template(proxied), mapper, 10, 1000, 3000)
                        .dispatchPending(10));
                assertTrue(proxy.droppedSignal().await(10, TimeUnit.SECONDS));
            }
            assertFalse(acknowledger.acknowledgeTerminal(message, group));
            assertEquals(1, workerRedis.opsForStream().pending(source, group,
                    Range.closed(messageId, messageId), 1).size());
            assertEquals(1, template(reader).opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()).size());
            Thread.sleep(1100);
            assertEquals(1, new QuarantinePublicationDispatcher(mongo, template(writer), mapper, 10, 1000, 3000)
                    .dispatchPending(10));
            assertEquals(1, template(reader).opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()).size());
            try (var proxy = new RedisPublicationResponseLossTest.ResponseDroppingProxy(PORT, "XACK");
                    var proxied = connection(proxy.port(), "worker", worker)) {
                proxy.arm();
                var uncertainAck = new SafeExtractionAcknowledger(template(proxied), audits, mapper);
                var sourceMessage = message;
                assertThrows(RuntimeException.class, () -> uncertainAck.acknowledgeTerminal(sourceMessage, group));
                assertTrue(proxy.droppedSignal().await(10, TimeUnit.SECONDS));
            }
            assertEquals(0, workerRedis.opsForStream().pending(source, group, Range.closed(messageId, messageId), 1).size());
            assertFalse(acknowledger.acknowledgeTerminal(message, group));
            assertEquals(0, mongo.getCollection("extraction_message_attempts").countDocuments());
            var audit = mongo.getCollection("extraction_message_audit").find().first();
            assertEquals("CONFIRMED", audit.get("quarantinePublication", org.bson.Document.class).getString("state"));
        } finally {
            try {
                factory.getMongoDatabase().drop();
            } finally {
                factory.destroy();
            }
        }
    }

    @Test
    void linuxDeadLetterRecoveryDeduplicatesLostWaitaofResponse() throws Exception {
        String rootValue = System.getenv("D03_REDIS_LINUX_ROOT");
        String mongoUri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        Assumptions.assumeTrue(rootValue != null && mongoUri != null, "Linux Redis and MongoDB sandbox required");
        var uri = java.net.URI.create(mongoUri);
        assertEquals("127.0.0.1", uri.getHost());
        assertEquals("/d03_pages_fixture", uri.getPath());
        String suffix = UUID.randomUUID().toString();
        String database = "d03_linux_dlq_" + suffix.replace("-", "");
        var factory = new org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory(
                mongoUri.replace("/d03_pages_fixture", "/" + database));
        String admin = UUID.randomUUID().toString(), worker = UUID.randomUUID().toString();
        String publisher = UUID.randomUUID().toString(), operator = UUID.randomUUID().toString();
        String producer = UUID.randomUUID().toString(), group = "d03-dlq-" + suffix;
        String document = "document-" + suffix, tenant = "tenant-" + suffix;
        String job = "job-" + suffix;
        String identity = "dlq-" + suffix;
        String source = DocumentContract.INGEST_STREAM;
        Path root = Path.of(rootValue);
        try (var server = NativeRedis.start(root.resolve("runtime/usr/local/bin/redis-server"), root.resolve("data"),
                root, admin, worker, publisher, operator, producer);
                var consumer = connection("worker", worker); var writer = connection("publisher", publisher);
                var sender = connection("producer", producer);
                var reader = connection("operator", operator)) {
            var workerRedis = template(consumer);
            var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
            try (var administrator = connection("admin", admin)) {
                var adminRedis = template(administrator);
                adminRedis.opsForStream().add(source, Map.of("payload", "bootstrap"));
                adminRedis.opsForStream().createGroup(source, ReadOffset.latest(), group);
            }
            String sourceId = template(sender).opsForStream().add(MapRecord.create(source, Map.of("payload", "synthetic"))).getValue();
            var pending = workerRedis.<String, String>opsForStream().read(Consumer.from(group, "worker"),
                    StreamReadOptions.empty().count(1), StreamOffset.create(source, ReadOffset.lastConsumed()));
            assertEquals(1, pending.size());

            var mongo = new org.springframework.data.mongodb.core.MongoTemplate(factory);
            var sourceReference = new org.bson.Document("namespace", "document-service").append("stream", source)
                    .append("group", group).append("messageId", sourceId);
            var obligation = new org.bson.Document("identity", identity).append("state", "PENDING")
                    .append("reason", "PDF_INVALID").append("source", sourceReference).append("tenantId", tenant)
                    .append("documentId", document).append("documentVersion", 1).append("jobId", job)
                    .append("reservationId", "reservation-" + suffix);
            mongo.getCollection(com.linh.document.repository.DocumentsRepository.INGESTION_INTENTS)
                    .insertOne(new org.bson.Document("_id", job).append("deadLetterPublication", obligation));
            try (var proxy = new RedisPublicationResponseLossTest.ResponseDroppingProxy(PORT, "WAITAOF");
                    var proxied = connection(proxy.port(), "publisher", publisher)) {
                proxy.arm();
                assertEquals(0, new DeadLetterPublicationDispatcher(mongo, template(proxied), mapper, 10, 1000, 3000)
                        .dispatchPending(10));
                assertTrue(proxy.droppedSignal().await(10, TimeUnit.SECONDS));
            }
            assertEquals(1, workerRedis.opsForStream().pending(source, group,
                    Range.closed(sourceId, sourceId), 1).size());
            assertEquals(1, template(reader).opsForStream().range(TerminalStreamPublisher.DEAD_LETTER_STREAM,
                    Range.unbounded()).stream().filter(record -> identity.equals(record.getValue().get("identity"))).count());
            Thread.sleep(1100L);
            assertEquals(1, new DeadLetterPublicationDispatcher(mongo, template(writer), mapper, 10, 1000, 3000)
                    .dispatchPending(10));
            assertEquals(1, template(reader).opsForStream().range(TerminalStreamPublisher.DEAD_LETTER_STREAM,
                    Range.unbounded()).stream().filter(record -> identity.equals(record.getValue().get("identity"))).count());
            var confirmed = mongo.getCollection(com.linh.document.repository.DocumentsRepository.INGESTION_INTENTS)
                    .find(new org.bson.Document("_id", job)).first();
            assertEquals("CONFIRMED", confirmed.get("deadLetterPublication", org.bson.Document.class).getString("state"));
            assertEquals(1, workerRedis.opsForStream().pending(source, group,
                    Range.closed(sourceId, sourceId), 1).size());
        } finally {
            try {
                factory.getMongoDatabase().drop();
            } finally {
                factory.destroy();
            }
        }
    }

    private void assertRoleBoundaries(StringRedisTemplate worker, StringRedisTemplate producer,
            StringRedisTemplate operator, String source, String group,
            org.springframework.data.redis.connection.stream.RecordId id) {
        assertThrows(RuntimeException.class, () -> producer.opsForStream().range(
                TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()));
        assertThrows(RuntimeException.class, () -> producer.opsForStream().add(
                TerminalStreamPublisher.QUARANTINE_STREAM, Map.of("payload", "forbidden")));
        assertThrows(RuntimeException.class, () -> worker.opsForStream().add(source, Map.of("payload", "forbidden")));
        assertThrows(RuntimeException.class, () -> worker.execute((org.springframework.data.redis.core.RedisCallback<Object>)
                c -> c.execute("CONFIG", "GET".getBytes(StandardCharsets.UTF_8), "*".getBytes(StandardCharsets.UTF_8))));
        assertThrows(RuntimeException.class, () -> operator.opsForStream().acknowledge(source, group, id));
    }

    private void assertDenied(StringRedisTemplate worker) {
        assertThrows(RuntimeException.class, () -> worker.opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()));
        assertThrows(RuntimeException.class, () -> worker.opsForStream().range(TerminalStreamPublisher.DEAD_LETTER_STREAM, Range.unbounded()));
        assertThrows(RuntimeException.class, () -> worker.opsForValue().set("unapproved-key", "forbidden"));
    }

    private static OwnedConnectionFactory connection(String user, String password) {
        return connection(PORT, user, password);
    }

    private static OwnedConnectionFactory connection(int port, String user, String password) {
        var config = new RedisStandaloneConfiguration("127.0.0.1", port);
        if (user != null) {
            config.setUsername(user);
            config.setPassword(RedisPassword.of(password));
        }
        var client = LettuceClientConfiguration.builder().clientOptions(ClientOptions.builder().autoReconnect(false).build()).build();
        var factory = new OwnedConnectionFactory(config, client);
        factory.setShareNativeConnection(false);
        factory.afterPropertiesSet();
        return factory;
    }

    /** Releases the test connection resources when the role check ends. */
    private static final class OwnedConnectionFactory extends LettuceConnectionFactory implements AutoCloseable {
        private OwnedConnectionFactory(RedisStandaloneConfiguration config, LettuceClientConfiguration client) {
            super(config, client);
        }

        @Override public void close() { destroy(); }
    }

    private static StringRedisTemplate template(LettuceConnectionFactory factory) {
        var template = new StringRedisTemplate(factory);
        template.afterPropertiesSet();
        return template;
    }

    /** Owns a loopback Redis process and its isolated AOF directory. */
    private static final class NativeRedis implements AutoCloseable {
        private final Path binary;
        private final Path directory;
        private final Path acl;
        private Process process;
        private final Path linuxRoot;
        private final String adminPassword;

        private NativeRedis(Path binary, Path directory, Path acl, Path linuxRoot, String adminPassword) {
            this.binary = binary;
            this.directory = directory;
            this.acl = acl;
            this.linuxRoot = linuxRoot;
            this.adminPassword = adminPassword;
        }

        static NativeRedis start(Path binaryPath, Path dataPath, Path linuxRoot, String admin, String worker, String publisher,
                String operator, String producer) throws Exception {
            Path binary = binaryPath.toAbsolutePath().normalize();
            Path data = dataPath.toAbsolutePath().normalize();
            Path resource = linuxRoot == null ? binary.getParent() : linuxRoot.toAbsolutePath().normalize();
            if (!Files.isRegularFile(binary) || !binary.startsWith(resource) || !data.startsWith(resource) || data.equals(resource)) {
                throw new IllegalStateException("Native Redis requires a separate data directory beside its binary");
            }
            try (var socket = new Socket()) {
                socket.connect(new InetSocketAddress("127.0.0.1", PORT), 300);
                throw new IllegalStateException("Native Redis port already in use");
            } catch (java.net.ConnectException unused) {
                // Assigned loopback port is free.
            }
            Files.createDirectories(data);
            Path run = Files.createDirectory(data.resolve(UUID.randomUUID().toString()));
            Path acl = run.resolve("users.acl");
            String source = DocumentContract.INGEST_STREAM;
            String aclText = "user default off\nuser admin on #" + hash(admin) + " ~* &* +@all\n"
                    + "user worker on #" + hash(worker) + " -@all +ping +hello +client|setinfo +xreadgroup +xack +xpending +xclaim +xautoclaim +xrange %RW~" + source + "\n"
                    + "user producer on #" + hash(producer) + " -@all +ping +hello +client|setinfo +xadd ~" + source + "\n"
                    + "user publisher on #" + hash(publisher) + " -@all +ping +hello +client|setinfo +eval +exists +set +xadd +waitaof ~document-terminal:published:* ~" + TerminalStreamPublisher.QUARANTINE_STREAM + " ~" + TerminalStreamPublisher.DEAD_LETTER_STREAM + "\n"
                    + "user operator on #" + hash(operator) + " -@all +ping +hello +client|setinfo +xrange ~" + TerminalStreamPublisher.QUARANTINE_STREAM + " ~" + TerminalStreamPublisher.DEAD_LETTER_STREAM + "\n";
            Files.writeString(acl, aclText, StandardCharsets.UTF_8);
            var server = new NativeRedis(binary, run, acl, linuxRoot, admin);
            server.start();
            return server;
        }

        private static String hash(String value) throws Exception {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        }

        void start() throws Exception {
            ProcessBuilder builder;
            if (linuxRoot == null) {
                builder = new ProcessBuilder(binary.toString(), "--bind", "127.0.0.1", "--port", Integer.toString(PORT),
                        "--dir", directory.toString(), "--aclfile", acl.toString(), "--appendonly", "yes", "--appendfsync", "always");
            } else {
                String runtime = wslPath(linuxRoot.resolve("runtime"));
                builder = new ProcessBuilder("wsl.exe", "-d", "Ubuntu", "--exec", runtime + "/lib/ld-musl-x86_64.so.1",
                        "--library-path", runtime + "/lib:" + runtime + "/usr/lib", wslPath(binary),
                        "--bind", "127.0.0.1", "--port", Integer.toString(PORT), "--dir", wslPath(directory),
                        "--aclfile", wslPath(acl), "--appendonly", "yes", "--appendfsync", "always",
                        "--logfile", wslPath(directory.resolve("redis.log")));
            }
            launch(builder);
        }

        void startTraced(Path tracer, Path arm, Path evidence) throws Exception {
            if (linuxRoot == null) throw new IllegalStateException("Linux fixture required");
            String runtime = wslPath(linuxRoot.resolve("runtime"));
            var builder = new ProcessBuilder("wsl.exe", "-d", "Ubuntu", "--exec", "python3", wslPath(tracer),
                    wslPath(arm), wslPath(evidence), runtime + "/lib/ld-musl-x86_64.so.1",
                    "--library-path", runtime + "/lib:" + runtime + "/usr/lib", wslPath(binary),
                    "--bind", "127.0.0.1", "--port", Integer.toString(PORT), "--dir", wslPath(directory),
                    "--aclfile", wslPath(acl), "--appendonly", "yes", "--appendfsync", "always",
                    "--logfile", wslPath(directory.resolve("redis.log")));
            launch(builder);
        }

        private void launch(ProcessBuilder builder) throws Exception {
            process = builder.redirectOutput(ProcessBuilder.Redirect.DISCARD).redirectError(ProcessBuilder.Redirect.DISCARD).start();
            long deadline = System.nanoTime() + Duration.ofSeconds(45).toNanos();
            while (process.isAlive() && System.nanoTime() < deadline) {
                if (listening()) {
                    try (var admin = connection("admin", adminPassword); var connection = admin.getConnection()) {
                        if ("PONG".equals(connection.ping())) return;
                    } catch (RuntimeException notReady) {
                        // WSL port forwarding can become visible before Redis accepts authentication.
                    }
                }
                Thread.sleep(100);
            }
            stop();
            throw new IllegalStateException("Native Redis did not become ready");
        }

        private static String wslPath(Path path) {
            String absolute = path.toAbsolutePath().normalize().toString().replace('\\', '/');
            if (!absolute.matches("^[A-Za-z]:/.*")) throw new IllegalArgumentException("WSL requires a local drive path");
            return "/mnt/" + Character.toLowerCase(absolute.charAt(0)) + absolute.substring(2);
        }

        void crash() throws Exception {
            if (linuxRoot == null) throw new IllegalStateException("Linux fixture required");
            long pid;
            try (var admin = connection("admin", adminPassword); var c = admin.getConnection()) {
                pid = Long.parseLong(c.serverCommands().info("server").getProperty("process_id"));
            }
            if (pid <= 1) throw new IllegalStateException("Invalid test Redis process");
            Process kill = new ProcessBuilder("wsl.exe", "-d", "Ubuntu", "--exec", "/bin/kill", "-KILL", Long.toString(pid))
                    .redirectOutput(ProcessBuilder.Redirect.DISCARD).redirectError(ProcessBuilder.Redirect.DISCARD).start();
            if (!kill.waitFor(20, TimeUnit.SECONDS) || kill.exitValue() != 0 || !process.waitFor(20, TimeUnit.SECONDS)) {
                throw new IllegalStateException("Test Redis process did not terminate");
            }
            long deadline = System.nanoTime() + Duration.ofSeconds(10).toNanos();
            while (listening() && System.nanoTime() < deadline) Thread.sleep(100);
            if (listening()) throw new IllegalStateException("Test Redis listener survived crash");
        }

        private boolean listening() {
            try (var socket = new Socket()) {
                socket.connect(new InetSocketAddress("127.0.0.1", PORT), 300);
                return true;
            } catch (java.io.IOException unavailable) {
                return false;
            }
        }

        void stop() throws Exception {
            if (process == null || !process.isAlive()) return;
            if (linuxRoot != null) {
                try (var admin = connection("admin", adminPassword); var connection = admin.getConnection()) {
                    connection.execute("SHUTDOWN", "NOSAVE".getBytes(StandardCharsets.UTF_8));
                } catch (RuntimeException expectedDisconnect) {
                    // Redis closes the connection during shutdown.
                }
            } else {
                process.destroy();
            }
            if (!process.waitFor(15, TimeUnit.SECONDS)) {
                process.destroyForcibly();
                if (!process.waitFor(10, TimeUnit.SECONDS)) throw new IllegalStateException("Native Redis did not stop");
            }
            long deadline = System.nanoTime() + Duration.ofSeconds(5).toNanos();
            while (listening() && System.nanoTime() < deadline) Thread.sleep(100);
            if (listening()) throw new IllegalStateException("Native Redis listener survived process shutdown");
        }

        @Override public void close() throws Exception { stop(); }
    }
}
