package com.linh.document.services.extraction.impl;

import com.linh.document.constants.DocumentContract;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractedPagesRepository;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.services.chunking.ChunkSource;
import com.linh.document.services.chunking.ChunkingService;
import com.linh.document.services.chunking.DocumentChunk;
import com.linh.document.services.extraction.ExtractedPage;
import com.linh.document.utils.IngestionJobIds;
import com.mongodb.client.ClientSession;
import com.mongodb.client.MongoDatabase;
import java.util.ArrayList;
import java.util.List;
import org.bson.Document;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.stereotype.Service;

/** Reads one committed course extraction for indexing. Never acknowledges Redis or activates a generation. */
@Service
@ConditionalOnProperty(name = "document.chunking.enabled", havingValue = "true")
public final class CommittedChunkReader {
    private final MongoTemplate mongo;
    private final ChunkingService chunker;

    /** Uses the Document database and the configured D04 tokenizer. */
    public CommittedChunkReader(MongoTemplate mongo, ChunkingService chunker) {
        this.mongo = mongo;
        this.chunker = chunker;
    }

    /**
     * Rebuilds deterministic chunks after a worker restart without repeating extraction.
     * @param source expected course and document version
     * @param operationId expected committed extraction reservation
     * @return ordered chunks for this snapshot only, requiring revalidation before activation
     * @throws IllegalStateException when evidence is incomplete or stale
     */
    public List<DocumentChunk> read(ChunkSource source, String operationId) {
        if (source == null || operationId == null || operationId.isBlank()) {
            throw new IllegalArgumentException("Extraction identity required");
        }
        return ConsistentSnapshot.read(mongo, (db, session) -> read(db, session, source, operationId));
    }

    List<DocumentChunk> read(MongoDatabase db, ClientSession session, ChunkSource source, String operationId) {
        var pages = load(db, session, source, operationId);
        List<DocumentChunk> chunks = chunker.chunk(source, pages);
        if (chunks.isEmpty()) throw new IllegalArgumentException("No indexable text");
        return List.copyOf(chunks);
    }

    static int requireCommitted(MongoDatabase db, ClientSession session, ChunkSource source, String operation) {
        String job = IngestionJobIds.forIdentity(source.documentId(), source.documentVersion());
        Document scope = new Document("tenantId", source.tenantId()).append("documentId", source.documentId())
                .append("documentVersion", source.documentVersion());
        Document identity = new Document(scope).append("_id", job).append("attemptToken", operation);
        Document attempt = db.getCollection(ExtractionAttemptsRepository.COLLECTION).find(session,
                new Document(identity).append("registration", "D03_REGISTERED").append("state", "EXTRACTED")
                        .append("commitPhase", "COMMITTED").append("reservationId", operation)
                        .append("commitOperationId", operation).append("extractionOperationId", operation)).first();
        if (attempt == null || !(attempt.get("extractionPageCount") instanceof Integer count) || count < 1
                || !(attempt.get("ownerId") instanceof String owner) || owner.isBlank()
                || !(attempt.get("fencingToken") instanceof Number fence) || fence.longValue() < 1
                || !(attempt.get("reservationSource") instanceof Document origin)) {
            throw new IllegalStateException("Missing committed extraction");
        }
        Document document = new Document("_id", source.documentId()).append("tenantId", source.tenantId())
                .append("courseId", source.courseId()).append("accessScope", DocumentContract.COURSE_SCOPE)
                .append("documentVersion", source.documentVersion()).append("status", "PROCESSING")
                .append("pageCount", count);
        Document jobGuard = new Document(identity).append("ownerId", owner).append("fencingToken", fence)
                .append("status", "PROCESSING").append("ingestionAuthority", "D03");
        Document audit = new Document(scope).append("_id", origin).append("jobId", job)
                .append("ownerId", owner).append("fencingToken", fence).append("reservationId", operation)
                .append("decision", "EXTRACTION_COMMITTED").append("verification", "VERIFIED");
        if (db.getCollection(DocumentsRepository.DOCUMENTS).find(session, document).first() == null
                || db.getCollection(DocumentsRepository.JOBS).find(session, jobGuard).first() == null
                || db.getCollection("extraction_message_audit").find(session, audit).first() == null) {
            throw new IllegalStateException("Extraction no longer eligible");
        }
        return count;
    }

    private List<ExtractedPage> load(MongoDatabase db, ClientSession session, ChunkSource source, String operation) {
        int count = requireCommitted(db, session, source, operation);
        String job = IngestionJobIds.forIdentity(source.documentId(), source.documentVersion());
        Document scope = new Document("tenantId", source.tenantId()).append("documentId", source.documentId())
                .append("documentVersion", source.documentVersion());
        List<ExtractedPage> pages = new ArrayList<>();
        for (Document page : db.getCollection(ExtractedPagesRepository.COLLECTION).find(session, scope)
                .sort(new Document("pageNumber", 1))) {
            if (pages.size() >= count || !job.equals(page.get("jobId"))
                    || !operation.equals(page.get("extractionOperationId"))) {
                throw new IllegalStateException("Mixed extraction pages");
            }
            pages.add(new ExtractedPage(page.getInteger("pageNumber"), page.getString("extractedText")));
        }
        if (pages.size() != count) throw new IllegalStateException("Incomplete extraction");
        return pages;
    }
}
