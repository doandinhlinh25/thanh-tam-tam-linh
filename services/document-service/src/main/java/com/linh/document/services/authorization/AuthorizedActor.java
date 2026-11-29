package com.linh.document.services.authorization;

import java.time.Instant;

/** Trusted actor/scope after a live Tenant chat:ask check; never a cached authorization grant. */
public record AuthorizedActor(String actorId, String tenantId, String courseId, Instant expiresAt,
        Instant checkedAt) {
}
