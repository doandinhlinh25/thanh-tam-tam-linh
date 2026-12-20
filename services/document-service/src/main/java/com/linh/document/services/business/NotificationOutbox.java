package com.linh.document.services.business;

import java.time.Instant;
import java.util.Date;
import org.bson.Document;
import org.springframework.data.mongodb.core.MongoTemplate;

/** Source-owned event; call only inside the terminal-state Mongo transaction. */
public final class NotificationOutbox {
    private NotificationOutbox() {}

    public static void record(MongoTemplate mongo, Document document, String attempt, String status) {
        String owner = document.getString("uploaderUserId");
        if (owner == null) owner = document.getString("ownerUserId");
        // Legacy fixtures/documents without an account owner cannot create an inbox.
        if (owner == null || !owner.matches("[a-f0-9]{24}")) return;
        String id = "document:" + attempt;
        var event = new Document("id", id).append("kind", "COMPLETED".equals(status) ? "document.completed" : "document.failed")
                .append("recipientUserId", owner).append("tenantId", document.getString("tenantId"))
                .append("resourceId", document.getString("_id")).append("courseId", document.getString("courseId"))
                .append("occurredAt", Instant.now().toString());
        mongo.insert(new Document("_id", id).append("event", event).append("sent", false).append("createdAt", new Date()), "notification_outbox");
    }
}
