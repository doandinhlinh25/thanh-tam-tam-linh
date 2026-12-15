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
import org.springframework.data.redis.connection.stream.ReadOffset;
import org.springframework.data.redis.connection.stream.StreamOffset;
import org.springframework.data.redis.connection.stream.StreamReadOptions;
import org.springframework.data.redis.core.StringRedisTemplate;

/** Checks ACL isolation and AOF replay on a dedicated, test-owned Redis process. */
class RedisAclPersistenceTest {
    private static final int PORT = 16395;

    @Test void restartPreservesAclPendingTerminalEntriesAndDeduplication() throws Exception {
        String binary = System.getenv("D03_REDIS_BINARY");
        String data = System.getenv("D03_REDIS_DATA_DIR");
        Assumptions.assumeTrue(binary != null && data != null, "Dedicated native Redis required");
        String adminPassword = UUID.randomUUID().toString();
        String workerPassword = UUID.randomUUID().toString();
        String publisherPassword = UUID.randomUUID().toString();
        String operatorPassword = UUID.randomUUID().toString();
        String producerPassword = UUID.randomUUID().toString();
        String source = DocumentContract.INGEST_STREAM;
        String group = "d03-persistence-" + UUID.randomUUID();
        String identity = UUID.randomUUID().toString();
        try (var server = NativeRedis.start(Path.of(binary), Path.of(data), adminPassword, workerPassword,
                publisherPassword, operatorPassword, producerPassword)) {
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
                assertEquals(1L, workerRedis.opsForStream().pending(source, group).getTotalPendingMessages());
                assertDenied(workerRedis);
                var terminal = new TerminalStreamPublisher(template(publisher));
                assertTrue(terminal.publish(TerminalStreamPublisher.QUARANTINE_STREAM, identity, "synthetic", 3000));
                assertTrue(terminal.publish(TerminalStreamPublisher.DEAD_LETTER_STREAM, identity + "-dlq", "synthetic", 3000));
                assertEquals(1, operatorRedis.opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()).size());
                assertThrows(RuntimeException.class, () -> operatorRedis.opsForStream().add(source, Map.of("payload", "forbidden")));
            }
            server.stop();
            server.start();
            try (var worker = connection("worker", workerPassword); var publisher = connection("publisher", publisherPassword);
                    var operator = connection("operator", operatorPassword); var anonymous = connection(null, null)) {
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
                assertEquals(1L, workerRedis.opsForStream().acknowledge(source, group, pending.get(0).getId()));
                assertEquals(0L, workerRedis.opsForStream().pending(source, group).getTotalPendingMessages());
            }
        }
    }

    private void assertDenied(StringRedisTemplate worker) {
        assertThrows(RuntimeException.class, () -> worker.opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.unbounded()));
        assertThrows(RuntimeException.class, () -> worker.opsForStream().range(TerminalStreamPublisher.DEAD_LETTER_STREAM, Range.unbounded()));
        assertThrows(RuntimeException.class, () -> worker.opsForValue().set("unapproved-key", "forbidden"));
    }

    private static OwnedConnectionFactory connection(String user, String password) {
        var config = new RedisStandaloneConfiguration("127.0.0.1", PORT);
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

        private NativeRedis(Path binary, Path directory, Path acl) {
            this.binary = binary;
            this.directory = directory;
            this.acl = acl;
        }

        static NativeRedis start(Path binaryPath, Path dataPath, String admin, String worker, String publisher,
                String operator, String producer) throws Exception {
            Path binary = binaryPath.toAbsolutePath().normalize();
            Path data = dataPath.toAbsolutePath().normalize();
            if (!Files.isRegularFile(binary) || !data.startsWith(binary.getParent()) || data.equals(binary.getParent())) {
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
            var server = new NativeRedis(binary, run, acl);
            server.start();
            return server;
        }

        private static String hash(String value) throws Exception {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        }

        void start() throws Exception {
            process = new ProcessBuilder(binary.toString(), "--bind", "127.0.0.1", "--port", Integer.toString(PORT),
                    "--dir", directory.toString(), "--aclfile", acl.toString(), "--appendonly", "yes", "--appendfsync", "always")
                    .redirectOutput(ProcessBuilder.Redirect.DISCARD).redirectError(ProcessBuilder.Redirect.DISCARD).start();
            long deadline = System.nanoTime() + Duration.ofSeconds(20).toNanos();
            while (process.isAlive() && System.nanoTime() < deadline) {
                if (listening()) return;
                Thread.sleep(100);
            }
            stop();
            throw new IllegalStateException("Native Redis did not become ready");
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
            process.destroy();
            if (!process.waitFor(10, TimeUnit.SECONDS)) {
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
