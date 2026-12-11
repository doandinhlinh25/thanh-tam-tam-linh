package com.linh.document.services.queue.impl;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.constants.DocumentContract;
import com.linh.document.services.extraction.PdfExtractionException;
import com.linh.document.services.extraction.impl.DocumentExtractionProcessor;
import com.linh.document.services.extraction.impl.ExtractionMessageDecisionService;
import com.linh.document.services.extraction.impl.ExtractionMessageDecisionService.Decision;
import java.util.List;
import java.util.Map;
import java.time.Duration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.data.redis.connection.stream.Consumer;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.connection.stream.PendingMessage;
import org.springframework.data.redis.connection.stream.PendingMessages;
import org.springframework.data.redis.connection.stream.RecordId;
import org.springframework.data.redis.connection.stream.ReadOffset;
import org.springframework.data.redis.connection.stream.StreamOffset;
import org.springframework.data.redis.core.StreamOperations;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.data.domain.Range;

/** Kiểm tra ACK không đi trước transaction Document. */
class RedisExtractionWorkerTest {
    private final StringRedisTemplate redis = mock(StringRedisTemplate.class);
    private final StreamOperations<String, Object, Object> stream = mock(StreamOperations.class);
    private final DocumentExtractionProcessor processor = mock(DocumentExtractionProcessor.class);
    private final ExtractionMessageDecisionService decisions = mock(ExtractionMessageDecisionService.class);
    private final RedisExtractionWorker worker = new RedisExtractionWorker(redis, new ObjectMapper(),
            processor, decisions, "group", "consumer", 1000, 5, 32,
            "document-extraction-security-quarantine");
    private final MapRecord<String, Object, Object> record = mock(MapRecord.class);
    private final RecordId id = RecordId.of("1-0");

    @BeforeEach
    void message() {
        when(redis.hasKey(DocumentContract.INGEST_STREAM)).thenReturn(true);
        when(redis.opsForStream()).thenReturn(stream);
        when(record.getId()).thenReturn(id);
        when(record.getValue()).thenReturn(Map.of("payload",
                "{\"documentId\":\"doc\",\"tenantId\":\"tenant\",\"documentVersion\":1,\"jobId\":\"ingest-doc-v-1\"}"));
        when(decisions.classify(DocumentContract.INGEST_STREAM, "group", id.getValue(),
                "tenant", "doc", 1, "ingest-doc-v-1", null)).thenReturn(Decision.PROCESS);
        when(stream.read(any(Consumer.class), any(StreamOffset.class))).thenReturn(List.of(record));
    }

    @Test
    void acknowledgesOnlyAfterProcessorReturns() {
        worker.poll();
        InOrder order = inOrder(processor, stream);
        order.verify(processor).process("doc", "tenant", 1);
        order.verify(stream).acknowledge(DocumentContract.INGEST_STREAM, "group", id);
    }

    @Test
    void existingGroupWrappedByRedisExceptionStillConsumesNextMessage() {
        when(stream.createGroup(eq(DocumentContract.INGEST_STREAM), any(ReadOffset.class), eq("group")))
                .thenThrow(new IllegalStateException("Error in execution",
                        new IllegalStateException("BUSYGROUP Consumer Group name already exists")));
        worker.poll();
        verify(processor).process("doc", "tenant", 1);
    }

    @Test
    void acknowledgesCommittedPdfFailure() {
        when(processor.process("doc", "tenant", 1))
                .thenThrow(new PdfExtractionException(PdfExtractionException.TEXT_NOT_FOUND));
        worker.poll();
        verify(stream).acknowledge(DocumentContract.INGEST_STREAM, "group", id);
    }

    @Test
    void infrastructureFailureStaysPending() {
        when(processor.process("doc", "tenant", 1)).thenThrow(new IllegalStateException("temporary"));
        assertDoesNotThrow(worker::poll);
        verify(stream, never()).acknowledge(eq(DocumentContract.INGEST_STREAM), eq("group"), any(RecordId.class));
    }

    @Test
    void exhaustedPendingDeliveryGoesToDlqBeforeAck() {
        doReturn(1L).when(redis).execute(any(DefaultRedisScript.class), any(List.class),
                any(), any(), any(), any(), any());
        when(stream.acknowledge(DocumentContract.INGEST_STREAM, "group", id)).thenReturn(1L);
        exhaustedPendingDelivery();
        worker.poll();
        InOrder order = inOrder(processor, redis, stream);
        order.verify(processor).failAfterRetries("doc", "tenant", 1);
        order.verify(redis).execute(any(DefaultRedisScript.class), any(List.class),
                any(), any(), any(), any(), any());
        order.verify(stream).acknowledge(DocumentContract.INGEST_STREAM, "group", id);
    }

    @Test
    void unconfirmedFailureDoesNotPublishDlqOrAck() {
        exhaustedPendingDelivery();
        doThrow(new IllegalStateException("database unavailable")).when(processor)
                .failAfterRetries("doc", "tenant", 1);
        assertThrows(IllegalStateException.class, worker::poll);
        verify(redis, never()).execute(any(DefaultRedisScript.class), any(List.class),
                any(), any(), any(), any(), any());
        verify(stream, never()).acknowledge(eq(DocumentContract.INGEST_STREAM), eq("group"), any(RecordId.class));
    }

    @Test
    void ambiguousDlqResultDoesNotIssueSeparateAck() {
        exhaustedPendingDelivery();
        doReturn(null).when(redis).execute(any(DefaultRedisScript.class), any(List.class),
                any(), any(), any(), any(), any());
        assertThrows(IllegalStateException.class, worker::poll);
        verify(stream, never()).acknowledge(eq(DocumentContract.INGEST_STREAM), eq("group"), any(RecordId.class));
    }

    @Test
    void recoveredAfterFailureCommitPublishesDlqBeforeAck() {
        when(processor.isRetryExhausted("doc", "tenant", 1)).thenReturn(true);
        doReturn(1L).when(redis).execute(any(DefaultRedisScript.class), any(List.class),
                any(), any(), any(), any(), any());
        when(stream.acknowledge(DocumentContract.INGEST_STREAM, "group", id)).thenReturn(1L);
        worker.poll();
        InOrder order = inOrder(processor, redis, stream);
        order.verify(processor).process("doc", "tenant", 1);
        order.verify(processor).isRetryExhausted("doc", "tenant", 1);
        order.verify(redis).execute(any(DefaultRedisScript.class), any(List.class),
                any(), any(), any(), any(), any());
        order.verify(stream).acknowledge(DocumentContract.INGEST_STREAM, "group", id);
    }

    @Test
    void tenantMismatchPublishesQuarantineOnlyAfterDecisionAndBeforeAck() {
        when(decisions.classify(DocumentContract.INGEST_STREAM, "group", id.getValue(),
                "tenant", "doc", 1, "ingest-doc-v-1", null)).thenReturn(Decision.TENANT_MISMATCH);
        doReturn(1L).when(redis).execute(any(DefaultRedisScript.class), any(List.class),
                any(), any(), any(), any(), any(), any(), any(), any());
        when(stream.acknowledge(DocumentContract.INGEST_STREAM, "group", id)).thenReturn(1L);
        worker.poll();
        InOrder order = inOrder(decisions, redis, stream);
        order.verify(decisions).classify(DocumentContract.INGEST_STREAM, "group", id.getValue(),
                "tenant", "doc", 1, "ingest-doc-v-1", null);
        order.verify(redis).execute(any(DefaultRedisScript.class), any(List.class),
                any(), any(), any(), any(), any(), any(), any(), any());
        order.verify(stream).acknowledge(DocumentContract.INGEST_STREAM, "group", id);
        verify(processor, never()).process(any(), any(), anyInt());
    }

    @Test
    void quarantineFailureLeavesSourcePending() {
        when(decisions.classify(DocumentContract.INGEST_STREAM, "group", id.getValue(),
                "tenant", "doc", 1, "ingest-doc-v-1", null)).thenReturn(Decision.TENANT_MISMATCH);
        doReturn(null).when(redis).execute(any(DefaultRedisScript.class), any(List.class),
                any(), any(), any(), any(), any(), any(), any(), any());
        assertThrows(IllegalStateException.class, worker::poll);
        verify(stream, never()).acknowledge(eq(DocumentContract.INGEST_STREAM), eq("group"), any(RecordId.class));
        verify(processor, never()).process(any(), any(), anyInt());
    }

    @Test
    void notDuePendingDoesNotBlockFreshMessage() {
        PendingMessages pending = mock(PendingMessages.class);
        PendingMessage old = mock(PendingMessage.class);
        when(stream.pending(eq(DocumentContract.INGEST_STREAM), eq("group"),
                any(Range.class), eq(32L))).thenReturn(pending);
        when(pending.size()).thenReturn(1);
        when(pending.iterator()).thenReturn(List.of(old).iterator());
        when(old.getId()).thenReturn(RecordId.of("0-1"));
        when(old.getTotalDeliveryCount()).thenReturn(1L);
        when(old.getElapsedTimeSinceLastDelivery()).thenReturn(Duration.ZERO);
        worker.poll();
        verify(stream, never()).claim(eq(DocumentContract.INGEST_STREAM), eq("group"),
                eq("consumer"), any(Duration.class), any(RecordId.class));
        verify(processor).process("doc", "tenant", 1);
    }

    @Test
    void scansPastNotDuePendingToEligiblePending() {
        PendingMessages pending = mock(PendingMessages.class);
        PendingMessage notDue = mock(PendingMessage.class);
        PendingMessage due = mock(PendingMessage.class);
        RecordId dueId = RecordId.of("2-0");
        when(stream.pending(eq(DocumentContract.INGEST_STREAM), eq("group"),
                any(Range.class), eq(32L))).thenReturn(pending);
        when(pending.size()).thenReturn(2);
        when(pending.iterator()).thenReturn(List.of(notDue, due).iterator());
        when(notDue.getId()).thenReturn(RecordId.of("1-0"));
        when(notDue.getTotalDeliveryCount()).thenReturn(1L);
        when(notDue.getElapsedTimeSinceLastDelivery()).thenReturn(Duration.ZERO);
        when(due.getId()).thenReturn(dueId);
        when(due.getTotalDeliveryCount()).thenReturn(1L);
        when(due.getElapsedTimeSinceLastDelivery()).thenReturn(Duration.ofSeconds(2));
        when(stream.claim(eq(DocumentContract.INGEST_STREAM), eq("group"), eq("consumer"),
                any(Duration.class), eq(dueId))).thenReturn(List.of(record));
        when(stream.read(any(Consumer.class), any(StreamOffset.class))).thenReturn(List.of());
        worker.poll();
        verify(stream).claim(eq(DocumentContract.INGEST_STREAM), eq("group"), eq("consumer"),
                any(Duration.class), eq(dueId));
        verify(processor).process("doc", "tenant", 1);
    }

    @Test
    void legacyDeliveryCountIsNotAssumedToBeApplicationAttempts() {
        PendingMessages pending = mock(PendingMessages.class);
        PendingMessage legacy = mock(PendingMessage.class);
        when(stream.pending(eq(DocumentContract.INGEST_STREAM), eq("group"),
                any(Range.class), eq(32L))).thenReturn(pending);
        when(pending.size()).thenReturn(1);
        when(pending.iterator()).thenReturn(List.of(legacy).iterator());
        when(legacy.getId()).thenReturn(RecordId.of("0-1"));
        when(legacy.getTotalDeliveryCount()).thenReturn(15L);
        when(stream.read(any(Consumer.class), any(StreamOffset.class))).thenReturn(List.of());
        worker.poll();
        verify(stream, never()).claim(eq(DocumentContract.INGEST_STREAM), eq("group"),
                eq("consumer"), any(Duration.class), any(RecordId.class));
        verify(stream, never()).acknowledge(eq(DocumentContract.INGEST_STREAM), eq("group"), any(RecordId.class));
    }

    private void exhaustedPendingDelivery() {
        PendingMessages pending = mock(PendingMessages.class);
        PendingMessage message = mock(PendingMessage.class);
        when(stream.pending(eq(DocumentContract.INGEST_STREAM), eq("group"),
                any(Range.class), eq(32L))).thenReturn(pending);
        when(pending.size()).thenReturn(1);
        when(pending.iterator()).thenReturn(List.of(message).iterator());
        when(message.getId()).thenReturn(id);
        when(message.getTotalDeliveryCount()).thenReturn(4L);
        when(message.getElapsedTimeSinceLastDelivery()).thenReturn(Duration.ofSeconds(10));
        when(stream.claim(eq(DocumentContract.INGEST_STREAM), eq("group"), eq("consumer"),
                any(Duration.class), eq(id))).thenReturn(List.of(record));
        when(stream.read(any(Consumer.class), any(StreamOffset.class))).thenReturn(List.of());
        when(processor.process("doc", "tenant", 1)).thenThrow(new IllegalStateException("temporary"));
    }
}
