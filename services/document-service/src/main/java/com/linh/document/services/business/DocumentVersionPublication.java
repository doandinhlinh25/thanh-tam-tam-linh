package com.linh.document.services.business;

import com.linh.document.entity.Documents;
import com.linh.document.services.queue.impl.IngestionIntentPublisher;
import java.time.Instant;
import java.util.Date;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Publishes new content versions through the existing durable D03 claims and reconciliation. */
@Component
@EnableScheduling
@ConditionalOnProperty(name = "document.versions.enabled", havingValue = "true")
public class DocumentVersionPublication {
    private final MongoTemplate mongo;
    private final DocumentOperationsService operations;
    private final IngestionIntentPublisher publisher;
    private final long leaseMillis;

    public DocumentVersionPublication(MongoTemplate mongo, DocumentOperationsService operations,
            IngestionIntentPublisher publisher,
            @Value("${document.publication.lease-ms:60000}") long leaseMillis) {
        if (leaseMillis <= 0) throw new IllegalArgumentException("Invalid publication lease");
        this.mongo = mongo; this.operations = operations; this.publisher = publisher; this.leaseMillis = leaseMillis;
    }

    @Scheduled(fixedDelayString = "${document.versions.publication-ms:3000}")
    public void dispatch() {
        var query = Query.query(Criteria.where("state").is("ACCEPTED").and("publicationState").is("PENDING")
                .and("publicationNextAt").lte(new Date())).with(Sort.by("publicationNextAt", "_id")).limit(25);
        for (var operation : mongo.find(query, Document.class, DocumentVersionService.OPERATIONS)) {
            try {
                var identity = Query.query(Criteria.where("_id").is(operation.getString("documentId"))
                        .and("tenantId").is(operation.getString("tenantId"))
                        .and("courseId").is(operation.getString("courseId"))
                        .and("documentVersion").is(operation.getInteger("acceptedVersion")));
                var document = mongo.findOne(identity, Documents.class);
                if (document == null) { mark(operation, "SUPERSEDED"); continue; }
                // The existing publisher never replays an uncertain claim. Only reconciliation can resolve it.
                if (publisher.publish(document, leaseMillis)) {
                    operations.retryTransaction(() -> {
                        var current = mongo.findOne(identity, Documents.class);
                        if (current == null) { mark(operation, "SUPERSEDED"); return null; }
                        if ("UPLOADED".equals(current.status())) {
                            var root = Query.query(Criteria.where("_id").is(current.documentId()).and("tenantId").is(current.tenantId())
                                    .and("documentVersion").is(current.documentVersion()).and("status").is("UPLOADED"));
                            var job = Query.query(Criteria.where("_id").is(operation.getString("jobId"))
                                    .and("tenantId").is(current.tenantId()).and("documentId").is(current.documentId())
                                    .and("documentVersion").is(current.documentVersion()).and("ingestionAuthority").is("D03")
                                    .and("status").is("UPLOADED"));
                            if (mongo.updateFirst(root, new Update().set("status", "QUEUED").currentDate("updatedAt"), "documents").getModifiedCount() != 1
                                    || mongo.updateFirst(job, new Update().set("status", "QUEUED").currentDate("updatedAt"), "ingestion_jobs").getModifiedCount() != 1) {
                                throw new IllegalStateException("Version publication lifecycle changed");
                            }
                        }
                        mark(operation, "CONFIRMED"); return null;
                    });
                } else defer(operation);
            } catch (RuntimeException error) {
                // No credentials, source keys or exception messages enter logs or browser receipts.
                defer(operation);
            }
        }
    }

    private Query operationIdentity(Document operation) {
        return Query.query(Criteria.where("_id").is(operation.getString("_id"))
                .and("tenantId").is(operation.getString("tenantId"))
                .and("acceptedVersion").is(operation.getInteger("acceptedVersion"))
                .and("state").is("ACCEPTED").and("publicationState").is("PENDING"));
    }

    private void mark(Document operation, String state) {
        mongo.updateFirst(operationIdentity(operation), new Update().set("publicationState", state), DocumentVersionService.OPERATIONS);
    }

    private void defer(Document operation) {
        mongo.updateFirst(operationIdentity(operation), new Update().set("publicationNextAt", Date.from(Instant.now().plusSeconds(30))),
                DocumentVersionService.OPERATIONS);
    }
}
