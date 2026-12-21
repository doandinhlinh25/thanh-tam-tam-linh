package com.linh.document.services.storage;

import com.linh.document.exception.DocumentException;
import java.util.*;
import java.util.function.Supplier;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** Original-source bytes only, shared by course and private libraries. Never refund an uncertain S3 write. */
@Service
public class StorageQuotaService {
    public static final String ACCOUNTS = "storage_accounts", ENTRIES = "storage_entries";
    private final MongoTemplate mongo;
    private final TransactionTemplate transactions;
    private final StoragePolicyGateway policy;
    private final boolean enabled;
    public StorageQuotaService(MongoTemplate mongo, TransactionTemplate transactions, StoragePolicyGateway policy,
            @Value("${document.storage.enabled:false}") boolean enabled) {
        this.mongo = mongo; this.transactions = transactions; this.policy = policy; this.enabled = enabled;
    }
    public boolean enabled() { return enabled; }
    private Document account(String tenant) {
        var row = mongo.findById("tenant:" + tenant, Document.class, ACCOUNTS);
        if (row == null || !Boolean.TRUE.equals(row.get("initialized")))
            throw error(HttpStatus.SERVICE_UNAVAILABLE, "STORAGE_ACCOUNT_NOT_READY", "Cần đối soát dung lượng trước khi bật upload");
        for (String field : List.of("usedBytes", "reservedBytes", "allocatedBytes", "fileCount")) {
            Object value = row.get(field);
            if (!(value instanceof Integer || value instanceof Long) || ((Number) value).longValue() < 0 || ((Number) value).longValue() > 9007199254740991L)
                throw error(HttpStatus.SERVICE_UNAVAILABLE, "STORAGE_ACCOUNT_NOT_READY", "Sổ dung lượng cần đối soát");
        }
        if (((Number) row.get("usedBytes")).longValue() + ((Number) row.get("reservedBytes")).longValue() != ((Number) row.get("allocatedBytes")).longValue())
            throw error(HttpStatus.SERVICE_UNAVAILABLE, "STORAGE_ACCOUNT_NOT_READY", "Sổ dung lượng không khớp");
        return row;
    }
    private static String key(String scope, String id) { return scope + ":" + id; }
    public void reserve(String tenant, String scope, String id, long bytes) {
        if (!enabled) return;
        if (bytes < 1 || !Set.of("course", "personal").contains(scope)) throw new IllegalArgumentException("Invalid storage reservation");
        long limit = policy.limit(tenant);
        tx(() -> {
            var current = account(tenant);
            var entry = mongo.findById(key(scope, id), Document.class, ENTRIES);
            if (entry != null) {
                if (!tenant.equals(entry.getString("tenantId")) || ((Number) entry.get("bytes")).longValue() != bytes)
                    throw error(HttpStatus.CONFLICT, "STORAGE_RESERVATION_CONFLICT", "Dung lượng không khớp tài liệu");
                if (!"released".equals(entry.getString("state"))) return true;
            }
            long allocated = ((Number) current.get("allocatedBytes")).longValue();
            if (allocated > limit || bytes > limit - allocated)
                throw error(HttpStatus.CONFLICT, "STORAGE_QUOTA_EXCEEDED", "Tenant đã đạt hạn mức dung lượng");
            mongo.updateFirst(Query.query(Criteria.where("_id").is("tenant:" + tenant)),
                    new Update().inc("allocatedBytes", bytes).inc("reservedBytes", bytes).inc("fileCount", 1L).set("updatedAt", new Date()), ACCOUNTS);
            var value = new Document("_id", key(scope, id)).append("tenantId", tenant).append("scope", scope).append("documentId", id)
                    .append("bytes", bytes).append("state", "reserved").append("updatedAt", new Date());
            mongo.save(value, ENTRIES); return true;
        });
    }
    public void commit(String tenant, String scope, String id) { change(tenant, scope, id, false); }
    public void release(String tenant, String scope, String id) { change(tenant, scope, id, true); }
    /** Inside the deletion transaction, after both source prefixes have been confirmed empty. */
    public void releaseDeletedCourse(String tenant, String id) {
        var entry = mongo.findById(key("course", id), Document.class, ENTRIES);
        if (entry == null) return; // Uncharged legacy document.
        if (!tenant.equals(entry.get("tenantId")) || !"course".equals(entry.get("scope"))
                || !id.equals(entry.get("documentId"))) throw new IllegalStateException("Ledger identity mismatch");
        String state = entry.getString("state");
        if ("released".equals(state)) return;
        if (!enabled || !Set.of("reserved", "committed").contains(state)
                || !(entry.get("bytes") instanceof Long || entry.get("bytes") instanceof Integer))
            throw new IllegalStateException("Ledger unavailable");
        var row = account(tenant);
        long bytes = ((Number) entry.get("bytes")).longValue();
        String field = "reserved".equals(state) ? "reservedBytes" : "usedBytes";
        if (bytes <= 0 || ((Number) row.get(field)).longValue() < bytes || ((Number) row.get("fileCount")).longValue() < 1)
            throw new IllegalStateException("Ledger requires reconciliation");
        release(tenant, "course", id);
    }

    private void change(String tenant, String scope, String id, boolean release) {
        if (!enabled) return;
        tx(() -> {
            account(tenant);
            var entry = mongo.findById(key(scope, id), Document.class, ENTRIES);
            if (entry == null && release) return true; // a rejected upload never reserved bytes
            if (entry == null || !tenant.equals(entry.getString("tenantId")))
                throw error(HttpStatus.SERVICE_UNAVAILABLE, "STORAGE_ACCOUNT_NOT_READY", "Thiếu bản ghi dung lượng tài liệu");
            String state = entry.getString("state");
            if ("released".equals(state) || (!release && "committed".equals(state))) return true;
            long bytes = ((Number) entry.get("bytes")).longValue();
            var update = new Update().set("updatedAt", new Date());
            if (release) update.inc("allocatedBytes", -bytes).inc("fileCount", -1L)
                    .inc("reserved".equals(state) ? "reservedBytes" : "usedBytes", -bytes);
            else update.inc("reservedBytes", -bytes).inc("usedBytes", bytes);
            mongo.updateFirst(Query.query(Criteria.where("_id").is("tenant:" + tenant)), update, ACCOUNTS);
            mongo.updateFirst(Query.query(Criteria.where("_id").is(key(scope, id)).and("tenantId").is(tenant)),
                    new Update().set("state", release ? "released" : "committed").set("updatedAt", new Date()), ENTRIES);
            return true;
        });
    }
    public Map<String, Object> summary(String tenant) {
        if (!enabled) throw error(HttpStatus.FORBIDDEN, "FEATURE_DISABLED", "Quota dung lượng chưa bật");
        long limit = policy.limit(tenant);
        var row = account(tenant);
        long allocated = ((Number) row.get("allocatedBytes")).longValue();
        return Map.of("tenantId", tenant, "limitBytes", limit, "usedBytes", row.get("usedBytes"), "reservedBytes", row.get("reservedBytes"),
                "allocatedBytes", allocated, "remainingBytes", Math.max(0, limit - allocated), "overQuota", allocated > limit,
                "fileCount", row.get("fileCount"), "accountingScope", "original_source_files", "asOf", java.time.Instant.now().toString());
    }
    private <T> T tx(Supplier<T> operation) {
        for (int attempt = 0; attempt < 5; attempt++) {
            try { return transactions.execute(status -> operation.get()); }
            catch (RuntimeException e) {
                if (e instanceof DocumentException) throw e;
                boolean retry = false;
                for (Throwable cause = e; cause != null; cause = cause.getCause())
                    if (cause instanceof com.mongodb.MongoException m &&
                            (m.hasErrorLabel("TransientTransactionError") || m.hasErrorLabel("UnknownTransactionCommitResult"))) retry = true;
                if (!retry || attempt == 4) throw error(HttpStatus.SERVICE_UNAVAILABLE, "STORAGE_ACCOUNT_UNAVAILABLE", "Chưa cập nhật được sổ dung lượng");
            }
        }
        throw new IllegalStateException("Unreachable transaction retry");
    }
    private static DocumentException error(HttpStatus status, String code, String message) { return new DocumentException(status, code, message); }
}
