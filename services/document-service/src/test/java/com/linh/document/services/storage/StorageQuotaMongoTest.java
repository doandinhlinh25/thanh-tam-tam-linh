package com.linh.document.services.storage;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.linh.document.exception.DocumentException;
import java.net.URI;
import java.util.*;
import java.util.concurrent.*;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.springframework.data.mongodb.core.*;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.query.*;
import org.springframework.transaction.support.TransactionTemplate;

class StorageQuotaMongoTest {
    static SimpleMongoClientDatabaseFactory factory;
    static MongoTemplate mongo;
    StorageQuotaService quota;
    StoragePolicyGateway policy;
    String tenant;
    @BeforeAll static void connect() {
        String uri = System.getenv("DOCUMENT_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null, "Native isolated Mongo required");
        var parsed = URI.create(uri);
        assertTrue(Set.of("127.0.0.1", "localhost").contains(parsed.getHost())); assertEquals("/document_sandbox", parsed.getPath());
        factory = new SimpleMongoClientDatabaseFactory(uri); mongo = new MongoTemplate(factory);
    }
    @BeforeEach void setup() {
        tenant = UUID.randomUUID().toString().replace("-", "").substring(0, 24);
        policy = mock(StoragePolicyGateway.class); when(policy.limit(tenant)).thenReturn(100L);
        quota = new StorageQuotaService(mongo, new TransactionTemplate(new MongoTransactionManager(factory)), policy, true);
        mongo.insert(new Document("_id", "tenant:" + tenant).append("initialized", true).append("usedBytes", 0L).append("reservedBytes", 0L)
                .append("allocatedBytes", 0L).append("fileCount", 0L), StorageQuotaService.ACCOUNTS);
    }
    @AfterEach void cleanup() {
        mongo.remove(Query.query(Criteria.where("tenantId").is(tenant)), StorageQuotaService.ENTRIES);
        mongo.remove(Query.query(Criteria.where("_id").is("tenant:" + tenant)), StorageQuotaService.ACCOUNTS);
    }
    @AfterAll static void close() throws Exception { if (factory != null) factory.destroy(); }
    @Test void sharedReservationCommitAndReleaseAreIdempotent() {
        quota.reserve(tenant, "course", "one", 60); quota.reserve(tenant, "course", "one", 60);
        assertEquals(60L, quota.summary(tenant).get("reservedBytes"));
        quota.commit(tenant, "course", "one"); quota.commit(tenant, "course", "one");
        quota.reserve(tenant, "personal", "two", 40);
        assertEquals(100L, quota.summary(tenant).get("allocatedBytes"));
        assertEquals("STORAGE_QUOTA_EXCEEDED", assertThrows(DocumentException.class, () -> quota.reserve(tenant, "personal", "three", 1)).code());
        quota.release(tenant, "course", "one"); quota.release(tenant, "course", "one");
        assertEquals(40L, quota.summary(tenant).get("allocatedBytes"));
        assertEquals(0L, quota.summary(tenant).get("usedBytes"));
        quota.reserve(tenant, "course", "one", 60);
        assertEquals(100L, quota.summary(tenant).get("allocatedBytes"));
    }
    @Test void concurrentUploadsCannotExceedLimit() throws Exception {
        try (var workers = Executors.newFixedThreadPool(8)) {
            var tasks = new ArrayList<Future<Boolean>>();
            for (int i = 0; i < 8; i++) {
                String id = "parallel-" + i;
                tasks.add(workers.submit(() -> { try { quota.reserve(tenant, "course", id, 60); return true; } catch (DocumentException e) { return false; } }));
            }
            int accepted = 0; for (var task : tasks) if (task.get(20, TimeUnit.SECONDS)) accepted++;
            assertEquals(1, accepted); assertEquals(60L, quota.summary(tenant).get("allocatedBytes"));
        }
    }
    @Test void loweringLimitBlocksNewAllocationsButPermitsRelease() {
        quota.reserve(tenant, "course", "one", 60); quota.commit(tenant, "course", "one");
        when(policy.limit(tenant)).thenReturn(30L);
        assertEquals(true, quota.summary(tenant).get("overQuota"));
        assertEquals(0L, quota.summary(tenant).get("remainingBytes"));
        assertThrows(DocumentException.class, () -> quota.reserve(tenant, "personal", "two", 1));
        quota.release(tenant, "course", "one"); assertEquals(0L, quota.summary(tenant).get("allocatedBytes"));
    }
    @Test void missingMigrationAndCrossTenantMutationFailClosed() {
        assertThrows(DocumentException.class, () -> quota.reserve("f".repeat(24), "personal", "one", 1));
        quota.reserve(tenant, "course", "one", 10);
        assertThrows(DocumentException.class, () -> quota.release("f".repeat(24), "course", "one"));
        assertThrows(DocumentException.class, () -> quota.reserve(tenant, "course", "one", 11));
        assertEquals(10L, quota.summary(tenant).get("allocatedBytes"));
    }
    @Test void inconsistentAccountCannotGrantUnaccountedStorage() {
        mongo.updateFirst(Query.query(Criteria.where("_id").is("tenant:" + tenant)), new Update().set("allocatedBytes", -1L), StorageQuotaService.ACCOUNTS);
        assertEquals("STORAGE_ACCOUNT_NOT_READY", assertThrows(DocumentException.class, () -> quota.reserve(tenant, "course", "one", 1)).code());
    }
}
