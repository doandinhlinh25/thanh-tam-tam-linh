/** Disposable loopback Tenant/Mongo fixture for the Python Chat consumer tests.
 * Auth identity is deterministic here; real Tenant routes, policy and transactions run.
 * Controls are stdin-only, never public HTTP endpoints. No production data is used.
 */
import { createServer } from "node:http";
import { once } from "node:events";
import { createInterface } from "node:readline";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import internalRoutes from "../services/tenant-service/routes/internal.route";
import { AuthClient } from "../services/tenant-service/helpers/auth.helper";
import { ServiceError } from "../services/tenant-service/helpers/error.helper";
import { migrateChatQuota } from "../services/tenant-service/helpers/quota-migration.helper";
import { quotaDay } from "../services/tenant-service/helpers/quota-period.helper";
import Tenant from "../services/tenant-service/models/tenant.model";
import Membership from "../services/tenant-service/models/tenant-membership.model";
import Course from "../services/tenant-service/models/course.model";
import { ChatDailyUsage, QuotaRequest } from "../services/tenant-service/models/quota-usage.model";

const ids = { tenant: "a".repeat(24), user: "b".repeat(24), course: "c".repeat(24),
  secondUser: "d".repeat(24), outsider: "e".repeat(24), otherTenant: "f".repeat(24),
  otherCourse: "1".repeat(24), alternateCourse: "2".repeat(24) };
const credential = "synthetic-tenant-chat-quota-service-token";
// Reserve stdout for RPC. mongodb-memory-server writes cold-download progress
// to stdout; route diagnostics to stderr before starting the replica set.
const controlWrite = process.stdout.write.bind(process.stdout);
process.stdout.write = process.stderr.write.bind(process.stderr);
const output = (value: unknown) => controlWrite(JSON.stringify(value) + "\n");

async function main() {
  if (process.env.TENANT_CHAT_QUOTA_TEST_FIXTURE !== "1") throw new Error("Isolated test flag required");
  // This also guards against accidentally mixing library logs into the RPC stream.
  console.info("Starting isolated Tenant/Chat quota fixture");
  let revokedSession = false;
  process.env.CHAT_SERVICE_TOKEN = credential;
  const replica = await MongoMemoryReplSet.create({ binary: { version: "7.0.24" },
    replSet: { count: 1, name: "rs0", storageEngine: "wiredTiger", ip: "127.0.0.1" } });
  const server = createServer();
  try {
    await mongoose.connect(replica.getUri("tenant_chat_quota_fixture"));
    await Promise.all(Object.values(mongoose.models).map(model => model.init()));
    AuthClient.getIdentity = async (cookie: string) => {
      const actor = cookie.match(/(?:^|;\s*)tokenAdmin=fixture-(owner|second|outsider)(?:;|$)/)?.[1];
      if (!actor || revokedSession) throw new ServiceError("Fixture session invalid", 401, "SESSION_INVALID");
      const id = actor === "owner" ? ids.user : actor === "second" ? ids.secondUser : ids.outsider;
      return { id, email: "fixture-" + actor + "@quota.test", fullName: "Quota fixture", platformRole: "user" as const,
        tokenId: "fixture-session", csrfHash: "0".repeat(64) };
    };
    const app = express();
    app.use(express.json({ limit: "32kb" }));
    app.use("/internal", internalRoutes);
    server.on("request", app);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Fixture listener unavailable");
    output({ ready: true, baseUrl: "http://127.0.0.1:" + address.port, credential,
      mongoUri: replica.getUri("chat_quota_consumer_fixture"), ...ids });
    for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
      const command = JSON.parse(line);
      if (command.op === "stop") break;
      if (command.op === "reset") {
        await Promise.all(Object.values(mongoose.models).map(model => model.deleteMany({})));
        await mongoose.connection.db!.collection("quota_policy_migrations").deleteMany({});
        revokedSession = false;
        await migrateChatQuota(mongoose.connection.db!, { apply: true, writersStopped: true });
        await Tenant.create([
          { _id: ids.tenant, name: "Quota A", code: "QUOTA-A", ownerId: ids.user,
            quota: { maxDailyChats: command.tenantLimit ?? 4, maxDailyChatsPerUser: command.userLimit ?? 2 } },
          { _id: ids.otherTenant, name: "Quota B", code: "QUOTA-B", ownerId: ids.user }
        ]);
        await Membership.create([
          { tenantId: ids.tenant, userId: ids.user, role: "tenant_owner" },
          { tenantId: ids.tenant, userId: ids.secondUser, role: "tenant_admin" },
          { tenantId: ids.otherTenant, userId: ids.user, role: "tenant_owner" }
        ]);
        await Course.create([
          { _id: ids.course, tenantId: ids.tenant, name: "Course A", code: "COURSE-A" },
          { _id: ids.alternateCourse, tenantId: ids.tenant, name: "Course alternate", code: "ALTERNATE" },
          { _id: ids.otherCourse, tenantId: ids.otherTenant, name: "Course B", code: "COURSE-B" }
        ]);
        output({ reset: true });
      } else if (command.op === "state") {
        const rows = await ChatDailyUsage.find({ tenantId: ids.tenant, date: quotaDay(new Date()).date }).lean();
        output({ receipts: await QuotaRequest.countDocuments({ tenantId: ids.tenant }),
          total: rows.find(row => row.userId === null)?.chatCount ?? 0,
          users: Object.fromEntries(rows.filter(row => row.userId !== null).map(row => [String(row.userId), row.chatCount])) });
      } else if (command.op === "revokeSession") {
        revokedSession = true; output({ revoked: true });
      } else if (command.op === "revokeMembership") {
        await Membership.updateOne({ tenantId: ids.tenant, userId: ids.user }, { $set: { status: "revoked" } });
        output({ revoked: true });
      } else if (command.op === "archiveCourse") {
        await Course.updateOne({ _id: ids.course }, { $set: { status: "archived" } }); output({ archived: true });
      } else if (command.op === "disableTenant") {
        await Tenant.updateOne({ _id: ids.tenant }, { $set: { status: "suspended" } }); output({ disabled: true });
      } else if (command.op === "unready") {
        await mongoose.connection.db!.collection("quota_policy_migrations").deleteMany({}); output({ unready: true });
      } else if (command.op === "closeHttp") {
        server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())); output({ closed: true });
      } else if (command.op === "openHttp") {
        server.listen(address.port, "127.0.0.1"); await once(server, "listening"); output({ opened: true });
      } else { throw new Error("Unknown fixture operation"); }
    }
  } finally {
    server.closeAllConnections();
    if (server.listening) await new Promise<void>(done => server.close(() => done()));
    await mongoose.disconnect();
    await replica.stop();
    process.stdin.destroy();
  }
}
main().catch(() => { console.error("Tenant/Chat isolated fixture failed"); process.exitCode = 1; });
