package com.linh.document.services.business;

import com.mongodb.client.ClientSession;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.model.UpdateOptions;
import java.time.Instant;
import java.util.Date;
import org.bson.Document;
import org.springframework.data.mongodb.core.MongoTemplate;

/** Source-owned event; call only inside the terminal-state Mongo transaction. */
public final class NotificationOutbox {
    private NotificationOutbox() {}

    public static void record(MongoTemplate mongo, Document document, String attempt, String status) {
        var row = row(document, attempt, status);
        if (row != null) mongo.insert(row, "notification_outbox");
    }

    /** Same event for code that owns a driver session. Replaying one attempt never duplicates or aborts. */
    public static void record(MongoDatabase db, ClientSession session, Document document, String attempt, String status) {
        var row = row(document, attempt, status);
        if (row != null) db.getCollection("notification_outbox").updateOne(session, new Document("_id", row.get("_id")),
                new Document("$setOnInsert", row), new UpdateOptions().upsert(true));
    }

    private static Document row(Document document, String attempt, String status) {
        String owner = document.getString("uploaderUserId");
        if (owner == null) owner = document.getString("ownerUserId");
        // Legacy fixtures/documents without an account owner cannot create an inbox.
        if (owner == null || !owner.matches("[a-f0-9]{24}")) return null;
        String id = "document:" + attempt;
        String kind = switch (status) {
            case "DELETED" -> "document.deleted";
            case "COMPLETED" -> "document.completed";
            default -> "document.failed";
        };
        var event = new Document("id", id).append("kind", kind)
                .append("recipientUserId", owner).append("tenantId", document.getString("tenantId"))
                .append("resourceId", document.getString("_id")).append("courseId", document.getString("courseId"))
                .append("occurredAt", Instant.now().toString());
        return new Document("_id", id).append("event", event).append("sent", false).append("createdAt", new Date());
    }
}
