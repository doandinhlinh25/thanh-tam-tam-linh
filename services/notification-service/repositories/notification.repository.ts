import { createHash } from "node:crypto";
import { Connection } from "mongoose";
import { HttpError } from "@saas/http";
import { NotificationEvent } from "../dto/request/notification.request";

/** Persisted inbox record; dispatch ID remains separate from public inbox ID. */
export interface NotificationRow extends NotificationEvent {
  _id: string; source: "tenant" | "document"; createdAt: Date; readAt: Date | null;
}

/** Mongo inbox repository; only accesses notification-service's own database. */
export class NotificationRepository {
  constructor(private readonly connection: Connection) {}
  private get rows() { return this.connection.db!.collection<NotificationRow>("notifications"); }

  /** Additive owner/time index. The built-in _id enforces event deduplication. */
  async indexes() {
    await this.rows.createIndex({ recipientUserId: 1, createdAt: -1, _id: -1 }, { name: "notification_owner_time", collation: { locale: "simple" } });
  }

  /** Redelivery never resets read state or overwrites the original trusted event. */
  async insert(source: "tenant" | "document", event: NotificationEvent) {
    const id = createHash("sha256").update(source + ":" + event.id).digest("hex");
    try {
      await this.rows.updateOne({ _id: id as any }, { $setOnInsert: { ...event, _id: id, source, createdAt: new Date(), readAt: null } }, { upsert: true, writeConcern: { w: "majority" } });
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
    return id;
  }

  async get(id: string, owner: string): Promise<NotificationRow> {
    const row = await this.rows.findOne({ _id: id as any, recipientUserId: owner }, { maxTimeMS: 2500 });
    if (!row) throw new HttpError(404, "RESOURCE_NOT_FOUND", "Không tìm thấy thông báo");
    return row;
  }

  /** Cursor binds to actor/filter; it never grants access to a row. */
  async list(owner: string, unread: boolean, limit: number, cursor?: string, includeDeleted = false): Promise<{ rows: NotificationRow[]; nextCursor: string | null }> {
    const query: any = { recipientUserId: owner, ...(unread ? { readAt: null } : {}),
      ...(!includeDeleted ? { kind: { $ne: "document.deleted" } } : {}) };
    if (cursor !== undefined) {
      try {
        if (cursor.length > 512 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw new Error();
        const payload = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
        if (!Array.isArray(payload) || ![4, 5].includes(payload.length)) throw new Error();
        if ((payload.length === 4 && includeDeleted) || (payload.length === 5 && payload[4] !== includeDeleted)) throw new Error();
        const [actor, filter, at, id] = payload;
        if (actor !== owner || filter !== unread || typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id) || typeof at !== "string" || new Date(at).toISOString() !== at) throw new Error();
        query.$or = [{ createdAt: { $lt: new Date(at) } }, { createdAt: new Date(at), _id: { $lt: id } }];
      } catch { throw new HttpError(400, "VALIDATION_FAILED", "Cursor không hợp lệ"); }
    }
    const rows = await this.rows.find(query, { maxTimeMS: 2500 }).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).toArray();
    const last = rows[Math.min(limit, rows.length) - 1];
    const nextCursor = rows.length > limit ? Buffer.from(JSON.stringify([owner, unread, last.createdAt.toISOString(), last._id, includeDeleted])).toString("base64url") : null;
    return { rows: rows.slice(0, limit), nextCursor };
  }

  async mark(id: string, owner: string, read: boolean): Promise<NotificationRow> {
    if (read) await this.rows.updateOne({ _id: id as any, recipientUserId: owner, readAt: null }, { $set: { readAt: new Date() } });
    else await this.rows.updateOne({ _id: id as any, recipientUserId: owner }, { $set: { readAt: null } });
    return this.get(id, owner);
  }
}
