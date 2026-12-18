package com.linh.document.services.queue.impl;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.net.URI;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.services.extraction.impl.MongoCommitResponseLossTest.ResponseDroppingProxy;
import org.bson.Document;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Range;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;

/** Verifies a real lost Redis response after terminal publication reaches the sandbox. */
class TerminalPublicationResponseLossTest {
    @Test
    void lostWaitaofResponseOccursAfterQuarantineRecordIsWritten() throws Exception {
        verifyLostWaitaof(TerminalStreamPublisher.QUARANTINE_STREAM);
    }

    @Test
    void lostWaitaofResponseOccursAfterDeadLetterRecordIsWritten() throws Exception {
        verifyLostWaitaof(TerminalStreamPublisher.DEAD_LETTER_STREAM);
    }

    private void verifyLostWaitaof(String stream) throws Exception {
        String portValue = System.getenv("P03_REDIS_PORT");
        Assumptions.assumeTrue(portValue != null && !portValue.isBlank(), "D03 isolated Redis AOF sandbox required");
        int redisPort = Integer.parseInt(portValue);
        String identity = UUID.randomUUID().toString();
        String reason = TerminalStreamPublisher.QUARANTINE_STREAM.equals(stream) ? "TENANT_MISMATCH" : "PDF_INVALID";
        String payload = "{\"identity\":\"" + identity + "\",\"reason\":\"" + reason + "\"}";

        try (var proxy = new RedisPublicationResponseLossTest.ResponseDroppingProxy(redisPort, "WAITAOF")) {
            LettuceConnectionFactory proxiedFactory = connection(proxy.port());
            LettuceConnectionFactory adminFactory = connection(redisPort);
            try {
                StringRedisTemplate proxiedRedis = template(proxiedFactory);
                StringRedisTemplate adminRedis = template(adminFactory);
                proxy.arm();
                TerminalStreamPublisher publisher = new TerminalStreamPublisher(proxiedRedis);

                assertThrows(RuntimeException.class, () -> publisher.publish(
                        stream, identity, payload, 3000));
                assertTrue(proxy.droppedSignal().await(Duration.ofSeconds(10).toMillis(), TimeUnit.MILLISECONDS));
                long matchingRecords = adminRedis.opsForStream().range(stream,
                        Range.unbounded()).stream()
                        .filter(record -> identity.equals(record.getValue().get("identity"))).count();
                assertEquals(1L, matchingRecords);
            } finally {
                proxiedFactory.destroy();
                adminFactory.destroy();
            }
        }
    }

    @Test
    void lostMongoConfirmationResponseDoesNotRepublishDeadLetter() throws Exception {
        String base = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        String port = System.getenv("P03_REDIS_PORT");
        Assumptions.assumeTrue(base != null && port != null, "Isolated MongoDB and Redis required");
        URI mongoUri = URI.create(base);
        assertEquals("127.0.0.1", mongoUri.getHost());
        assertEquals("/d03_pages_fixture", mongoUri.getPath());
        String suffix = UUID.randomUUID().toString().replace("-", "");
        String database = "d03_terminal_confirm_" + suffix;
        String job = "job-" + suffix;
        String identity = "dlq-" + suffix;
        var direct = new SimpleMongoClientDatabaseFactory(base.replace("/d03_pages_fixture", "/" + database));
        var redisFactory = connection(Integer.parseInt(port));
        try (var proxy = new ResponseDroppingProxy(mongoUri.getPort())) {
            var proxied = new SimpleMongoClientDatabaseFactory("mongodb://127.0.0.1:" + proxy.port() + "/" + database
                    + "?replicaSet=d03c01&directConnection=true&retryWrites=false&serverMonitoringMode=poll&serverSelectionTimeoutMS=5000");
            try {
                var mongo = new MongoTemplate(direct);
                var source = new Document("namespace", "document-service").append("stream", "document-ingestion")
                        .append("group", "group-" + suffix).append("messageId", "1-0");
                var obligation = new Document("identity", identity).append("state", "PENDING").append("reason", "PDF_INVALID")
                        .append("source", source).append("tenantId", "tenant-" + suffix).append("documentId", "doc-" + suffix)
                        .append("documentVersion", 1).append("jobId", job).append("reservationId", "reservation-" + suffix);
                mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).insertOne(new Document("_id", job)
                        .append("deadLetterPublication", obligation));
                var redis = template(redisFactory);
                var dispatcher = new DeadLetterPublicationDispatcher(new MongoTemplate(proxied), redis, new ObjectMapper(), 100, 5000, 3000);
                proxy.armCommand("update");
                dispatcher.dispatchPending(100);
                assertTrue(proxy.droppedSignal().await(10, TimeUnit.SECONDS), "MongoDB confirmation reply was not dropped");
                var confirmed = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS)
                        .withReadConcern(com.mongodb.ReadConcern.MAJORITY).find(new Document("_id", job)).first();
                assertEquals("CONFIRMED", confirmed.get("deadLetterPublication", Document.class).getString("state"));
                new DeadLetterPublicationDispatcher(mongo, redis, new ObjectMapper(), 100, 5000, 3000).dispatchPending(100);
                assertEquals(1L, redis.opsForStream().range(TerminalStreamPublisher.DEAD_LETTER_STREAM, Range.unbounded())
                        .stream().filter(record -> identity.equals(record.getValue().get("identity"))).count());
            } finally { proxied.destroy(); }
        } finally {
            redisFactory.destroy();
            direct.destroy();
        }
    }

    private StringRedisTemplate template(LettuceConnectionFactory factory) {
        factory.setShareNativeConnection(false);
        factory.afterPropertiesSet();
        StringRedisTemplate template = new StringRedisTemplate(factory);
        template.afterPropertiesSet();
        return template;
    }

    private LettuceConnectionFactory connection(int port) {
        RedisStandaloneConfiguration configuration = new RedisStandaloneConfiguration("127.0.0.1", port);
        LettuceConnectionFactory factory = new LettuceConnectionFactory(configuration,
                LettuceClientConfiguration.builder().clientOptions(
                        io.lettuce.core.ClientOptions.builder().autoReconnect(false).build()).build());
        factory.setShareNativeConnection(false);
        return factory;
    }
}
