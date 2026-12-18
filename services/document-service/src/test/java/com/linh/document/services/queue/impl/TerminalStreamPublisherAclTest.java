package com.linh.document.services.queue.impl;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.connection.RedisConnection;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;

/** Verifies terminal publisher least-privilege behavior against the D03 Redis sandbox. */
class TerminalStreamPublisherAclTest {
    private static final String USER_PREFIX = "d03-terminal-publisher-";
    private LettuceConnectionFactory administratorFactory;
    private LettuceConnectionFactory publisherFactory;
    private StringRedisTemplate administratorRedis;
    private StringRedisTemplate publisherRedis;
    private String username;

    @BeforeEach
    void connectToSandbox() {
        String portValue = System.getenv("P03_REDIS_PORT");
        Assumptions.assumeTrue(portValue != null && !portValue.isBlank(), "D03 isolated Redis sandbox required");
        int port = Integer.parseInt(portValue);
        administratorFactory = connection(port, null, null);
        administratorFactory.afterPropertiesSet();
        administratorRedis = new StringRedisTemplate(administratorFactory);
        administratorRedis.afterPropertiesSet();
        username = USER_PREFIX + UUID.randomUUID().toString().replace("-", "");
        String password = UUID.randomUUID().toString();
        createPublisherUser(username, password);
        publisherFactory = connection(port, username, password);
        publisherFactory.setShareNativeConnection(false);
        publisherFactory.afterPropertiesSet();
        publisherRedis = new StringRedisTemplate(publisherFactory);
        publisherRedis.afterPropertiesSet();
    }

    @AfterEach
    void removeSandboxUser() {
        if (publisherFactory != null) publisherFactory.destroy();
        if (administratorFactory != null && username != null) {
            try (RedisConnection connection = administratorFactory.getConnection()) {
                Object nativeConnection = connection.getNativeConnection();
                if (nativeConnection instanceof io.lettuce.core.api.sync.RedisCommands<?, ?> commands) {
                    commands.aclDeluser(username);
                }
            }
            administratorFactory.destroy();
        }
    }

    @Test
    void terminalPublisherCanWriteAofConfirmedQuarantineButCannotReadOrAccessOtherStreams() {
        String identity = UUID.randomUUID().toString();
        String payload = "{\"identity\":\"" + identity + "\",\"reason\":\"TENANT_MISMATCH\"}";
        TerminalStreamPublisher publisher = new TerminalStreamPublisher(publisherRedis);

        assertTrue(publisher.publish(TerminalStreamPublisher.QUARANTINE_STREAM, identity, payload, 3000));
        assertThrows(RuntimeException.class, () -> publisherRedis.opsForStream()
                .range(TerminalStreamPublisher.QUARANTINE_STREAM,
                        org.springframework.data.domain.Range.unbounded()));
        assertThrows(RuntimeException.class, () -> publisherRedis.opsForStream()
                .range(TerminalStreamPublisher.DEAD_LETTER_STREAM,
                        org.springframework.data.domain.Range.unbounded()));
        assertThrows(RuntimeException.class, () -> publisherRedis.opsForStream().read(
                org.springframework.data.redis.connection.stream.Consumer.from("d03-acl-group", "publisher"),
                org.springframework.data.redis.connection.stream.StreamReadOptions.empty().count(1),
                org.springframework.data.redis.connection.stream.StreamOffset.create(
                        com.linh.document.constants.DocumentContract.INGEST_STREAM,
                        org.springframework.data.redis.connection.stream.ReadOffset.lastConsumed())));
        assertThrows(RuntimeException.class, () -> publisher.publish("unapproved-stream", identity, payload, 3000));
        assertThrows(RuntimeException.class, () -> publisherRedis.opsForStream()
                .add("unapproved-stream", java.util.Map.of("payload", payload)));

        long matching = administratorRedis.opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM,
                org.springframework.data.domain.Range.unbounded()).stream()
                .filter(record -> identity.equals(record.getValue().get("identity"))).count();
        assertEquals(1L, matching);
    }

    @Test
    void terminalPublisherMayWriteOnlyAllowlistedTerminalStreams() {
        String identity = UUID.randomUUID().toString();
        String payload = "{\"identity\":\"" + identity + "\",\"reason\":\"PDF_INVALID\"}";
        TerminalStreamPublisher publisher = new TerminalStreamPublisher(publisherRedis);

        assertTrue(publisher.publish(TerminalStreamPublisher.TERMINAL_STREAM, identity, payload, 3000));
        assertThrows(RuntimeException.class, () -> publisher.publish(TerminalStreamPublisher.DEAD_LETTER_STREAM,
                identity, payload, 3000));
        assertThrows(RuntimeException.class, () -> publisherRedis.opsForValue().set("unapproved-key", "value"));
    }

    @Test
    void missingDedupWritePermissionCannotLeaveAnUntrackedTerminalEntry() {
        String user = USER_PREFIX + UUID.randomUUID().toString().replace("-", "");
        String password = UUID.randomUUID().toString();
        String identity = UUID.randomUUID().toString();
        createUser(user, password, "-@all", "+ping", "+hello", "+client|setinfo", "+eval", "+exists", "+xadd", "+waitaof",
                "~document-terminal:published:*", "~" + TerminalStreamPublisher.DEAD_LETTER_STREAM);
        var restricted = connection(Integer.parseInt(System.getenv("P03_REDIS_PORT")), user, password);
        restricted.afterPropertiesSet();
        try {
            var redis = new StringRedisTemplate(restricted);
            redis.afterPropertiesSet();
            assertThrows(RuntimeException.class, () -> new TerminalStreamPublisher(redis)
                    .publish(TerminalStreamPublisher.DEAD_LETTER_STREAM, identity, "synthetic", 3000));
            assertEquals(0L, administratorRedis.opsForStream().range(TerminalStreamPublisher.DEAD_LETTER_STREAM,
                    org.springframework.data.domain.Range.unbounded()).stream()
                    .filter(record -> identity.equals(record.getValue().get("identity"))).count());
        } finally {
            restricted.destroy();
            deleteUser(user);
        }
    }

    @Test
    void extractionWorkerCanReadAndAcknowledgeOnlyItsSourceStream() {
        String worker = USER_PREFIX + UUID.randomUUID().toString().replace("-", "");
        String password = UUID.randomUUID().toString();
        createUser(worker, password, "-@all", "+ping", "+hello", "+client|setinfo", "+xreadgroup", "+xack",
                "+xpending", "+xclaim", "+xautoclaim", "+xrange", "%RW~" + com.linh.document.constants.DocumentContract.INGEST_STREAM);
        LettuceConnectionFactory workerFactory = connection(Integer.parseInt(System.getenv("P03_REDIS_PORT")), worker, password);
        workerFactory.afterPropertiesSet();
        try {
            String stream = com.linh.document.constants.DocumentContract.INGEST_STREAM;
            String group = "d03-acl-" + UUID.randomUUID();
            String consumer = "worker-" + UUID.randomUUID();
            administratorRedis.opsForStream().add(stream, java.util.Map.of("payload", "synthetic"));
            administratorRedis.opsForStream().createGroup(stream,
                    org.springframework.data.redis.connection.stream.ReadOffset.latest(), group);
            administratorRedis.opsForStream().add(stream, java.util.Map.of("payload", "synthetic-pending"));
            StringRedisTemplate workerRedis = new StringRedisTemplate(workerFactory);
            workerRedis.afterPropertiesSet();
            var records = workerRedis.opsForStream().read(
                    org.springframework.data.redis.connection.stream.Consumer.from(group, consumer),
                    org.springframework.data.redis.connection.stream.StreamReadOptions.empty().count(1),
                    org.springframework.data.redis.connection.stream.StreamOffset.create(stream,
                            org.springframework.data.redis.connection.stream.ReadOffset.lastConsumed()));
            assertEquals(1, records.size());
            assertEquals(1L, workerRedis.opsForStream().pending(stream, group).getTotalPendingMessages());
            assertThrows(RuntimeException.class, () -> workerRedis.opsForStream().range(
                    TerminalStreamPublisher.QUARANTINE_STREAM,
                    org.springframework.data.domain.Range.unbounded()));
            assertThrows(RuntimeException.class, () -> workerRedis.opsForStream().range(
                    TerminalStreamPublisher.DEAD_LETTER_STREAM,
                    org.springframework.data.domain.Range.unbounded()));
            assertThrows(RuntimeException.class, () -> workerRedis.opsForStream().add(stream,
                    java.util.Map.of("payload", "forbidden-write")));
            assertEquals(1L, workerRedis.opsForStream().acknowledge(stream, group, records.get(0).getId()));
            assertEquals(0L, workerRedis.opsForStream().pending(stream, group).getTotalPendingMessages());
        } finally {
            workerFactory.destroy();
            deleteUser(worker);
        }
    }

    private void createPublisherUser(String user, String password) {
        createUser(user, password, "-@all", "+ping", "+hello", "+client|setinfo", "+eval", "+exists", "+set", "+xadd", "+waitaof",
                "~document-terminal:published:*", "~" + TerminalStreamPublisher.QUARANTINE_STREAM,
                "~" + TerminalStreamPublisher.TERMINAL_STREAM);
    }

    private void createUser(String user, String password, String... permissions) {
        String[] arguments = new String[permissions.length + 5];
        arguments[0] = "SETUSER";
        arguments[1] = user;
        arguments[2] = "on";
        arguments[3] = "resetpass";
        arguments[4] = ">" + password;
        System.arraycopy(permissions, 0, arguments, 5, permissions.length);
        try (RedisConnection connection = administratorFactory.getConnection()) {
            connection.execute("ACL", command(arguments));
        }
    }

    private void deleteUser(String user) {
        try (RedisConnection connection = administratorFactory.getConnection()) {
            Object nativeConnection = connection.getNativeConnection();
            if (nativeConnection instanceof io.lettuce.core.api.sync.RedisCommands<?, ?> commands) {
                commands.aclDeluser(user);
            }
        }
    }

    private byte[][] command(String... arguments) {
        byte[][] encoded = new byte[arguments.length][];
        for (int index = 0; index < arguments.length; index++) {
            encoded[index] = arguments[index].getBytes(StandardCharsets.UTF_8);
        }
        return encoded;
    }

    private LettuceConnectionFactory connection(int port, String user, String password) {
        RedisStandaloneConfiguration configuration = new RedisStandaloneConfiguration("127.0.0.1", port);
        if (user != null) {
            configuration.setUsername(user);
            configuration.setPassword(org.springframework.data.redis.connection.RedisPassword.of(password));
        }
        var client = org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration.builder()
                .clientOptions(io.lettuce.core.ClientOptions.builder().autoReconnect(false).build()).build();
        LettuceConnectionFactory factory = new LettuceConnectionFactory(configuration, client);
        factory.setShareNativeConnection(false);
        return factory;
    }
}
