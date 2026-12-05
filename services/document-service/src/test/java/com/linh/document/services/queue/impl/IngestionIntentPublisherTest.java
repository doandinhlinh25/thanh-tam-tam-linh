package com.linh.document.services.queue.impl;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import com.linh.document.entity.Documents;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.repository.IngestionPublicationClaims;
import com.linh.document.services.queue.IIngestionQueue;
import java.util.Optional;
import org.bson.Document;
import org.junit.jupiter.api.Test;

/** Kiểm tra fail-closed khi thiếu registration hoặc kết quả publish chưa xác định. */
class IngestionIntentPublisherTest {
    private final ExtractionAttemptsRepository attempts = mock(ExtractionAttemptsRepository.class);
    private final IngestionPublicationClaims claims = mock(IngestionPublicationClaims.class);
    private final IIngestionQueue queue = mock(IIngestionQueue.class);
    private final IngestionIntentPublisher publisher = new IngestionIntentPublisher(attempts, claims, queue);
    private final Documents document = new Documents("doc", "tenant", "course", "user", "key", "a.pdf", 1,
            "a".repeat(64), "storage", "COURSE", "UPLOADED", 1, null, null, null, null);

    @Test void unknownRegistrationNeverPublishes() {
        assertThrows(IllegalStateException.class, () -> publisher.publish(document, 1000));
        verifyNoInteractions(queue, claims);
    }

    @Test void reconciliationRequiresVerifiedRegistrationAndNeverPublishes() {
        assertThrows(IllegalStateException.class, () -> publisher.claimForReconciliation(document, "recovery", 1000));
        verifyNoInteractions(claims, queue);
        when(attempts.findVerified("tenant", "doc", 1, "ingest-doc-v-1"))
                .thenReturn(Optional.of(new Document("registration", "D03_REGISTERED")));
        when(claims.claimRecovery("ingest-doc-v-1", "tenant", "doc", 1, "recovery", 1000))
                .thenReturn(Optional.of(new Document()));
        assertTrue(publisher.claimForReconciliation(document, "recovery", 1000));
        verifyNoInteractions(queue);
    }

    @Test void failedPublishIsMarkedUncertain() {
        when(attempts.findVerified("tenant", "doc", 1, "ingest-doc-v-1"))
                .thenReturn(Optional.of(new Document("registration", "D03_REGISTERED")));
        when(claims.claim(eq("ingest-doc-v-1"), eq("tenant"), eq("doc"), eq(1), anyString(), eq(1000L)))
                .thenReturn(Optional.of(new Document()));
        doThrow(new IllegalStateException("redis unavailable")).when(queue).enqueue(document);
        assertThrows(IllegalStateException.class, () -> publisher.publish(document, 1000));
        verify(claims).markUncertain(eq("ingest-doc-v-1"), anyString());
    }
}
