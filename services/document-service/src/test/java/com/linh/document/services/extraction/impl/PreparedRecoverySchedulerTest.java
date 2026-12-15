package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import com.mongodb.client.FindIterable;
import com.mongodb.client.MongoCollection;
import java.util.ArrayList;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.data.mongodb.core.MongoTemplate;

/** Kiểm tra quét recovery theo lô và khoảng nghỉ hữu hạn. */
class PreparedRecoverySchedulerTest {
    @Test
    void schedulerIsAbsentByDefault() {
        new ApplicationContextRunner().withUserConfiguration(PreparedRecoveryScheduler.class)
                .run(context -> org.junit.jupiter.api.Assertions.assertTrue(
                        context.getBeansOfType(PreparedRecoveryScheduler.class).isEmpty()));
    }

    @Test
    void schedulerCanBeEnabledExplicitly() {
        new ApplicationContextRunner().withUserConfiguration(PreparedRecoveryScheduler.class)
                .withBean(MongoTemplate.class, () -> mock(MongoTemplate.class))
                .withBean(DocumentExtractionProcessor.class, () -> mock(DocumentExtractionProcessor.class))
                .withBean(PreparedAttemptService.class, () -> mock(PreparedAttemptService.class))
                .withBean(ExtractionReservationService.class, () -> mock(ExtractionReservationService.class))
                .withPropertyValues("document.extraction.recovery.enabled=true")
                .run(context -> org.junit.jupiter.api.Assertions.assertEquals(1,
                        context.getBeansOfType(PreparedRecoveryScheduler.class).size()));
    }

    @Test
    void unresolvedFirstJobDoesNotBlockNextBatch() {
        MongoTemplate mongo = mock(MongoTemplate.class);
        DocumentExtractionProcessor processor = mock(DocumentExtractionProcessor.class);
        @SuppressWarnings("unchecked") MongoCollection<Document> collection = mock(MongoCollection.class);
        @SuppressWarnings("unchecked") FindIterable<Document> results = mock(FindIterable.class);
        Document first = new Document("_id", "a");
        Document second = new Document("_id", "b");
        when(mongo.getCollection(any())).thenReturn(collection);
        when(collection.withReadConcern(any())).thenReturn(collection);
        when(collection.find(any(Bson.class))).thenReturn(results);
        when(results.sort(any(Bson.class))).thenReturn(results);
        when(results.limit(1)).thenReturn(results);
        when(results.into(any())).thenAnswer(invocation -> {
            ArrayList<Document> batch = invocation.getArgument(0);
            batch.add(first);
            return batch;
        }).thenAnswer(invocation -> {
            ArrayList<Document> batch = invocation.getArgument(0);
            batch.add(second);
            return batch;
        });
        when(processor.recoverPrepared(first)).thenThrow(new IllegalStateException("unavailable"));
        when(processor.recoverPrepared(second)).thenReturn(DocumentExtractionProcessor.RecoveryState.FENCED_FOR_RETRY)
                .thenReturn(DocumentExtractionProcessor.RecoveryState.CURRENT_OUTCOME_UNKNOWN);
        PreparedRecoveryScheduler scheduler = new PreparedRecoveryScheduler(mongo, processor, mock(PreparedAttemptService.class), mock(ExtractionReservationService.class), 1000, 1);

        var logger = (ch.qos.logback.classic.Logger) org.slf4j.LoggerFactory.getLogger(PreparedRecoveryScheduler.class);
        var warnings = new ch.qos.logback.core.read.ListAppender<ch.qos.logback.classic.spi.ILoggingEvent>();
        warnings.start();
        logger.addAppender(warnings);
        try {
            scheduler.scan();
            scheduler.scan();
            scheduler.scan();
        } finally {
            logger.detachAppender(warnings);
            warnings.stop();
        }
        org.junit.jupiter.api.Assertions.assertTrue(warnings.list.stream().anyMatch(event ->
                event.getLevel() == ch.qos.logback.classic.Level.WARN
                        && event.getFormattedMessage().contains("remains unresolved")));

        verify(processor).recoverPrepared(first);
        verify(processor, times(2)).recoverPrepared(second);
        org.mockito.ArgumentCaptor<Bson> queries = org.mockito.ArgumentCaptor.forClass(Bson.class);
        verify(collection, times(3)).find(queries.capture());
        org.junit.jupiter.api.Assertions.assertEquals(new Document("$gt", "a"),
                ((Document) queries.getAllValues().get(1)).get("_id"));
    }

    @Test
    void invalidScanRateOrBatchIsRejected() {
        MongoTemplate mongo = mock(MongoTemplate.class);
        DocumentExtractionProcessor processor = mock(DocumentExtractionProcessor.class);
        assertThrows(IllegalArgumentException.class, () -> new PreparedRecoveryScheduler(mongo, processor, mock(PreparedAttemptService.class), mock(ExtractionReservationService.class), 0, 1));
        assertThrows(IllegalArgumentException.class, () -> new PreparedRecoveryScheduler(mongo, processor, mock(PreparedAttemptService.class), mock(ExtractionReservationService.class), 1000, 101));
    }
}
