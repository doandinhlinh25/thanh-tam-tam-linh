package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.controller.VectorSearchController;
import com.linh.document.services.authorization.AuthorizedActor;
import com.linh.document.services.embedding.EmbeddingProfile;
import com.linh.document.utils.IngestionJobIds;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class CourseVectorSearchIntegrationTest extends CommittedExtractionFixture {
    private static final String TOKEN = "test-only-local-document-service-credential";
    private static final String PROOF = "ad1_" + "A".repeat(43);
    private final AtomicInteger checks = new AtomicInteger();
    private static final String STATUS = "/internal/v1/documents/index-status";
    private boolean offline;
    private boolean revoke;

    @Test void probeRequiresServiceAndLivePublishedProfile() throws Exception {
        var get = org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(STATUS);
        mvc.perform(get).andExpect(status().isUnauthorized());
        get.header("Authorization", "Bearer " + TOKEN);
        mvc.perform(get).andExpect(status().isOk()).andExpect(jsonPath("$.ready").value(true))
                .andExpect(jsonPath("$.indexVersion").value("idx"))
                .andExpect(jsonPath("$.embeddingModelVersion").value("demo@r1"))
                .andExpect(jsonPath("$.dimension").value(2)).andExpect(jsonPath("$.aclBeforeTopK").value(true));
        offline = true;
        mvc.perform(get).andExpect(jsonPath("$.ready").value(false));
        offline = false;
        mongo.getCollection("documents").updateOne(new Document("_id", id),
                new Document("$set", new Document("activeVectorIndex.indexVersion", "other")));
        mvc.perform(get).andExpect(jsonPath("$.ready").value(false));
        assertEquals(0, checks.get());
    }
    private boolean delete;
    private MockMvc mvc;
    private Document request;

    private final List<String> inputs = new java.util.ArrayList<>();
    private VersionedEmbeddingWorker worker;

    @BeforeEach void publish() {
        var store = new VersionedVectorStore(mongo);
        store.initializeIndexes();
        worker = new VersionedEmbeddingWorker(reader, store,
                (profile, texts) -> {
                    if (offline) throw new IllegalStateException();
                    inputs.addAll(texts);
                    return List.of(texts.getFirst().equals("question") ? new double[]{1, 0} : new double[]{0, 1});
                },
                new EmbeddingProfile("demo", "r1", "idx", 2, 2));
        var original = reader.read(source, operation).getFirst().text();
        new IndexPublication(mongo, worker).processNext(IngestionJobIds.forIdentity(id, 1));
        assertEquals(List.of(original), inputs);
        var service = new CourseVectorSearch(mongo, worker, (tenantId, courseId, proof) -> {
            assertEquals(PROOF, proof);
            boolean release = checks.incrementAndGet() == 2;
            if (release && delete) mongo.getCollection("documents").updateOne(new Document("_id", id),
                    new Document("$set", new Document("status", "DELETING")));
            return new AuthorizedActor(release && revoke ? "other" : "actor", tenant, "course",
                    Instant.now().plusSeconds(60), Instant.now());
        });
        mvc = MockMvcBuilders.standaloneSetup(new VectorSearchController(service, TOKEN)).build();
        request = new Document("requestId", "req").append("tenantId", tenant).append("courseId", "course")
                .append("actorUserId", "actor").append("query", "question").append("scope", "course_only")
                .append("action", "chat:ask").append("candidateK", 1);
    }

    @Test void instructionOnlyAppliesToQueries() throws Exception {
        mvc.perform(call()).andExpect(status().isOk());
        assertEquals("question", inputs.getLast());
        var service = new CourseVectorSearch(mongo, worker, (tenantId, courseId, proof) ->
                new AuthorizedActor("actor", tenant, "course", Instant.now().plusSeconds(60), Instant.now()),
                "Instruct: retrieve\\nQuery:");
        service.search(new CourseVectorSearch.Request("req", "course_only", tenant, "course", "actor",
                "chat:ask", "question", 1, "idx"), PROOF);
        assertEquals("Instruct: retrieve\nQuery: question", inputs.getLast());
    }

    private MockHttpServletRequestBuilder call() throws Exception {
        return post("/internal/v1/documents/vector-search").contentType("application/json")
                .header("Authorization", "Bearer " + TOKEN).header("X-Actor-Delegation", PROOF)
                .content(new ObjectMapper().writeValueAsBytes(request));
    }

    private void cloneSource(String suffix, String field, String value) {
        var doc = mongo.getCollection("documents").find(new Document("_id", id)).first();
        var row = mongo.getCollection(VersionedVectorStore.VECTORS).find(new Document("documentId", id)).first();
        doc.put("_id", id + suffix);
        doc.put("storageKey", id + suffix);
        doc.put("idempotencyKey", id + suffix);
        doc.put(field, value);
        var generation = doc.get("activeVectorIndex", Document.class);
        generation.put("documentId", id + suffix);
        generation.put("tenantId", doc.get("tenantId"));
        generation.put("courseId", doc.get("courseId"));
        mongo.getCollection("documents").insertOne(doc);
        row.remove("_id");
        row.putAll(generation);
        row.put("chunkId", "forbidden-" + suffix);
        row.get("payload", Document.class).put("vector", List.of(1.0, 0.0));
        mongo.getCollection(VersionedVectorStore.VECTORS).insertOne(row);
    }

    @Test void excludesHigherScoresBeforeTopK() throws Exception {
        cloneSource("restricted", "accessScope", "RESTRICTED");
        cloneSource("deleted", "status", "DELETING");
        cloneSource("tenant", "tenantId", "different");
        cloneSource("course", "courseId", "different");
        mvc.perform(call()).andExpect(status().isOk()).andExpect(jsonPath("$.data.candidates.length()").value(1))
                .andExpect(jsonPath("$.data.candidates[0].documentId").value(id))
                .andExpect(jsonPath("$.data.candidates[0].pageFrom").value(1))
                .andExpect(jsonPath("$.data.candidates[0].rank").value(1))
                .andExpect(jsonPath("$.data.candidates[0].evidenceId").doesNotExist());
        assertEquals(2, checks.get());
    }

    @Test void skipsOnlyTheDocumentsWithAnInconsistentIndex() throws Exception {
        cloneSource("missing", "accessScope", "COURSE");
        cloneSource("malformed", "accessScope", "COURSE");
        cloneSource("stale", "accessScope", "COURSE");
        var vectors = mongo.getCollection(VersionedVectorStore.VECTORS);
        vectors.deleteOne(new Document("documentId", id + "missing"));
        vectors.updateOne(new Document("documentId", id + "malformed"),
                new Document("$set", new Document("payload.vector", List.of(5.0, 0.0))));
        mongo.getCollection("documents").updateOne(new Document("_id", id + "stale"),
                new Document("$set", new Document("activeGeneration", "other")));
        request.put("candidateK", 10);
        mvc.perform(call()).andExpect(status().isOk()).andExpect(jsonPath("$.data.candidates.length()").value(1))
                .andExpect(jsonPath("$.data.candidates[0].documentId").value(id));
        vectors.deleteOne(new Document("documentId", id));
        mvc.perform(call()).andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.error.errorCode").value("RETRIEVAL_UNAVAILABLE"));
    }

    @Test void breaksEqualScoresByChunkBeforeDocument() throws Exception {
        cloneSource("later", "accessScope", "COURSE");
        mongo.getCollection(VersionedVectorStore.VECTORS).updateOne(new Document("documentId", id + "later"),
                new Document("$set", new Document("chunkId", "!first").append("payload.vector", List.of(0.0, 1.0))));
        mvc.perform(call()).andExpect(status().isOk()).andExpect(jsonPath("$.data.candidates[0].chunkId").value("!first"));
    }

    @Test void deniesRevokedActor() throws Exception {
        revoke = true;
        mvc.perform(call()).andExpect(status().isForbidden()).andExpect(jsonPath("$.error.errorCode").value("ACCESS_DENIED"));
    }

    @Test void rechecksAfterDeletion() throws Exception {
        delete = true;
        mvc.perform(call()).andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.data").doesNotExist());
    }

    @Test void rejectsStaleIndexAndInvalidRequests() throws Exception {
        mvc.perform(call().header("Authorization", "extra")).andExpect(status().isUnauthorized());
        mvc.perform(call().content(" ".repeat(65537))).andExpect(status().isBadRequest());
        request.put("candidateK", 101);
        mvc.perform(call()).andExpect(status().isBadRequest());
        request.put("candidateK", 1);
        request.put("expectedIndexVersion", null);
        mvc.perform(call()).andExpect(status().isBadRequest());
        assertEquals(0, checks.get());
        request.put("expectedIndexVersion", "obsolete");
        mvc.perform(call()).andExpect(status().isConflict()).andExpect(jsonPath("$.error.errorCode").value("INDEX_VERSION_MISMATCH"));
    }

    @Test void distinguishesNoAccessToDocumentsFromMissingVector() throws Exception {
        mongo.getCollection(VersionedVectorStore.VECTORS).deleteOne(new Document("documentId", id));
        mvc.perform(call()).andExpect(status().isServiceUnavailable());
        mongo.getCollection("documents").updateOne(new Document("_id", id),
                new Document("$set", new Document("status", "DELETED")));
        mvc.perform(call()).andExpect(status().isOk()).andExpect(jsonPath("$.data.candidates").isEmpty());
    }
}
