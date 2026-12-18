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
for (const [name, username, password] of [
  ["auth_gateway", process.env.AUTH_MONGO_USERNAME, process.env.AUTH_MONGO_PASSWORD],
  ["tenant_gateway", process.env.TENANT_MONGO_USERNAME, process.env.TENANT_MONGO_PASSWORD],
  ["document_gateway", process.env.DOCUMENT_MONGO_USERNAME, process.env.DOCUMENT_MONGO_PASSWORD]
]) {
  const database = connection.getDB(name);
  const existing = database.getUser(username);
  if (!existing) database.createUser({ user: username, pwd: password, roles: [{ role: "readWrite", db: name }] });
  else if (existing.roles.length !== 1 || existing.roles[0].role !== "readWrite" || existing.roles[0].db !== name)
    throw new Error("Fixture application roles differ; refusing existing broad credentials");
  const verification = new Mongo("mongodb://mongo:27017/?directConnection=true");
  verification.getDB(name).auth(username, password);
  verification.getDB(name).getCollection("readiness_probe").findOne({});
}
print("Gateway fixture Mongo application account ready");
