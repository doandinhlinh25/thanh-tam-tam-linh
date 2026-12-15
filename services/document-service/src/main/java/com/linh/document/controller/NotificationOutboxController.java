package com.linh.document.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.linh.document.services.business.DocumentOperationsService;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.*;
import org.springframework.data.domain.Sort;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

/** Dedicated Notification credential cannot mutate ingestion or read source objects. */
@RestController
public class NotificationOutboxController {
    private final MongoTemplate mongo;
    private final String token;
    private final boolean enabled;
    public NotificationOutboxController(MongoTemplate mongo, @Value("${document.notifications.service-token:}") String token,
            @Value("${document.notifications.events-enabled:false}") boolean enabled) {
        this.mongo = mongo; this.token = token; this.enabled = enabled;
    }
    private void verify(String supplied) {
        if (token.length() < 32 || !MessageDigest.isEqual(("Bearer " + token).getBytes(StandardCharsets.UTF_8),
                Objects.toString(supplied, "").getBytes(StandardCharsets.UTF_8)))
            throw DocumentOperationsService.error(HttpStatus.UNAUTHORIZED, "SERVICE_CREDENTIAL_INVALID", "Service chưa xác thực");
    }
    @PostMapping("/internal/notifications/pending")
    public ResponseEntity<?> pending(@RequestHeader(value = "Authorization", required = false) String authorization, @RequestBody JsonNode body) {
        verify(authorization);
        if (!body.isObject() || !body.isEmpty()) throw DocumentOperationsService.error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Request không hợp lệ");
        var rows = enabled ? mongo.find(Query.query(Criteria.where("sent").is(false)).with(Sort.by("createdAt", "_id")).limit(10)
                .maxTime(java.time.Duration.ofMillis(2500)), Document.class, "notification_outbox") : List.<Document>of();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("code", "success", "data", Map.of("items", rows.stream().map(row -> row.get("event")).toList())));
    }
    @PostMapping("/internal/notifications/ack")
    public ResponseEntity<?> ack(@RequestHeader(value = "Authorization", required = false) String authorization, @RequestBody JsonNode body) {
        verify(authorization);
        if (!body.isObject() || body.size() != 1 || !body.path("id").isTextual() || !body.path("id").asText().matches("document:[A-Za-z0-9_-]{1,100}"))
            throw DocumentOperationsService.error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Ack không hợp lệ");
        mongo.updateFirst(Query.query(Criteria.where("_id").is(body.path("id").asText()).and("sent").is(false)),
                new Update().set("sent", true).set("sentAt", new Date()), "notification_outbox");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("code", "success", "data", Map.of("accepted", true)));
    }
}
