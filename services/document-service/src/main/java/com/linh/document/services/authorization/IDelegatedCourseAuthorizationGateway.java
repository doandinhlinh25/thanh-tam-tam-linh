package com.linh.document.services.authorization;

/** Cookie-free current actor authorization for the vector-search owner. */
public interface IDelegatedCourseAuthorizationGateway {
    /**
     * Check before search and again before releasing results; do not cache the permission response.
     * Document READY/version/deleted/owner ACL filtering still belongs to the search implementation.
     *
     * @param tenantId untrusted selected tenant, checked against the delegation
     * @param courseId untrusted selected course, checked against the delegation
     * @param actorDelegation opaque Auth reference; never a browser cookie or JWT
     * @return trusted actor and exact scope after current Tenant authorization
     * @throws com.linh.document.exception.DocumentException if denied, expired or dependency unavailable
     */
    AuthorizedActor authorize(String tenantId, String courseId, String actorDelegation);
}
