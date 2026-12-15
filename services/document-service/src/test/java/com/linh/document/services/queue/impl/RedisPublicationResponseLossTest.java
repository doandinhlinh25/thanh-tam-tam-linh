package com.linh.document.services.queue.impl;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.constants.DocumentContract;
import com.linh.document.services.extraction.impl.PreparedAttemptService;
import com.linh.document.utils.IngestionJobIds;
import io.lettuce.core.ClientOptions;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.connection.stream.Consumer;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.connection.stream.ReadOffset;
import org.springframework.data.redis.connection.stream.StreamOffset;
import org.springframework.data.redis.connection.stream.StreamReadOptions;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.transaction.support.TransactionTemplate;

/** Real network response-loss tests on the approved loopback MongoDB and Redis fixtures. */
class RedisPublicationResponseLossTest {
    @Test void lostXaddResponseLeavesIntentUnresolvedWithoutReplay() throws Exception { exercise("XADD"); }
    @Test void lostWaitaofResponseLeavesIntentUnresolvedWithoutReplay() throws Exception { exercise("WAITAOF"); }

    private void exercise(String command) throws Exception {
        String mongoUri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        String redisPort = System.getenv("P03_REDIS_PORT");
        Assumptions.assumeTrue(mongoUri != null && redisPort != null, "Dedicated MongoDB/Redis fixtures required");
        assertEquals("127.0.0.1", URI.create(mongoUri).getHost());
        assertEquals("/d03_pages_fixture", URI.create(mongoUri).getPath());
        String document = UUID.randomUUID().toString();
        String tenant = "redis-network-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String attempt = "attempt-" + document;
        String group = "redis-network-" + document;
        String isolated = mongoUri.replace("/d03_pages_fixture", "/d03_redis_network_" + document.replace("-", ""));
        var factory = new SimpleMongoClientDatabaseFactory(isolated);
        var mongo = new MongoTemplate(factory);
        var transactions = new TransactionTemplate(new MongoTransactionManager(factory));
        var adminFactory = connection(Integer.parseInt(redisPort));
        var admin = new StringRedisTemplate(adminFactory);
        admin.afterPropertiesSet();
        try (var proxy = new ResponseDroppingProxy(Integer.parseInt(redisPort), command)) {
            var proxyFactory = connection(proxy.port());
            try {
                var proxyRedis = new StringRedisTemplate(proxyFactory);
                proxyRedis.afterPropertiesSet();
                fixture(mongo, transactions, tenant, document, job, attempt);
                String stream = DocumentContract.INGEST_STREAM;
                admin.opsForStream().add(MapRecord.create(stream, Map.of("payload", "bootstrap")));
                admin.opsForStream().createGroup(stream, ReadOffset.latest(), group);
                var publisher = new PreparedRetryPublisher(mongo, transactions, new RedisIngestionQueueImpl(proxyRedis, new ObjectMapper()));
                proxy.arm();
                assertThrows(RuntimeException.class, () -> publisher.publish(tenant, document, 1, job, attempt,
                        "claim-" + document, 60000, 3000));
                assertTrue(proxy.dropped.await(10, TimeUnit.SECONDS), "selected Redis response was not dropped");
                Document intent = mongo.getCollection("extraction_publication_intents").find(new Document("_id", job)).first();
                assertEquals("RECONCILIATION_REQUIRED", intent.getString("retryPublicationState"));
                assertEquals("RETRY_PENDING", mongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
                assertEquals(0, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
                var matching = readAttemptMessages(admin, stream, group, attempt);
                assertEquals(1, matching.size());
                String messageId = matching.get(0);
                assertEquals(1, admin.opsForStream().pending(stream, group,
                        org.springframework.data.domain.Range.closed(messageId, messageId), 1).size());
                assertFalse(publisher.publish(tenant, document, 1, job, attempt, "new-" + document, 60000, 3000));
                assertTrue(readAttemptMessages(admin, stream, group, attempt).isEmpty());
            } finally { proxyFactory.destroy(); }
        } finally {
            try {
                admin.opsForStream().destroyGroup(DocumentContract.INGEST_STREAM, group);
            } finally {
                try { adminFactory.destroy(); }
                finally { factory.destroy(); }
            }
        }
    }

    private LettuceConnectionFactory connection(int port) {
        var configuration = new RedisStandaloneConfiguration("127.0.0.1", port);
        var client = LettuceClientConfiguration.builder().commandTimeout(Duration.ofSeconds(5))
                .clientOptions(ClientOptions.builder().autoReconnect(false).build()).build();
        var result = new LettuceConnectionFactory(configuration, client);
        result.setShareNativeConnection(false);
        result.afterPropertiesSet();
        return result;
    }

    private java.util.List<String> readAttemptMessages(StringRedisTemplate redis, String stream, String group, String attempt) {
        var matching = new java.util.ArrayList<String>();
        for (int batch = 0; batch < 1000; batch++) {
            var records = redis.<String, String>opsForStream().read(Consumer.from(group, "reader"),
                    StreamReadOptions.empty().count(100), StreamOffset.create(stream, ReadOffset.lastConsumed()));
            if (records == null || records.isEmpty()) return matching;
            for (var record : records) {
                String payload = record.getValue().get("payload");
                if (payload != null && payload.contains(attempt)) matching.add(record.getId().getValue());
            }
        }
        throw new IllegalStateException("Sandbox stream did not drain within the test bound");
    }

    private void fixture(MongoTemplate mongo, TransactionTemplate transactions, String tenant, String document, String job, String attempt) {
        mongo.getCollection("documents").insertOne(new Document("_id", document).append("tenantId", tenant)
                .append("documentVersion", 1).append("status", "FAILED"));
        mongo.getCollection("ingestion_jobs").insertOne(new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", 1).append("status", "FAILED"));
        mongo.getCollection("extraction_message_attempts").insertOne(new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", 1).append("registration", "D03_REGISTERED")
                .append("state", "REGISTERED").append("attemptCount", 0).append("fencingToken", 0L));
        mongo.getCollection("extraction_publication_intents").insertOne(new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", 1).append("state", "CONFIRMED"));
        assertTrue(new PreparedAttemptService(mongo, transactions).prepare(tenant, document, 1, job, attempt, "actor", "key"));
        mongo.getCollection("documents").updateOne(new Document("_id", document), new Document("$set",
                new Document("status", "RETRY_PENDING").append("currentAttemptId", attempt)));
        mongo.getCollection("ingestion_jobs").updateOne(new Document("_id", job), new Document("$set",
                new Document("status", "RETRY_PENDING").append("currentAttemptId", attempt)));
    }

    static final class ResponseDroppingProxy implements AutoCloseable {
        private final ServerSocket server;
        private final int targetPort;
        private final String command;
        private final java.util.concurrent.ExecutorService executor = Executors.newCachedThreadPool();
        private final List<Socket> sockets = new CopyOnWriteArrayList<>();
        private final AtomicBoolean armed = new AtomicBoolean();
        private final CountDownLatch dropped = new CountDownLatch(1);

        ResponseDroppingProxy(int targetPort, String command) throws Exception {
            this.targetPort = targetPort; this.command = command;
            server = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
            executor.submit(this::accept);
        }
        int port() { return server.getLocalPort(); }
        void arm() { armed.set(true); }
        CountDownLatch droppedSignal() { return dropped; }

        private void accept() {
            while (!server.isClosed()) {
                try {
                    Socket client = server.accept();
                    Socket upstream = new Socket(InetAddress.getByName("127.0.0.1"), targetPort);
                    sockets.add(client); sockets.add(upstream);
                    executor.submit(() -> forward(client, upstream));
                } catch (Exception error) {
                    if (!server.isClosed()) throw new IllegalStateException("Loopback proxy unavailable", error);
                }
            }
        }

        private void forward(Socket client, Socket upstream) {
            try (client; upstream) {
                InputStream requests = client.getInputStream();
                InputStream replies = upstream.getInputStream();
                while (!client.isClosed()) {
                    byte[] request = frame(requests);
                    upstream.getOutputStream().write(request); upstream.getOutputStream().flush();
                    byte[] response = frame(replies);
                    String text = new String(request, StandardCharsets.ISO_8859_1);
                    if (armed.get() && text.contains("\r\n" + command + "\r\n") && armed.compareAndSet(true, false)) {
                        dropped.countDown(); return;
                    }
                    client.getOutputStream().write(response); client.getOutputStream().flush();
                }
            } catch (Exception ignored) { /* Test-owned sockets may close normally or when dropping a response. */ }
        }

        private byte[] frame(InputStream input) throws Exception {
            var output = new ByteArrayOutputStream();
            copyFrame(input, output);
            return output.toByteArray();
        }

        private void copyFrame(InputStream input, ByteArrayOutputStream output) throws Exception {
            int type = input.read();
            if (type < 0) throw new EOFException();
            output.write(type);
            String line = line(input, output);
            if (type == '$' || type == '!' || type == '=') {
                int size = Integer.parseInt(line);
                if (size >= 0) {
                    byte[] payload = input.readNBytes(Math.addExact(size, 2));
                    if (payload.length != size + 2) throw new EOFException();
                    output.write(payload);
                }
            } else if (type == '*' || type == '~' || type == '>' || type == '%' || type == '|') {
                int count = Integer.parseInt(line);
                if (type == '%' || type == '|') count = Math.multiplyExact(count, 2);
                for (int index = 0; index < count; index++) copyFrame(input, output);
            }
        }

        private String line(InputStream input, ByteArrayOutputStream output) throws Exception {
            var value = new ByteArrayOutputStream();
            int previous = -1;
            while (true) {
                int current = input.read();
                if (current < 0) throw new EOFException();
                output.write(current);
                if (previous == '\r' && current == '\n') {
                    byte[] bytes = value.toByteArray();
                    return new String(bytes, 0, bytes.length - 1, StandardCharsets.US_ASCII);
                }
                value.write(current); previous = current;
            }
        }

        /** Close only test-owned loopback sockets and wait for proxy threads. */
        @Override public void close() throws Exception {
            server.close();
            for (int index = 0; index < sockets.size(); index++) sockets.get(index).close();
            executor.shutdownNow();
            assertTrue(executor.awaitTermination(10, TimeUnit.SECONDS), "proxy threads did not terminate");
        }
    }
}
