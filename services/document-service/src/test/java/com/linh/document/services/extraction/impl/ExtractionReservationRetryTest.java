package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import com.mongodb.MongoException;
import org.junit.jupiter.api.Test;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionTemplate;

/** Kiểm tra phân loại lỗi transaction; không thay thế fault injection MongoDB. */
class ExtractionReservationRetryTest {
    private final TransactionTemplate transactions = mock(TransactionTemplate.class);
    private final ExtractionReservationService service = new ExtractionReservationService(mock(MongoTemplate.class), transactions);

    @Test void transientErrorRetriesWithSameOperation() {
        MongoException transientError = new MongoException("transient");
        transientError.addLabel("TransientTransactionError");
        when(transactions.execute(any(TransactionCallback.class))).thenThrow(transientError).thenReturn(null);
        assertTrue(service.reserve("tenant", "doc", 1, "job", "owner", "reservation", 1000, 100, 5).isEmpty());
        verify(transactions, times(2)).execute(any(TransactionCallback.class));
    }

    @Test void unknownCommitIsNeverRetriedAsTransient() {
        MongoException uncertain = new MongoException("uncertain");
        uncertain.addLabel("TransientTransactionError");
        uncertain.addLabel("UnknownTransactionCommitResult");
        when(transactions.execute(any(TransactionCallback.class))).thenThrow(uncertain);
        assertSame(uncertain, assertThrows(MongoException.class,
                () -> service.reserve("tenant", "doc", 1, "job", "owner", "reservation", 1000, 100, 5)));
        verify(transactions, times(1)).execute(any(TransactionCallback.class));
    }
}
