// Fixture-only bootstrap. Root never becomes the runtime application's credential.
let ready = false;
for (let attempt = 0; attempt < 90 && !ready; attempt++) {
  try {
    const connection = new Mongo("mongodb://mongo:27017/?directConnection=true");
    const admin = connection.getDB("admin");
    admin.auth(process.env.MONGO_USERNAME, process.env.MONGO_PASSWORD);
    let status;
    try { status = admin.runCommand({ replSetGetStatus: 1 }); }
    catch (error) { if (error.code !== 94) throw error; status = { code: 94 }; }
    if (status.code === 94) {
      const initialized = admin.runCommand({ replSetInitiate: { _id: "gateway-rs", members: [{ _id: 0, host: "mongo:27017" }] } });
      if (!initialized.ok) throw new Error("Replica initialization failed");
    }
    ready = admin.runCommand({ hello: 1 }).isWritablePrimary === true;
  } catch {}
  if (!ready) sleep(1000);
}
if (!ready) throw new Error("Fixture Mongo primary not ready");
const connection = new Mongo("mongodb://mongo:27017/?directConnection=true");
connection.getDB("admin").auth(process.env.MONGO_USERNAME, process.env.MONGO_PASSWORD);
const database = connection.getDB("auth_gateway");
const existing = database.getUser(process.env.AUTH_MONGO_USERNAME);
if (!existing) {
  database.createUser({ user: process.env.AUTH_MONGO_USERNAME, pwd: process.env.AUTH_MONGO_PASSWORD,
    roles: [{ role: "readWrite", db: "auth_gateway" }] });
} else if (existing.roles.length !== 1 || existing.roles[0].role !== "readWrite" || existing.roles[0].db !== "auth_gateway") {
  throw new Error("Fixture application roles differ; refusing existing broad credentials");
}
const verification = new Mongo("mongodb://mongo:27017/?directConnection=true");
verification.getDB("auth_gateway").auth(process.env.AUTH_MONGO_USERNAME, process.env.AUTH_MONGO_PASSWORD);
verification.getDB("auth_gateway").getCollection("readiness_probe").findOne({});
print("Gateway fixture Mongo application account ready");
