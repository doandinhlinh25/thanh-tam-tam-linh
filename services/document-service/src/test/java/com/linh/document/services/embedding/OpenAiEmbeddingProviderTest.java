package com.linh.document.services.embedding;

import static org.junit.jupiter.api.Assertions.*;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.*;

class OpenAiEmbeddingProviderTest {
    private final EmbeddingProfile profile = new EmbeddingProfile("demo", "v1", "index1", 2, 2);
    private HttpServer server;
    private OpenAiEmbeddingProvider provider;
    private volatile com.fasterxml.jackson.databind.JsonNode request;
    private volatile boolean upgradeRequested;
    private volatile int status = 200;
    private final java.util.concurrent.CountDownLatch release = new java.util.concurrent.CountDownLatch(1);
    private volatile String body = """
            {"model":"demo@v1","data":[{"index":1,"embedding":[1,0]},{"index":0,"embedding":[3,4]}]}
            """;

    @BeforeEach void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/embeddings", exchange -> {
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            upgradeRequested = exchange.getRequestHeaders().containsKey("Upgrade");
            request = new com.fasterxml.jackson.databind.ObjectMapper().readTree(exchange.getRequestBody());
            exchange.sendResponseHeaders(status, 0);
            if (body.equals("stall")) {
                exchange.getResponseBody().write(32);
                exchange.getResponseBody().flush();
                try { release.await(5, java.util.concurrent.TimeUnit.SECONDS); }
                catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); }
            }
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();
        provider = new OpenAiEmbeddingProvider(server.getAddress().getPort(), Duration.ofSeconds(3));
    }

    @AfterEach void close() { release.countDown(); server.stop(0); provider.close(); }

    @Test void nativeWidthProfileOmitsDimensionsAndStillChecksWidth() {
        var nativeWidth = new EmbeddingProfile("Qwen/Qwen3-Embedding-0.6B",
                "97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3", "qwen3e-0.6b-1024-v1", 1024, 8, false);
        String deployment = nativeWidth.model() + "@" + nativeWidth.revision();
        body = "{\"model\":\"" + deployment + "\",\"data\":[{\"index\":0,\"embedding\":[1,0]}]}";
        assertThrows(IllegalArgumentException.class, () -> provider.embed(nativeWidth, List.of("test")));
        assertFalse(upgradeRequested);
        assertFalse(request.has("dimensions"));
        assertEquals(deployment, request.path("model").asText());
        assertEquals("float", request.path("encoding_format").asText());
        assertEquals("test", request.path("input").get(0).asText());
        body = body.replace("[1,0]", "[1" + ",0".repeat(1023) + "]");
        assertEquals(1024, provider.embed(nativeWidth, List.of("test")).getFirst().length);
        status = 400;
        for (var other : List.of(profile,
                new EmbeddingProfile(nativeWidth.model(), nativeWidth.revision(), "other", 512, 8),
                new EmbeddingProfile(nativeWidth.model(), nativeWidth.revision(), "other", 1024, 8, true))) {
            assertThrows(IllegalArgumentException.class, () -> provider.embed(other, List.of("test")));
            assertEquals(other.dimension(), request.path("dimensions").asInt());
        }
    }

    @Test void abortsOversizedChunkedBody() {
        body = " ".repeat(8_388_609);
        assertThrows(IllegalArgumentException.class, () -> provider.embed(profile, List.of("one")));
    }

    @Test void deadlineIncludesBodyAfterHeaders() {
        body = "stall";
        try (var bounded = new OpenAiEmbeddingProvider(server.getAddress().getPort(), Duration.ofMillis(500))) {
            assertTimeout(Duration.ofSeconds(3), () ->
                    assertThrows(EmbeddingProvider.Unavailable.class, () -> bounded.embed(profile, List.of("one"))));
        }
    }

    @Test void reordersAndNormalizes() {
        var vectors = provider.embed(profile, List.of("one", "two"));
        assertEquals(List.of(0.6, 0.8), profile.normalize(vectors.getFirst()));
        assertArrayEquals(new double[]{1, 0}, vectors.getLast());
        assertThrows(IllegalArgumentException.class, () -> profile.normalize(new double[]{0, 0}));
        assertThrows(IllegalArgumentException.class, () -> profile.normalize(new double[]{Double.NaN, 1}));
    }

    @Test void rejectsWrongRevisionDuplicateIndexAndWrongDimension() {
        String original = body;
        for (String bad : List.of(original.replace("v1", "v2"), original.replace("index\":1", "index\":0"),
                original.replace("[3,4]", "[3]"), "invalid")) {
            body = bad;
            assertThrows(IllegalArgumentException.class, () -> provider.embed(profile, List.of("one", "two")));
        }
    }

    @Test void separatesTransientFromPermanentErrors() {
        for (int code : List.of(429, 503)) {
            status = code;
            assertThrows(EmbeddingProvider.Unavailable.class, () -> provider.embed(profile, List.of("one")));
        }
        status = 400;
        assertThrows(IllegalArgumentException.class, () -> provider.embed(profile, List.of("one")));
    }
}
