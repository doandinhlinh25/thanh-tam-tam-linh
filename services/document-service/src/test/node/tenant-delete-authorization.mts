/**
 * Test-only Tenant for the live course-deletion check.
 *
 * Serves Tenant's real POST /internal/reporting/authorize route and course policy on loopback, backed
 * by a disposable database on the sandbox MongoDB. Only the Auth identity lookup is synthetic: the
 * cookie `tokenAdmin=<name>` selects one of the seeded accounts. Prints {"port": n} once ready and
 * drops its database when stdin closes. Configuration arrives as JSON in TENANT_FIXTURE_CONFIG.
 */
import { once } from "node:events";
import { createServer } from "node:http";
import express from "express";
import mongoose from "mongoose";
import * as reportingModule from "../../../../tenant-service/routes/reporting.route";
import { AuthClient } from "../../../../tenant-service/helpers/auth.helper";
import { hashToken } from "../../../../tenant-service/helpers/token.helper";
import { ServiceError } from "../../../../tenant-service/helpers/error.helper";
import * as tenantModule from "../../../../tenant-service/models/tenant.model";
import * as membershipModule from "../../../../tenant-service/models/tenant-membership.model";
import * as courseModule from "../../../../tenant-service/models/course.model";
import * as enrollmentModule from "../../../../tenant-service/models/course-enrollment.model";
import * as assignmentModule from "../../../../tenant-service/models/lecturer-assignment.model";

// Tenant compiles to CommonJS; under ESM its default export may arrive wrapped once more.
const unwrap = <T>(module: { default?: unknown }): T => {
  const value = module.default as { default?: unknown } | undefined;
  return ((value && typeof value === "object" && "default" in value ? value.default : value) ?? module) as T;
};
const reportingRoutes = unwrap<express.Router>(reportingModule);
const Tenant = unwrap<mongoose.Model<any>>(tenantModule);
const TenantMembership = unwrap<mongoose.Model<any>>(membershipModule);
const Course = unwrap<mongoose.Model<any>>(courseModule);
const CourseEnrollment = unwrap<mongoose.Model<any>>(enrollmentModule);
const LecturerAssignment = unwrap<mongoose.Model<any>>(assignmentModule);

type Config = {
  mongoUri: string;
  database: string;
  documentToken: string;
  origin: string;
  csrf: string;
  tenant: string;
  otherTenant: string;
  course: string;
  accounts: Record<"owner" | "lecturer" | "student" | "outsider", string>;
};

const config = JSON.parse(process.env.TENANT_FIXTURE_CONFIG ?? "") as Config;
const url = new URL(config.mongoUri);
if (url.hostname !== "127.0.0.1" || !/^d03_tenant_[a-f0-9]{8,64}$/.test(config.database))
  throw new Error("Loopback sandbox database required");

process.env.DOCUMENT_SERVICE_TOKEN = config.documentToken;
process.env.ALLOWED_ORIGINS = config.origin;
AuthClient.getIdentity = async (cookie: string) => {
  const name = cookie.match(/(?:^|;\s*)tokenAdmin=([^;]+)/)?.[1] as keyof Config["accounts"] | undefined;
  const id = name ? config.accounts[name] : undefined;
  if (!id) throw new ServiceError("Invalid test session", 401, "SESSION_INVALID");
  return { id, email: `${name}@example.test`, fullName: name!, platformRole: "user", tokenId: `fixture-${name}`,
    csrfHash: hashToken(config.csrf) } as Awaited<ReturnType<typeof AuthClient.getIdentity>>;
};

url.pathname = "/" + config.database;
await mongoose.connect(url.toString());
const { owner, lecturer, student, outsider } = config.accounts;
await Tenant.create([
  { _id: config.tenant, name: "Fixture tenant", code: `fx-${config.tenant}`, status: "active" },
  { _id: config.otherTenant, name: "Other tenant", code: `fx-${config.otherTenant}`, status: "active" }
]);
await TenantMembership.create([
  { tenantId: config.tenant, userId: owner, role: "tenant_owner" },
  { tenantId: config.tenant, userId: lecturer, role: "lecturer" },
  { tenantId: config.tenant, userId: student, role: "student" },
  { tenantId: config.otherTenant, userId: outsider, role: "tenant_owner" }
]);
await Course.create({ _id: config.course, tenantId: config.tenant, code: "FX-1", name: "Fixture", status: "active" });
await LecturerAssignment.create({ tenantId: config.tenant, courseId: config.course, userId: lecturer });
await CourseEnrollment.create({ tenantId: config.tenant, courseId: config.course, userId: student });

const app = express();
app.use(express.json());
app.use(reportingRoutes);
const server = createServer(app);
server.listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
if (!address || typeof address === "string") throw new Error("No loopback port");
process.stdout.write(JSON.stringify({ port: address.port }) + "\n");

process.stdin.resume();
await once(process.stdin, "end");
await new Promise<void>((done) => server.close(() => done()));
await mongoose.connection.dropDatabase();
await mongoose.disconnect();
