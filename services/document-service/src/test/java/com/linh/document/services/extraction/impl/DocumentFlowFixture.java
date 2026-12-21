package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;

import com.linh.document.controller.VectorSearchController;
import com.linh.document.services.authorization.AuthorizedActor;
import com.linh.document.services.authorization.IDelegatedCourseAuthorizationGateway;
import com.linh.document.services.embedding.EmbeddingProfile;
import java.net.InetAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.bson.Document;
import org.springframework.boot.web.embedded.tomcat.TomcatServletWebServerFactory;
import org.springframework.boot.web.servlet.context.AnnotationConfigServletWebServerApplicationContext;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.web.servlet.DispatcherServlet;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

/** Test-only loopback web server with the production controller, search, MongoDB and provider. */
final class DocumentFlowFixture {
    @EnableWebMvc
    static class WebConfig { }

    private DocumentFlowFixture() { }

    static void run(MongoTemplate mongo, VersionedEmbeddingWorker worker, Document doc) throws Exception {
        var checks = new AtomicInteger();
        var revocationChecks = new AtomicInteger();
        IDelegatedCourseAuthorizationGateway gateway = (tenant, course, proof) -> {
            assertEquals(doc.getString("tenantId"), tenant);
            assertEquals(doc.getString("courseId"), course);
            if (proof.equals("ad1_" + "B".repeat(43))) {
                if (revocationChecks.incrementAndGet() > 1) {
                    throw new com.linh.document.exception.DocumentException(
                            org.springframework.http.HttpStatus.FORBIDDEN, "ACCESS_DENIED", "Revoked");
                }
            } else {
                assertEquals("ad1_" + "A".repeat(43), proof);
                checks.incrementAndGet();
            }
            return new AuthorizedActor("507f1f77bcf86cd799439013", tenant, course,
                    Instant.now().plusSeconds(90), Instant.now());
        };
        String instruction = "Instruct: Given a question, retrieve passages that answer the question\nQuery:";
        var search = new CourseVectorSearch(mongo, worker, gateway, instruction);
        // Simulate an index rotation between a valid capability snapshot and the search.
        var rotated = new VersionedEmbeddingWorker(worker.reader(), worker.store(), worker.provider(),
                new EmbeddingProfile("next-model", "r2", "next-index", 1024, 1));
        var rotatedSearch = new CourseVectorSearch(mongo, rotated, gateway, instruction);
        try (var web = server(search); var next = server(rotatedSearch)) {
            var index = doc.get("activeVectorIndex", Document.class);
            var vector = mongo.getCollection(VersionedVectorStore.VECTORS).find(index).first();
            assertNotNull(vector);
            var data = new Document("port", web.getWebServer().getPort())
                    .append("rotatedPort", next.getWebServer().getPort())
                    .append("tenant", doc.getString("tenantId")).append("course", doc.getString("courseId"))
                    .append("id", doc.getString("_id")).append("chunk", vector.getString("chunkId"))
                    .append("index", index.getString("indexVersion"))
                    .append("model", index.getString("model") + "@" + index.getString("revision"))
                    .append("dimension", vector.get("payload", Document.class).getInteger("dimension"));
            runChat(data);
            int expected = ("true".equals(System.getenv("DOCUMENT_KONG_IT")) ? 8 : 6)
                    + ("true".equals(System.getenv("DOCUMENT_KONG_FAULT_IT")) ? 4 : 0);
            assertEquals(expected, checks.get(), "Two checks per successful search plus two index conflicts");
            assertEquals(2, revocationChecks.get(), "Deny on the second Document check");
            if ("true".equals(System.getenv("DOCUMENT_DELETED_FLOW_IT"))) {
                // The document was just deleted: Chat must refuse, never cite it or fail.
                var documents = mongo.getCollection("documents");
                var filter = new Document("_id", doc.getString("_id"));
                var status = documents.find(filter).first().getString("status");
                assertEquals(1, documents.updateOne(filter,
                        new Document("$set", new Document("status", "DELETING"))).getMatchedCount());
                try {
                    runChat(data, "deleted_document");
                } finally {
                    documents.updateOne(filter, new Document("$set", new Document("status", status)));
                }
            }
        }
    }

    private static AnnotationConfigServletWebServerApplicationContext server(CourseVectorSearch search)
            throws Exception {
        var server = new TomcatServletWebServerFactory(0);
        server.setAddress(InetAddress.getByName("127.0.0.1"));
        var web = new AnnotationConfigServletWebServerApplicationContext();
        try {
            web.register(WebConfig.class);
            web.registerBean(TomcatServletWebServerFactory.class, () -> server);
            web.registerBean("dispatcherServlet", DispatcherServlet.class, () -> new DispatcherServlet(web));
            web.registerBean(VectorSearchController.class, () -> new VectorSearchController(search,
                    "retrieval-to-document-service-token-0001"));
            web.refresh();
            return web;
        } catch (RuntimeException | Error failure) {
            web.close();
            throw failure;
        }
    }

    private static void runChat(Document data) throws Exception {
        runChat(data, "live_document");
    }

    private static void runChat(Document data, String selection) throws Exception {
        var retrieval = Path.of("..", "retrieval-service").toAbsolutePath().normalize();
        var python = retrieval.resolve(System.getProperty("os.name").startsWith("Windows")
                ? ".venv/Scripts/python.exe" : ".venv/bin/python");
        var command = new ProcessBuilder(python.toString(), "-m", "pytest", "-q", "--tb=short",
                "tests/e2e/test_chat_retrieval_document_flow.py", "-k", selection)
                .directory(retrieval.toFile()).redirectErrorStream(true);
        command.environment().put("DOCUMENT_FLOW_FIXTURE", data.toJson());
        command.environment().put("PYTHONUTF8", "1");
        var report = Files.createTempFile("document-flow-", ".txt");
        try {
            var process = command.redirectOutput(report.toFile()).start();
            try {
                assertTrue(process.waitFor(150, TimeUnit.SECONDS), "Chat/Retrieval timed out");
                System.out.print(Files.readString(report));
                assertEquals(0, process.exitValue(), "Chat/Retrieval integration failed");
            } finally {
                if (process.isAlive()) process.destroyForcibly().waitFor();
            }
        } finally {
            Files.deleteIfExists(report);
        }
    }
}
