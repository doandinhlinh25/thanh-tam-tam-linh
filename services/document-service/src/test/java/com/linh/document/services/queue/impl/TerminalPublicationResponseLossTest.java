package com.linh.document.services.queue.impl;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Range;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;

/** Verifies a real lost Redis response after terminal publication reaches the sandbox. */
class TerminalPublicationResponseLossTest {
    @Test
    void lostWaitaofResponseOccursAfterQuarantineRecordIsWritten() throws Exception {
        String portValue = System.getenv("P03_REDIS_PORT");
        Assumptions.assumeTrue(portValue != null && !portValue.isBlank(), "D03 isolated Redis AOF sandbox required");
        int redisPort = Integer.parseInt(portValue);
        String identity = UUID.randomUUID().toString();
        String payload = "{\"identity\":\"" + identity + "\",\"reason\":\"TENANT_MISMATCH\"}";

        try (var proxy = new RedisPublicationResponseLossTest.ResponseDroppingProxy(redisPort, "WAITAOF")) {
            LettuceConnectionFactory proxiedFactory = connection(proxy.port());
            LettuceConnectionFactory adminFactory = connection(redisPort);
            try {
                StringRedisTemplate proxiedRedis = template(proxiedFactory);
                StringRedisTemplate adminRedis = template(adminFactory);
                proxy.arm();
                TerminalStreamPublisher publisher = new TerminalStreamPublisher(proxiedRedis);

                assertThrows(RuntimeException.class, () -> publisher.publish(
                        TerminalStreamPublisher.QUARANTINE_STREAM, identity, payload, 3000));
                assertTrue(proxy.droppedSignal().await(Duration.ofSeconds(10).toMillis(), TimeUnit.MILLISECONDS));
                long matchingRecords = adminRedis.opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM,
                        Range.unbounded()).stream()
                        .filter(record -> identity.equals(record.getValue().get("identity"))).count();
                assertEquals(1L, matchingRecords);
            } finally {
                proxiedFactory.destroy();
                adminFactory.destroy();
            }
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
