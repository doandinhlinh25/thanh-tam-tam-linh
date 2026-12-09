package com.linh.document.services.queue.impl;

import com.linh.document.constants.DocumentContract;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.stream.StreamListener;

/** Listener thủ công cho sandbox; không ACK hoặc tự khởi động consumer. */
public final class RedisExtractionStreamListener implements StreamListener<String, MapRecord<String, String, String>> {
    private static final String PAYLOAD_FIELD = "payload";
    private final RedisExtractionWorker worker;
    private final com.linh.document.services.extraction.impl.DocumentExtractionProcessor processor;
    private final String group;
    private final String owner;

    /**
     * @param worker worker reservation đã cấu hình
     * @param group Redis consumer group
     * @param owner định danh consumer
     */
    public RedisExtractionStreamListener(RedisExtractionWorker worker, String group, String owner) {
        this(worker, null, group, owner);
    }

    /**
     * @param worker reservation worker
     * @param processor extraction processor
     * @param group Redis group
     * @param owner worker identity
     */
    public RedisExtractionStreamListener(RedisExtractionWorker worker,
            com.linh.document.services.extraction.impl.DocumentExtractionProcessor processor, String group, String owner) {
        if (worker == null || group == null || group.isBlank() || owner == null || owner.isBlank()) {
            throw new IllegalArgumentException("Invalid stream consumer identity");
        }
        this.worker = worker;
        this.processor = processor;
        this.group = group;
        this.owner = owner;
    }

    /** Nhận source message mà không ACK; listener cần được đăng ký có chủ đích. */
    @Override
    public void onMessage(MapRecord<String, String, String> message) {
        String stream = message.getStream();
        String id = message.getId().getValue();
        if (!DocumentContract.INGEST_STREAM.equals(stream)) throw new IllegalArgumentException("Invalid source stream");
        String identity = stream.length() + ":" + stream + group.length() + ":" + group
                + owner.length() + ":" + owner + id.length() + ":" + id;
        String reservationId = UUID.nameUUIDFromBytes(identity.getBytes(StandardCharsets.UTF_8)).toString();
        var reservation = worker.reserveMessage(stream, group, id, message.getValue().get(PAYLOAD_FIELD), owner, reservationId);
        if (processor != null && reservation.isPresent()) processor.process(reservation.get());
    }
}
