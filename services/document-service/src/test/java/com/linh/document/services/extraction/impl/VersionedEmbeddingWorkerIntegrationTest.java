package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;

import com.linh.document.services.embedding.EmbeddingProfile;
import com.linh.document.services.embedding.EmbeddingProvider;
import com.linh.document.configuration.EmbeddingConfiguration;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.data.mongodb.core.MongoTemplate;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.bson.Document;
import org.junit.jupiter.api.*;

class VersionedEmbeddingWorkerIntegrationTest extends CommittedExtractionFixture {
    private final AtomicInteger calls = new AtomicInteger();

    @Test void stagesCommittedPdfThroughConfiguredLoopbackClient() throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/embeddings", exchange -> {
            String input = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            if (input.contains("R1 authorized upload fixture") && input.contains("demo@r1")) calls.incrementAndGet();
            byte[] output = """
                    {"model":"demo@r1","data":[{"index":0,"embedding":[3,4]}]}
                    """.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, output.length);
            exchange.getResponseBody().write(output);
            exchange.close();
        });
        server.start();
        try {
            new ApplicationContextRunner().withUserConfiguration(EmbeddingConfiguration.class)
                    .withBean(MongoTemplate.class, () -> mongo)
                    .withBean(CommittedChunkReader.class, () -> reader)
                    .withPropertyValues("document.chunking.enabled=true",
                            "document.embedding.enabled=true", "document.embedding.model=demo",
                            "document.embedding.revision=r1", "document.embedding.index-version=idx",
                            "document.embedding.dimension=2", "document.embedding.batch-size=4",
                            "document.embedding.local-port=" + server.getAddress().getPort(),
                            "document.embedding.timeout-ms=3000")
                    .run(context -> assertEquals(1,
                            context.getBean(VersionedEmbeddingWorker.class).stage(source, operation)));
            assertEquals(1, calls.get());
            var row = mongo.getCollection(VersionedVectorStore.VECTORS).find(new Document("documentId", id)).first();
            assertEquals(List.of(0.6, 0.8), row.get("payload", Document.class).get("vector"));
        } finally {
            server.stop(0);
        }
    }

    private int run(EmbeddingProvider provider) throws InterruptedException {
        var store = new VersionedVectorStore(mongo);
        store.initializeIndexes();
        return new VersionedEmbeddingWorker(reader, store, provider, new EmbeddingProfile("demo", "r1", "idx", 2, 4))
                .stage(source, operation);
    }

    @Test void retriesTransientErrorsWithoutPublishing() throws Exception {
        assertEquals(1, run((profile, texts) -> {
            if (calls.incrementAndGet() < 3) throw new EmbeddingProvider.Unavailable();
            return List.of(new double[]{1, 0});
        }));
        assertEquals(3, calls.get());
        assertEquals("PROCESSING", mongo.getCollection("documents").find(new Document("_id", id)).first().get("status"));
    }

    @Test void stopsAfterThreeFailures() {
        assertThrows(EmbeddingProvider.Unavailable.class, () -> run((profile, texts) -> {
            calls.incrementAndGet();
            throw new EmbeddingProvider.Unavailable();
        }));
        assertEquals(3, calls.get());
        assertEmpty();
    }

    @Test void permanentMismatchIsNotRetried() {
        assertThrows(IllegalArgumentException.class, () -> run((profile, texts) -> {
            calls.incrementAndGet();
            return List.of(new double[]{1});
        }));
        assertEquals(1, calls.get());
        assertEmpty();
    }

    @Test void rejectsDeletionDuringInference() {
        assertThrows(IllegalStateException.class, () -> run((profile, texts) -> {
            mongo.getCollection("documents").updateOne(new Document("_id", id),
                    new Document("$set", new Document("status", "DELETING")));
            return List.of(new double[]{1, 0});
        }));
        assertEmpty();
    }

    @Test void rejectsAuditLossDuringInference() {
        assertThrows(IllegalStateException.class, () -> run((profile, texts) -> {
            mongo.getCollection("extraction_message_audit").deleteOne(new Document("documentId", id));
            return List.of(new double[]{1, 0});
        }));
        assertEmpty();
    }

    private void assertEmpty() {
        assertEquals(0, mongo.getCollection(VersionedVectorStore.VECTORS).countDocuments(new Document("documentId", id)));
    }
}
