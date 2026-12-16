// Only the isolated fixture's Mongo container has this file and root credential.
const mode = process.env.GATEWAY_TEST_MONGO_FAULT;
if (!["on", "off"].includes(mode)) throw new Error("Unknown fixture Mongo fault mode");
try {
  const connection = new Mongo("mongodb://mongo:27017/?directConnection=true");
  const admin = connection.getDB("admin");
  admin.auth(process.env.MONGO_INITDB_ROOT_USERNAME, process.env.MONGO_INITDB_ROOT_PASSWORD);
  const result = admin.runCommand({ configureFailPoint: "failCommand", mode: mode === "on" ? "alwaysOn" : "off",
    data: { failCommands: ["aggregate"], appName: "gateway-tenant-service", errorCode: 2 } });
  if (!result.ok) throw new Error();
  print("Tenant fixture Mongo fault " + mode);
} catch { throw new Error("Fixture Mongo fault control failed"); }
