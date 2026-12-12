package com.linh.document.repository;

import com.linh.document.utils.IngestionJobIds;
import org.bson.Document;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Classifies durable job authority and locks its job record during allocation. */
@Repository
public class IngestionAuthorityRepository {
    private static final String D03 = "D03";
    private static final String LEGACY = "VERIFIED_LEGACY";
    private static final String LEGACY_SOURCE = "VERIFIED_PRE_CUTOVER_RECORD";
    private final MongoTemplate mongo;

    /**
     * @param mongo MongoDB template bound to the Document database
     */
    public IngestionAuthorityRepository(MongoTemplate mongo) {
        this.mongo = mongo;
    }

    /** Authority determined solely from durable identity and provenance. */
    public enum Authority { D03, VERIFIED_LEGACY, UNKNOWN }

    /**
     * Checks durable provenance and writes the common job guard in the caller's transaction.
     * This method does not grant an attempt or create provenance.
     * @param tenant tenant identifier
     * @param document document identifier
     * @param version document version
     * @param job canonical logical job identifier
     * @return guarded authority, or UNKNOWN when the evidence is incomplete or inconsistent
     */
    public Authority guard(String tenant, String document, int version, String job) {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("Authority guard requires a transaction");
        }
        if (tenant == null || tenant.isBlank() || document == null || document.isBlank() || version <= 0
                || job == null || !job.equals(IngestionJobIds.forIdentity(document, version))) return Authority.UNKNOWN;
        Document identity = new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", version);
        Document current = mongo.getCollection(DocumentsRepository.JOBS).find(identity).first();
        if (current == null || !mongo.exists(Query.query(Criteria.where("_id").is(document)
                .and("tenantId").is(tenant).and("documentVersion").is(version)), DocumentsRepository.DOCUMENTS)) {
            return Authority.UNKNOWN;
        }
        Document ledger = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                .find(new Document("_id", job)).first();
        String marker = current.getString("ingestionAuthority");
        Authority authority = Authority.UNKNOWN;
        if (ledger != null && (marker == null || D03.equals(marker))
                && tenant.equals(ledger.getString("tenantId")) && document.equals(ledger.getString("documentId"))
                && Integer.valueOf(version).equals(ledger.getInteger("documentVersion"))
                && "D03_REGISTERED".equals(ledger.getString("registration"))) {
            authority = Authority.D03;
        } else if (ledger == null && LEGACY.equals(marker) && validLegacy(current.get("legacyProvenance", Document.class),
                tenant, document, version, job)) {
            authority = Authority.VERIFIED_LEGACY;
        }
        if (authority == Authority.UNKNOWN) return authority;
        Criteria guard = Criteria.where("_id").is(job).and("tenantId").is(tenant).and("documentId").is(document)
                .and("documentVersion").is(version);
        guard = marker == null ? guard.and("ingestionAuthority").exists(false) : guard.and("ingestionAuthority").is(marker);
        if (authority == Authority.VERIFIED_LEGACY) {
            guard = guard.and("legacyProvenance").is(current.get("legacyProvenance"));
        }
        if (mongo.updateFirst(Query.query(guard), new Update().inc("authorityRevision", 1),
                DocumentsRepository.JOBS).getMatchedCount() != 1) return Authority.UNKNOWN;
        return authority;
    }

    private boolean validLegacy(Document provenance, String tenant, String document, int version, String job) {
        if (provenance == null) return false;
        String record = provenance.getString("recordId");
        String verifier = provenance.getString("verifiedBy");
        return LEGACY_SOURCE.equals(provenance.getString("source")) && tenant.equals(provenance.getString("tenantId"))
                && document.equals(provenance.getString("documentId")) && Integer.valueOf(version).equals(provenance.getInteger("documentVersion"))
                && job.equals(provenance.getString("jobId")) && record != null && !record.isBlank()
                && verifier != null && !verifier.isBlank() && provenance.getDate("verifiedAt") != null;
    }
}
