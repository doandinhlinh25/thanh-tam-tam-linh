import mongoose, { ClientSession } from "mongoose";

/** Invitation event is committed with recipient binding; it contains no invite token. */
export async function enqueueInvitationNotification(invitation: { id: string; tenantId: unknown }, recipientUserId: string, session: ClientSession) {
  await mongoose.connection.collection("notification_outbox").insertOne({
    _id: ("invitation:" + invitation.id) as any,
    event: { id: "invitation:" + invitation.id, kind: "tenant.invitation", recipientUserId, tenantId: String(invitation.tenantId), resourceId: invitation.id, courseId: null, occurredAt: new Date().toISOString() },
    sent: false, createdAt: new Date()
  }, { session });
}
