package com.linh.document.services.queue.impl;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

/** Owns an opt-in native MinIO process for isolated D03 integration tests. */
final class NativeMinioFixture {
    private static final int PORT = 19091;
    private static final int CONSOLE_PORT = 19092;
    private static final String BINARY = System.getenv("D03_MINIO_BINARY");
    private static final String DATA = System.getenv("D03_MINIO_DATA_DIR");
    private static final String ACCESS = "d03" + UUID.randomUUID().toString().replace("-", "");
    private static final String SECRET = UUID.randomUUID().toString();
    private static Process process;

    private NativeMinioFixture() {}

    static boolean enabled() {
        return BINARY != null && !BINARY.isBlank() && DATA != null && !DATA.isBlank();
    }

    static String endpoint() {
        return enabled() ? "http://127.0.0.1:" + PORT : System.getenv("D03_S3_TEST_ENDPOINT");
    }

    static String access() {
        return enabled() ? ACCESS : System.getenv("D03_S3_TEST_ACCESS");
    }

    static String secret() {
        return enabled() ? SECRET : System.getenv("D03_S3_TEST_SECRET");
    }

    static int port() {
        return enabled() ? PORT : 19090;
    }

    static synchronized void start() throws Exception {
        if (!enabled() || process != null && process.isAlive()) return;
        Path binary = Path.of(BINARY).toAbsolutePath().normalize();
        Path data = Path.of(DATA).toAbsolutePath().normalize();
        if (!Files.isRegularFile(binary) || !data.startsWith(binary.getParent()) || data.equals(binary.getParent())) {
            throw new IllegalStateException("Native MinIO requires a binary and a separate data directory beside it");
        }
        awaitPortAvailable(PORT);
        awaitPortAvailable(CONSOLE_PORT);
        Files.createDirectories(data);
        var builder = new ProcessBuilder(binary.toString(), "server", data.toString(), "--address",
                "127.0.0.1:" + PORT, "--console-address", "127.0.0.1:" + CONSOLE_PORT, "--quiet");
        builder.environment().put("MINIO_ROOT_USER", ACCESS);
        builder.environment().put("MINIO_ROOT_PASSWORD", SECRET);
        builder.redirectOutput(ProcessBuilder.Redirect.DISCARD);
        builder.redirectError(ProcessBuilder.Redirect.DISCARD);
        process = builder.start();
        long deadline = System.nanoTime() + Duration.ofSeconds(30).toNanos();
        try {
            while (process.isAlive() && System.nanoTime() < deadline) {
                if (ready()) return;
                Thread.sleep(200);
            }
            throw new IllegalStateException("Native MinIO did not become ready");
        } catch (Exception error) {
            stop();
            throw error;
        }
    }

    private static void awaitPortAvailable(int port) throws Exception {
        long deadline = System.nanoTime() + Duration.ofSeconds(10).toNanos();
        while (System.nanoTime() < deadline) {
            if (!hasListener(port)) return;
            Thread.sleep(200);
        }
        throw new IllegalStateException("Native MinIO port is already in use");
    }

    private static boolean hasListener(int port) throws IOException {
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress("127.0.0.1", port), 300);
            return true;
        } catch (java.net.ConnectException unused) {
            return false;
        }
    }

    static boolean ready() {
        if (process == null || !process.isAlive()) return false;
        try {
            var request = HttpRequest.newBuilder(URI.create(endpoint() + "/minio/health/ready"))
                    .timeout(Duration.ofSeconds(1)).GET().build();
            return HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(1)).build()
                    .send(request, HttpResponse.BodyHandlers.discarding()).statusCode() == 200;
        } catch (IOException error) {
            return false;
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    static synchronized void stop() throws Exception {
        if (process == null) return;
        if (process.isAlive()) {
            process.destroy();
            if (!process.waitFor(10, TimeUnit.SECONDS)) {
                throw new IllegalStateException("Owned native MinIO process did not stop");
            }
        }
        process = null;
    }
}
