package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.linh.document.configuration.ChunkingServiceConfiguration;
import com.linh.document.entity.Documents;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractedPagesRepository;
import com.linh.document.repository.ExtractionMessageAuditRepository;
import com.linh.document.services.chunking.ChunkSource;
import com.linh.document.services.chunking.ChunkingService;
import com.linh.document.services.storage.IDocumentObjectStore;
import com.linh.document.utils.IngestionJobIds;
import java.net.URI;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.UUID;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.transaction.support.TransactionTemplate;

/** Real MongoDB, PDFBox and D04 tokenizer. Only the object read is stubbed. */
abstract class PdfExtractionFixture {
    static SimpleMongoClientDatabaseFactory factory;
    static MongoTemplate mongo;
    static ChunkingService chunker;
    final String id = UUID.randomUUID().toString();
    final String tenant;
    final String operation = "operation-" + id;
    final ChunkSource source;

    PdfExtractionFixture() {
        this("tenant-" + UUID.randomUUID(), "course");
    }

    PdfExtractionFixture(String tenant, String course) {
        this.tenant = tenant;
        source = new ChunkSource(tenant, course, id, 1);
    }
    CommittedChunkReader reader;

    @BeforeAll static void connect() {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null, "Dedicated loopback replica set required");
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        assertEquals("/d03_pages_fixture", URI.create(uri).getPath());
        factory = new SimpleMongoClientDatabaseFactory(uri);
        mongo = new MongoTemplate(factory);
        chunker = new ChunkingServiceConfiguration().chunkingService(
                "text-embedding-3-small", "unversioned-alias", "cl100k_base", 8191, 0, "", 512, 64);
    }

    @AfterAll static void close() throws Exception {
        if (factory != null) factory.destroy();
    }

    void extractPdf(byte[] pdf) throws Exception {
        var transactions = new TransactionTemplate(new MongoTransactionManager(factory));
        var documents = new DocumentsRepository(mongo, transactions);
        var pages = new ExtractedPagesRepository(mongo);
        pages.initializeIndexes();
        String checksum = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(pdf));
        String key = tenant + "/" + id + ".pdf";
        Documents uploaded = documents.createIfAbsent(new Documents(id, tenant, source.courseId(), "user", id,
                "fixture.pdf", pdf.length, checksum, key, "COURSE", "UPLOADED", 1, null, null, null, null));
        documents.markQueued(uploaded);
        var reservations = new ExtractionReservationService(mongo, transactions);
        var attempt = reservations.reserveWithSource(tenant, id, 1, IngestionJobIds.forDocument(uploaded),
                "worker", operation, 60000, 5000, 5, "document-ingestion", id, "1-0").orElseThrow();
        var storage = mock(IDocumentObjectStore.class);
        when(storage.get(key, pdf.length, pdf.length)).thenReturn(pdf);
        var processor = new DocumentExtractionProcessor(documents, reservations, storage, new PdfBoxTextExtractor(),
                new ExtractionCommitService(mongo, transactions, pages), pdf.length,
                new ExtractionMessageAuditRepository(mongo));
        reader = new CommittedChunkReader(mongo, chunker);
        assertThrows(IllegalStateException.class, () -> reader.read(source, operation));
        assertTrue(processor.process(attempt));
    }

}

abstract class CommittedExtractionFixture extends PdfExtractionFixture {
    @BeforeEach void extract() throws Exception {
        byte[] pdf;
        try (var input = getClass().getResourceAsStream("/upload-r1.pdf")) {
            assertNotNull(input);
            pdf = input.readAllBytes();
        }
        extractPdf(pdf);
    }
}

class CommittedChunkReaderIntegrationTest extends CommittedExtractionFixture {
    @Test void rebuildsSameChunksWithoutPromotingDocument() {
        var chunks = reader.read(source, operation);
        assertEquals(chunks, new CommittedChunkReader(new MongoTemplate(factory), chunker).read(source, operation));
        assertEquals(1, chunks.size());
        assertEquals(source, chunks.getFirst().source());
        assertEquals(1, chunks.getFirst().pageFrom());
        assertTrue(chunks.getFirst().text().contains("R1 authorized upload fixture"));
        var row = mongo.getCollection("documents").find(new Document("_id", id)).first();
        assertEquals("PROCESSING", row.getString("status"));
        assertFalse(row.containsKey("activeGeneration"));
    }

    @Test void rejectsStaleOrUnauthorizedSourceAndDeletion() {
        assertThrows(IllegalStateException.class, () -> reader.read(source, "obsolete"));
        assertThrows(IllegalStateException.class, () -> reader.read(new ChunkSource("other", "course", id, 1), operation));
        assertThrows(IllegalStateException.class, () -> reader.read(new ChunkSource(tenant, "other", id, 1), operation));
        assertThrows(IllegalStateException.class, () -> reader.read(new ChunkSource(tenant, "course", id, 2), operation));
        mongo.getCollection("documents").updateOne(new Document("_id", id),
                new Document("$set", new Document("status", "DELETING")));
        assertThrows(IllegalStateException.class, () -> reader.read(source, operation));
    }

    @Test void rejectsMixedPageGeneration() {
        mongo.getCollection("extracted_pages").updateOne(new Document("documentId", id),
                new Document("$set", new Document("extractionOperationId", "other")));
        assertThrows(IllegalStateException.class, () -> reader.read(source, operation));
    }

    @Test void requiresVerifiedAudit() {
        mongo.getCollection("extraction_message_audit").deleteOne(new Document("documentId", id));
        assertThrows(IllegalStateException.class, () -> reader.read(source, operation));
    }
}
