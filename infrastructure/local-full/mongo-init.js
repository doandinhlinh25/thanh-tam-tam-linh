const adminUri = `mongodb://${encodeURIComponent(process.env.MONGO_ROOT_USER)}:${encodeURIComponent(process.env.MONGO_ROOT_PASS)}@mongo:27017/admin?authSource=admin&directConnection=true`;
const conn = new Mongo(adminUri);
const adminDb = conn.getDB("admin");

try {
  adminDb.runCommand({ replSetGetStatus: 1 });
} catch {
  adminDb.runCommand({ replSetInitiate: { _id: "main-rs", members: [{ _id: 0, host: "mongo:27017" }] } });
}

for (let i = 0; i < 60; i++) {
  try {
    const h = adminDb.runCommand({ hello: 1 });
    if (h.isWritablePrimary) break;
  } catch {}
  sleep(500);
}

const accounts = [
  { db: "auth_db", user: process.env.AUTH_MONGO_USER, pwd: process.env.AUTH_MONGO_PASS },
  { db: "tenant_db", user: process.env.TENANT_MONGO_USER, pwd: process.env.TENANT_MONGO_PASS },
  { db: "document_db", user: process.env.DOC_MONGO_USER, pwd: process.env.DOC_MONGO_PASS },
  { db: "chat_db", user: process.env.CHAT_MONGO_USER, pwd: process.env.CHAT_MONGO_PASS },
  { db: "notification_db", user: process.env.NOTIF_MONGO_USER, pwd: process.env.NOTIF_MONGO_PASS }
];

for (const acc of accounts) {
  const target = conn.getDB(acc.db);
  const existing = target.getUser(acc.user);
  if (!existing) {
    target.createUser({ user: acc.user, pwd: acc.pwd, roles: [{ role: "readWrite", db: acc.db }] });
  } else {
    target.updateUser(acc.user, { pwd: acc.pwd, roles: [{ role: "readWrite", db: acc.db }] });
  }
}
print("mongo-init complete");
