package com.linh.document.configuration;

import static org.junit.jupiter.api.Assertions.*;
import com.mongodb.ConnectionString;
import com.mongodb.MongoClientSettings;
import com.mongodb.client.MongoClients;
import com.mongodb.event.CommandListener;
import com.mongodb.event.CommandStartedEvent;
import java.net.URI;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import org.bson.BsonDocument;
import org.bson.Document;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;

/** Quan sát write concern thực tế tại commit transaction MongoDB sandbox. */
class MongoPersistenceConfigurationTest {
    @Test void registrationReservationAndExtractionCommitUseMajorityAtBoundary() throws Exception {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null, "dedicated MongoDB fixture required");
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        assertEquals("/d03_pages_fixture", URI.create(uri).getPath());
        var commands = new java.util.concurrent.CopyOnWriteArrayList<BsonDocument>();
        CommandListener listener = new CommandListener() {
            @Override public void commandStarted(CommandStartedEvent event) {
                if ("commitTransaction".equals(event.getCommandName())) commands.add(event.getCommand().clone());
            }
        };
        MongoClientSettings settings = MongoClientSettings.builder().applyConnectionString(new ConnectionString(uri))
                .addCommandListener(listener).build();
        try (var client = MongoClients.create(settings)) {
            var factory = new SimpleMongoClientDatabaseFactory(client, "d03_pages_fixture");
            var config = new MongoPersistenceConfiguration();
            var transactions = config.documentTransactions(config.documentTransactionManager(factory));
            var mongo = new MongoTemplate(factory);
            var documents = new com.linh.document.repository.DocumentsRepository(mongo, transactions);
            var pages = new com.linh.document.repository.ExtractedPagesRepository(mongo);
            pages.initializeIndexes();
            var reservations = new com.linh.document.services.extraction.impl.ExtractionReservationService(mongo, transactions);
            var commits = new com.linh.document.services.extraction.impl.ExtractionCommitService(mongo, transactions, pages);
            String id = UUID.randomUUID().toString();
            String tenant = "v327-" + UUID.randomUUID();
            var input = new com.linh.document.entity.Documents(id, tenant, "course", "user", "key", "test.pdf", 42,
                    "a".repeat(64), "synthetic", "COURSE", "UPLOADED", 1, null, null, null, null);
            var saved = documents.createIfAbsent(input);
            assertNotNull(saved);
            documents.markQueued(saved);
            String job = com.linh.document.utils.IngestionJobIds.forDocument(saved);
            assertTrue(reservations.reserveWithSource(tenant, id, 1, job, "worker", "token-" + id,
                    60000, 5000, 5, "document-ingestion", "group-" + id, "1-0").isPresent());
            assertTrue(reservations.prepareCommit(tenant, id, 1, job, "worker", "token-" + id, 1));
            commits.commitSourceBound(tenant, id, 1, job, "token-" + id, "worker", 1,
                    java.util.List.of(new com.linh.document.services.extraction.ExtractedPage(1, "synthetic")));
            assertEquals(5, commands.size());
            assertTrue(commands.stream().allMatch(command -> "majority".equals(
                    command.getDocument("writeConcern").getString("w").getValue())));
            assertEquals("EXTRACTED", mongo.getCollection("extraction_message_attempts")
                    .find(new Document("_id", job)).first().getString("state"));
            assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        }
    }

    @Test void transactionCommitUsesMajorityWriteConcern() throws Exception {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null, "dedicated MongoDB fixture required");
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        assertEquals("/d03_pages_fixture", URI.create(uri).getPath());
        AtomicReference<BsonDocument> commit = new AtomicReference<>();
        CommandListener listener = new CommandListener() {
            @Override public void commandStarted(CommandStartedEvent event) {
                if ("commitTransaction".equals(event.getCommandName())) commit.set(event.getCommand().clone());
            }
        };
        MongoClientSettings settings = MongoClientSettings.builder().applyConnectionString(new ConnectionString(uri))
                .addCommandListener(listener).build();
        try (var client = MongoClients.create(settings)) {
            var factory = new SimpleMongoClientDatabaseFactory(client, "d03_pages_fixture");
            var configuration = new MongoPersistenceConfiguration();
            var transactions = configuration.documentTransactions(configuration.documentTransactionManager(factory));
            var mongo = new MongoTemplate(factory);
            String id = UUID.randomUUID().toString();
            transactions.executeWithoutResult(status -> mongo.getCollection("d03_transaction_probe")
                    .insertOne(new Document("_id", id)));
            assertNotNull(commit.get());
            assertEquals("majority", commit.get().getDocument("writeConcern").getString("w").getValue());
            assertNotNull(commit.get().get("lsid"));
            assertEquals(1, mongo.getCollection("d03_transaction_probe").countDocuments(new Document("_id", id)));
        }
    }
}
