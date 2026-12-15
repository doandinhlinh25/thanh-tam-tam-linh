package com.linh.document.services.queue.impl;

import com.linh.document.constants.DocumentContract;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.stream.StreamListener;

/** Listener thủ công cho sandbox; không ACK hoặc tự khởi động consumer. */
public final class RedisExtractionStreamListener implements StreamListener<String, MapRecord<String, String, String>> {
    private static final String PAYLOAD_FIELD = "payload";
    private final RedisExtractionWorker worker;
    private final com.linh.document.services.extraction.impl.DocumentExtractionProcessor processor;
    private final String group;
    private final String owner;
    private final SafeExtractionAcknowledger acknowledger;

    /**
     * @param worker worker reservation đã cấu hình
     * @param group Redis consumer group
     * @param owner định danh consumer
     */
    public RedisExtractionStreamListener(RedisExtractionWorker worker, String group, String owner) {
        this(worker, null, group, owner, null);
    }

    /**
     * @param worker reservation worker
     * @param processor extraction processor
     * @param group Redis group
     * @param owner worker identity
     */
    public RedisExtractionStreamListener(RedisExtractionWorker worker,
            com.linh.document.services.extraction.impl.DocumentExtractionProcessor processor, String group, String owner) {
        this(worker, processor, group, owner, null);
    }

    /**
     * @param worker reservation worker
     * @param processor extraction processor
     * @param group Redis group
     * @param owner worker identity
     * @param acknowledger explicitly enabled durable-success ACK capability
     */
    RedisExtractionStreamListener(RedisExtractionWorker worker,
            com.linh.document.services.extraction.impl.DocumentExtractionProcessor processor, String group, String owner,
            SafeExtractionAcknowledger acknowledger) {
        if (worker == null || group == null || group.isBlank() || owner == null || owner.isBlank()) {
            throw new IllegalArgumentException("Invalid stream consumer identity");
        }
        this.worker = worker;
        this.processor = processor;
        this.group = group;
        this.owner = owner;
        this.acknowledger = acknowledger;
    }

    /** Nhận source message mà không ACK; listener cần được đăng ký có chủ đích. */
    @Override
    public void onMessage(MapRecord<String, String, String> message) {
        String stream = message.getStream();
        String id = message.getId().getValue();
        if (!DocumentContract.INGEST_STREAM.equals(stream)) throw new IllegalArgumentException("Invalid source stream");
        if (acknowledger != null && acknowledger.acknowledgeCommitted(message, group)) return;
        if (acknowledger != null && acknowledger.acknowledgeTerminal(message, group)) return;
        String reservationId = worker.reservationIdentity(stream, group, id, message.getValue().get(PAYLOAD_FIELD), owner);
        var reservation = worker.reserveMessage(stream, group, id, message.getValue().get(PAYLOAD_FIELD), owner, reservationId);
        if (reservation.isEmpty() && acknowledger != null && acknowledger.acknowledgeTerminal(message, group)) return;
        if (processor != null && reservation.isPresent() && processor.process(reservation.get()) && acknowledger != null) {
            acknowledger.acknowledgeCommitted(message, group);
        }
    }
}
