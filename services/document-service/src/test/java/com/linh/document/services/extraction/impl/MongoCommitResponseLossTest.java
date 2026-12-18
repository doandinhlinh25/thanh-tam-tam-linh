package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;

import com.linh.document.entity.Documents;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.utils.IngestionJobIds;
import com.mongodb.ReadConcern;
import java.io.EOFException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.bson.Document;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;

/** Network response-loss fixture using a loopback-only proxy and isolated MongoDB database. */
public class MongoCommitResponseLossTest {
    private static final int MAX_FRAME_BYTES = 64 * 1024 * 1024;
    private static final int HEADER_BYTES = 4;

    @Test void reservationCommitResponseLossDoesNotAllocateAnotherAttempt() throws Exception {
        String base = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        Assumptions.assumeTrue(base != null, "Dedicated MongoDB fixture required");
        URI parsed = URI.create(base);
        assertEquals("127.0.0.1", parsed.getHost());
        assertEquals("/d03_pages_fixture", parsed.getPath());
        String database = "d03_network_" + UUID.randomUUID().toString().replace("-", "");
        try (var proxy = new ResponseDroppingProxy(parsed.getPort())) {
            String uri = "mongodb://127.0.0.1:" + proxy.port() + "/" + database
                    + "?replicaSet=d03c01&directConnection=true&serverMonitoringMode=poll&serverSelectionTimeoutMS=5000";
            var factory = new SimpleMongoClientDatabaseFactory(uri);
            try {
                var mongo = new MongoTemplate(factory);
                var config = new com.linh.document.configuration.MongoPersistenceConfiguration();
                var transactions = config.documentTransactions(config.documentTransactionManager(factory));
                var documents = new DocumentsRepository(mongo, transactions);
                String document = UUID.randomUUID().toString();
                String tenant = "network-" + document;
                String job = IngestionJobIds.forIdentity(document, 1);
                String token = "reservation-" + document;
                Documents uploaded = documents.createIfAbsent(new Documents(document, tenant, "course", "user", document,
                        "synthetic.pdf", 10, "a".repeat(64), tenant + "/synthetic.pdf", "COURSE", "UPLOADED", 1, null, null, null, null));
                documents.markQueued(uploaded);
                var reservations = new ExtractionReservationService(mongo, transactions);
                proxy.arm();
                Document reservation = reservations.reserveWithSource(tenant, document, 1, job, "worker", token,
                        60000, 5000, 5, "document-ingestion", "network-" + document, "1-0").orElseThrow();
                assertTrue(proxy.dropped.await(10, TimeUnit.SECONDS), "commit response was not dropped");
                assertEquals(token, reservation.getString("reservationId"));
                assertEquals(1, reservation.getInteger("attemptCount"));
                Document durable = mongo.getCollection("extraction_message_attempts").withReadConcern(ReadConcern.MAJORITY)
                        .find(new Document("_id", job)).first();
                assertNotNull(durable);
                assertEquals(1, durable.getInteger("attemptCount"));
                assertEquals(1L, durable.getLong("fencingToken"));
                assertEquals(1, durable.getList("reservationHistory", Document.class).size());
                assertEquals(ExtractionReservationService.ReservationResolution.CURRENT,
                        reservations.reconcile(tenant, document, 1, job, "worker", token));
                assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
            } finally { factory.destroy(); }
        }
    }

    @Test void extractionCommitResponseLossReconcilesPersistedPages() throws Exception {
        String base = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        Assumptions.assumeTrue(base != null, "Dedicated MongoDB fixture required");
        URI parsed = URI.create(base);
        assertEquals("127.0.0.1", parsed.getHost());
        assertEquals("/d03_pages_fixture", parsed.getPath());
        String database = "d03_network_" + UUID.randomUUID().toString().replace("-", "");
        try (var proxy = new ResponseDroppingProxy(parsed.getPort())) {
            String uri = "mongodb://127.0.0.1:" + proxy.port() + "/" + database
                    + "?replicaSet=d03c01&directConnection=true&serverMonitoringMode=poll&serverSelectionTimeoutMS=5000";
            var factory = new SimpleMongoClientDatabaseFactory(uri);
            try {
                var mongo = new MongoTemplate(factory);
                var config = new com.linh.document.configuration.MongoPersistenceConfiguration();
                var transactions = config.documentTransactions(config.documentTransactionManager(factory));
                var documents = new DocumentsRepository(mongo, transactions);
                String document = UUID.randomUUID().toString();
                String tenant = "network-extraction-" + document;
                String job = IngestionJobIds.forIdentity(document, 1);
                String token = "reservation-" + document;
                String group = "network-" + document;
                String key = tenant + "/synthetic.pdf";
                byte[] content = "synthetic-not-a-pdf".getBytes(StandardCharsets.UTF_8);
                String checksum = java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(content));
                Documents uploaded = documents.createIfAbsent(new Documents(document, tenant, "course", "user", document,
                        "synthetic.pdf", content.length, checksum, key, "COURSE", "UPLOADED", 1, null, null, null, null));
                documents.markQueued(uploaded);
                var reservations = new ExtractionReservationService(mongo, transactions);
                Document reservation = reservations.reserveWithSource(tenant, document, 1, job, "worker", token,
                        60000, 5000, 5, "document-ingestion", group, "1-0").orElseThrow();
                var pages = new com.linh.document.repository.ExtractedPagesRepository(mongo);
                pages.initializeIndexes();
                var commits = org.mockito.Mockito.spy(new ExtractionCommitService(mongo, transactions, pages));
                org.mockito.Mockito.doAnswer(call -> { proxy.arm(); return call.callRealMethod(); }).when(commits)
                        .commitSourceBound(org.mockito.ArgumentMatchers.eq(tenant), org.mockito.ArgumentMatchers.eq(document),
                                org.mockito.ArgumentMatchers.eq(1), org.mockito.ArgumentMatchers.eq(job), org.mockito.ArgumentMatchers.eq(token),
                                org.mockito.ArgumentMatchers.eq("worker"), org.mockito.ArgumentMatchers.eq(1L), org.mockito.ArgumentMatchers.anyList());
                var storage = org.mockito.Mockito.mock(com.linh.document.services.storage.IDocumentObjectStore.class);
                org.mockito.Mockito.when(storage.get(key, content.length, 1048576)).thenReturn(content);
                var extractor = org.mockito.Mockito.mock(com.linh.document.services.extraction.IPdfTextExtractor.class);
                org.mockito.Mockito.when(extractor.extract(content)).thenReturn(List.of(new com.linh.document.services.extraction.ExtractedPage(1, "synthetic text")));
                var processor = new DocumentExtractionProcessor(documents, reservations, storage, extractor, commits, 1048576,
                        new com.linh.document.repository.ExtractionMessageAuditRepository(mongo));
                assertTrue(processor.process(reservation));
                assertTrue(proxy.dropped.await(10, TimeUnit.SECONDS), "extraction commit response was not dropped");
                assertFalse(processor.process(reservation));
                Document ledger = mongo.getCollection("extraction_message_attempts").withReadConcern(ReadConcern.MAJORITY)
                        .find(new Document("_id", job)).first();
                assertEquals("EXTRACTED", ledger.getString("state"));
                assertEquals(1, ledger.getInteger("attemptCount"));
                assertEquals(1L, ledger.getLong("fencingToken"));
                Document page = mongo.getCollection("extracted_pages").find(new Document("documentId", document)).first();
                assertNotNull(page);
                assertEquals("synthetic text", page.getString("extractedText"));
                assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
                Document source = new Document("stream", "document-ingestion").append("group", group).append("messageId", "1-0");
                assertEquals("EXTRACTION_COMMITTED", mongo.getCollection("extraction_message_audit")
                        .find(new Document("_id", source)).first().getString("decision"));
                assertEquals("PROCESSING", mongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
                org.mockito.Mockito.verify(storage, org.mockito.Mockito.times(1)).get(key, content.length, 1048576);
                org.mockito.Mockito.verify(extractor, org.mockito.Mockito.times(1)).extract(content);
            } finally { factory.destroy(); }
        }
    }

    /** Test-only loopback proxy that drops a selected MongoDB command response after the server replies. */
    public static final class ResponseDroppingProxy implements AutoCloseable {
        private final ServerSocket server;
        private final int targetPort;
        private final java.util.concurrent.ExecutorService executor = Executors.newCachedThreadPool();
        private final List<Socket> sockets = new CopyOnWriteArrayList<>();
        private final AtomicBoolean armed = new AtomicBoolean();
        private final CountDownLatch dropped = new CountDownLatch(1);
        private volatile String command = "commitTransaction";

        /** @param targetPort loopback MongoDB port */
        public ResponseDroppingProxy(int targetPort) throws Exception {
            this.targetPort = targetPort;
            server = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
            executor.submit(this::accept);
        }

        /** @return loopback proxy port */
        public int port() { return server.getLocalPort(); }
        /** Drop the next commit response. */
        public void arm() { armCommand("commitTransaction"); }
        /** @param name exact MongoDB command name to drop */
        public void armCommand(String name) { command = name; armed.set(true); }
        /** @return signal that a server response was dropped */
        public CountDownLatch droppedSignal() { return dropped; }

        private void accept() {
            while (!server.isClosed()) {
                try {
                    Socket client = server.accept();
                    Socket upstream = new Socket(InetAddress.getByName("127.0.0.1"), targetPort);
                    sockets.add(client); sockets.add(upstream);
                    executor.submit(() -> forward(client, upstream));
                } catch (Exception error) {
                    if (!server.isClosed()) throw new IllegalStateException("Loopback proxy unavailable", error);
                }
            }
        }

        private void forward(Socket client, Socket upstream) {
            try (client; upstream) {
                InputStream requests = client.getInputStream();
                OutputStream toServer = upstream.getOutputStream();
                InputStream replies = upstream.getInputStream();
                OutputStream toClient = client.getOutputStream();
                while (!client.isClosed()) {
                    byte[] request = frame(requests);
                    toServer.write(request); toServer.flush();
                    byte[] response = frame(replies);
                    if (armed.get() && isCommand(request, command)
                            && armed.compareAndSet(true, false)) {
                        dropped.countDown();
                        return;
                    }
                    toClient.write(response); toClient.flush();
                }
            } catch (Exception ignored) { /* Connections can close normally when the test ends or a response is dropped. */ }
        }

        private boolean isCommand(byte[] request, String name) {
            // OP_MSG starts with flags, a kind-0 section and a BSON document whose first key is the command.
            if (request.length < 27 || ByteBuffer.wrap(request, 12, 4).order(ByteOrder.LITTLE_ENDIAN).getInt() != 2013
                    || request[20] != 0) return false;
            int end = 26;
            while (end < request.length && request[end] != 0) end++;
            return end < request.length && name.equals(new String(request, 26, end - 26, StandardCharsets.UTF_8));
        }

        private byte[] frame(InputStream input) throws Exception {
            byte[] header = input.readNBytes(HEADER_BYTES);
            if (header.length != HEADER_BYTES) throw new EOFException();
            int length = ByteBuffer.wrap(header).order(ByteOrder.LITTLE_ENDIAN).getInt();
            if (length < HEADER_BYTES || length > MAX_FRAME_BYTES) throw new IllegalStateException("Invalid proxy frame length");
            byte[] body = input.readNBytes(length - HEADER_BYTES);
            if (body.length != length - HEADER_BYTES) throw new EOFException();
            byte[] frame = new byte[length];
            System.arraycopy(header, 0, frame, 0, HEADER_BYTES);
            System.arraycopy(body, 0, frame, HEADER_BYTES, body.length);
            return frame;
        }

        /** Close only test-owned loopback sockets and wait for proxy threads. */
        @Override public void close() throws Exception {
            server.close();
            for (int index = 0; index < sockets.size(); index++) sockets.get(index).close();
            executor.shutdownNow();
            assertTrue(executor.awaitTermination(10, TimeUnit.SECONDS), "proxy threads did not terminate");
        }
    }
}
