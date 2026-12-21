package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;

import com.linh.document.configuration.ChunkingServiceConfiguration;
import com.linh.document.configuration.EmbeddingConfiguration;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.services.business.DocumentOperationsService;
import com.linh.document.services.embedding.EmbeddingProvider;
import com.linh.document.services.storage.IDocumentObjectStore;
import com.linh.document.services.extraction.PdfExtractionException;
import com.linh.document.utils.IngestionJobIds;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.time.Duration;
import java.util.Date;
import java.util.concurrent.atomic.AtomicInteger;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory;
import org.bson.Document;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.mockito.Mockito;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.transaction.support.TransactionTemplate;

/** Explicit sandbox only. No user documents or external model endpoints. */
@EnabledIfEnvironmentVariable(named = "DOCUMENT_QWEN_IT", matches = "true")
class QwenReadyIT extends PdfExtractionFixture {
    private static final String QWEN_MODEL = "Qwen/Qwen3-Embedding-0.6B";
    private static final String QWEN_REVISION = "97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3";
    private static final String QWEN_INDEX = "qwen3e-0.6b-1024-v1";
    private final String job = IngestionJobIds.forIdentity(id, 1);

    QwenReadyIT() {
        super(new org.bson.types.ObjectId().toHexString(), new org.bson.types.ObjectId().toHexString());
    }

    private byte[] pdf(int pages, boolean scan) throws Exception {
        try (var pdf = new PDDocument(); var bytes = new ByteArrayOutputStream()) {
            var font = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
            for (int i = 1; i <= pages; i++) {
                var page = new PDPage();
                pdf.addPage(page);
                try (var content = new PDPageContentStream(pdf, page)) {
                    if (scan) {
                        var image = new BufferedImage(32, 32, BufferedImage.TYPE_INT_RGB);
                        content.drawImage(LosslessFactory.createFromImage(pdf, image), 50, 500);
                    } else {
                        content.beginText();
                        content.setFont(font, 12);
                        content.newLineAtOffset(50, 700);
                        content.showText("Software testing lesson " + pages + ", page " + i + ". Check each requirement.");
                        if (pages == 3) {
                            for (int line = 1; line <= 18; line++) {
                                content.newLineAtOffset(0, -16);
                                content.showText("Test case " + i + "." + line + " verifies a software requirement.");
                            }
                        }
                        content.endText();
                    }
                }
            }
            pdf.save(bytes);
            return bytes.toByteArray();
        }
    }

    private ApplicationContextRunner sandbox() {
        return new ApplicationContextRunner().withUserConfiguration(ChunkingServiceConfiguration.class,
                        CommittedChunkReader.class, EmbeddingConfiguration.class)
                .withBean(MongoTemplate.class, () -> mongo)
                .withPropertyValues("document.chunking.enabled=true", "document.embedding.enabled=true",
                        "document.chunking.model-id=" + QWEN_MODEL,
                        "document.chunking.model-revision=" + QWEN_REVISION,
                        "document.chunking.tokenizer-version=cl100k_base", "document.chunking.max-input-tokens=8191",
                        "document.chunking.special-token-overhead=0", "document.chunking.prefix=",
                        "document.chunking.max-tokens=512", "document.chunking.overlap-tokens=64",
                        "document.embedding.model=" + QWEN_MODEL,
                        "document.embedding.revision=" + QWEN_REVISION,
                        "document.embedding.index-version=" + QWEN_INDEX,
                        "document.embedding.dimension=1024", "document.embedding.request-dimensions=false",
                        "document.embedding.batch-size=1",
                        "document.embedding.local-port=8090", "document.embedding.timeout-ms=60000");
    }

    @ParameterizedTest
    @ValueSource(ints = {1, 2, 3})
    void publishesOnceWithRealEmbeddings(int pages) throws Exception {
        extractPdf(pdf(pages, false));
        sandbox().run(context -> {
            var worker = context.getBean(VersionedEmbeddingWorker.class);
            var chunks = worker.reader().read(source, operation);
            if (pages == 3) assertTrue(chunks.size() > 1);
            assertEquals(1, chunks.getFirst().pageFrom());
            assertEquals(pages, chunks.getLast().pageTo());
            new IndexPublication(mongo, worker).processNext(job);
            new IndexPublication(mongo, worker).processNext(job);
            var doc = mongo.getCollection("documents").find(new Document("_id", id)).first();
            assertEquals("READY", doc.getString("indexStatus"));
            assertEquals("COMPLETED", doc.getString("status"));
            var generation = IndexPublication.generation(source, operation, worker.profile());
            assertEquals(generation, doc.get("activeVectorIndex"));
            assertEquals(chunks.size(), doc.getInteger("chunkCount"));
            var vectors = mongo.getCollection(VersionedVectorStore.VECTORS);
            assertEquals(chunks.size(), vectors.countDocuments(new Document("documentId", id)));
            for (var chunk : chunks) {
                var row = vectors.find(new Document(generation).append("chunkId", chunk.chunkId())).first();
                var payload = row.get("payload", Document.class);
                assertEquals(chunk.pageFrom(), payload.getInteger("pageFrom"));
                assertEquals(chunk.pageTo(), payload.getInteger("pageTo"));
                assertEquals(chunk.text(), payload.getString("text"));
                var vector = payload.getList("vector", Double.class);
                assertEquals(1024, vector.size());
                assertEquals(1.0, vector.stream().mapToDouble(x -> x * x).sum(), 1e-8);
            }
            System.out.printf("READY pages=%d chunks=%d index=%s%n", pages, chunks.size(),
                    worker.profile().indexVersion());
        });
    }

    @Test
    @EnabledIfEnvironmentVariable(named = "DOCUMENT_CHAT_FLOW_IT", matches = "true")
    void servesPublishedPdfToRetrieval() throws Exception {
        extractPdf(pdf(1, false));
        sandbox().run(context -> {
            var worker = context.getBean(VersionedEmbeddingWorker.class);
            new IndexPublication(mongo, worker).processNext(job);
            assertEquals("READY", current().getString("indexStatus"));
            DocumentFlowFixture.run(mongo, worker, current());
        });
    }

    private Document current() {
        return mongo.getCollection("documents").find(new Document("_id", id)).first();
    }

    private void waitForModel(boolean ready) {
        long deadline = System.nanoTime() + Duration.ofMinutes(5).toNanos();
        while (System.nanoTime() < deadline) {
            boolean available;
            try {
                var url = java.net.URI.create("http://127.0.0.1:8090/health").toURL();
                var connection = (java.net.HttpURLConnection) url.openConnection(java.net.Proxy.NO_PROXY);
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(1000);
                connection.setReadTimeout(2000);
                try { available = connection.getResponseCode() == 200; }
                finally { connection.disconnect(); }
            } catch (java.io.IOException offline) {
                available = false;
            }
            if (available == ready) return;
            try { Thread.sleep(1000); }
            catch (InterruptedException stop) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException(stop);
            }
        }
        fail("Timed out waiting for model health=" + ready);
    }

    /** Operator stops and restarts the isolated sidecar at the two console prompts. */
    @Test
    @EnabledIfEnvironmentVariable(named = "DOCUMENT_QWEN_OUTAGE_IT", matches = "true")
    void resumesAfterModelOutageAndWorkerRestart() throws Exception {
        extractPdf(pdf(3, false));
        var attempts = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION);
        var vectors = mongo.getCollection(VersionedVectorStore.VECTORS);
        var filter = new Document("documentId", id);
        sandbox().run(context -> {
            var worker = context.getBean(VersionedEmbeddingWorker.class);
            var calls = new AtomicInteger();
            EmbeddingProvider interrupted = (profile, texts) -> {
                if (calls.incrementAndGet() == 2) {
                    assertEquals(1, vectors.countDocuments(filter));
                    System.out.println("QWEN_STOP_NOW");
                    waitForModel(false);
                }
                return worker.provider().embed(profile, texts);
            };
            var publisher = new IndexPublication(mongo, new VersionedEmbeddingWorker(
                    worker.reader(), worker.store(), interrupted, worker.profile()));
            for (int i = 1; i <= IndexPublication.MAX_ATTEMPTS; i++) {
                publisher.processNext(job);
                assertNull(current().get("activeVectorIndex"));
                if (i < IndexPublication.MAX_ATTEMPTS) {
                    var pending = new Document("_id", job).append("publishState", "PENDING")
                            .append("publishFailure", "INDEX_UNAVAILABLE").append("publishCount", i);
                    assertEquals(1, attempts.updateOne(pending,
                            new Document("$set", new Document("publishAfter", new Date(0)))).getMatchedCount());
                }
            }
            var failed = current();
            assertEquals("INDEXING_FAILED", failed.getString("failureCode"));
            var storage = Mockito.mock(IDocumentObjectStore.class);
            Mockito.when(storage.exists(Mockito.anyString())).thenReturn(true);
            var operations = new DocumentOperationsService(mongo,
                    new TransactionTemplate(new MongoTransactionManager(factory)), storage, true, true, true);
            assertEquals("PROCESSING", operations.reprocess(failed, "actor", "retry-index").get("status"));
        });
        System.out.println("QWEN_START_NOW");
        waitForModel(true);
        sandbox().run(context -> {
            var worker = context.getBean(VersionedEmbeddingWorker.class);
            int count = worker.reader().read(source, operation).size();
            assertTrue(count > 1);
            var publisher = new IndexPublication(mongo, worker);
            publisher.processNext(job);
            publisher.processNext(job);
            assertEquals("READY", current().getString("indexStatus"));
            assertNull(current().get("failureCode"));
            assertEquals(count, vectors.countDocuments(filter));
            assertEquals(operation, current().getString("activeGeneration"));
        });
    }

    @Test void scanFailsBeforeIndexing() throws Exception {
        var imageOnly = pdf(1, true);
        var failure = assertThrows(PdfExtractionException.class, () -> extractPdf(imageOnly));
        assertEquals(PdfExtractionException.TEXT_NOT_FOUND, failure.errorCode());
        var ledger = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(new Document("_id", job)).first();
        assertEquals("FAILED", ledger.getString("state"));
        assertEquals("PDF_NO_TEXT", ledger.getString("terminalReason"));
        assertEquals(0, mongo.getCollection(VersionedVectorStore.VECTORS).countDocuments(new Document("documentId", id)));
    }
}
