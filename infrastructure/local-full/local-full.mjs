#!/usr/bin/env node
// Chạy toàn bộ hệ thống trên máy phát triển. Mật khẩu, khóa và chứng chỉ được sinh riêng cho
// từng máy, lưu trong .test-data/local-full/ (Git bỏ qua). Script không in giá trị bí mật ra màn hình.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");
const dataDir = () => resolve(process.env.LOCAL_FULL_DATA || join(repo, ".test-data/local-full"));
const composeFile = join(here, "compose.yaml");

const hex = (bytes = 32) => randomBytes(bytes).toString("hex");

export function createEnv({ data, webPort = 8080, ai = false, subnet = "10.245.20" }) {
  const gatewayTenantToken = hex();
  const origins = [`http://localhost:${webPort}`, `http://127.0.0.1:${webPort}`, "https://kong:8443"];
  return {
    // Máy
    COMPOSE_PROJECT_NAME: "eduassist-local",
    LOCAL_FULL_DATA: data,
    WEB_PORT: String(webPort),
    DOCUMENT_INDEXING: String(ai),
    GATEWAY_SUBNET: `${subnet}.0/24`,
    // Địa chỉ cấp tự động nằm ở nửa trên, để không container nào chiếm IP cố định của Kong và OPA.
    GATEWAY_IP_RANGE: `${subnet}.128/25`,
    KONG_IP: `${subnet}.50`,
    OPA_IP: `${subnet}.3`,
    KONG_IMAGE: "kong:3.9.1@sha256:76c14b93e989f7f4418039f7f9789ca32564016211c86ac1a18022f4788e7b9c",
    OPA_IMAGE: "openpolicyagent/opa:1.3.0@sha256:e02dc1957f7a4195f0724762269dfe3309f13344629e0c926316a7cf72233af5",
    // Tài khoản quản trị nền tảng
    SUPER_ADMIN_ID: hex(12),
    SUPER_ADMIN_EMAIL: "admin@local.example.com",
    SUPER_ADMIN_PASSWORD: hex(16),
    // Cơ sở dữ liệu, hàng đợi, kho tệp
    MONGO_ROOT_USER: "root",
    MONGO_ROOT_PASS: hex(),
    MONGO_REPLICA_KEY: hex(),
    AUTH_MONGO_USER: "auth_app",
    AUTH_MONGO_PASS: hex(),
    TENANT_MONGO_USER: "tenant_app",
    TENANT_MONGO_PASS: hex(),
    DOC_MONGO_USER: "document_app",
    DOC_MONGO_PASS: hex(),
    CHAT_MONGO_USER: "chat_app",
    CHAT_MONGO_PASS: hex(),
    NOTIF_MONGO_USER: "notification_app",
    NOTIF_MONGO_PASS: hex(),
    REDIS_PASSWORD: hex(),
    S3_ACCESS_KEY: `local${hex(8)}`,
    S3_SECRET_KEY: hex(),
    // Khóa và token giữa các service
    JWT_SECRET: hex(),
    AUTH_MFA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    AUTH_TENANT_TOKEN: hex(),
    GATEWAY_TENANT_TOKEN: gatewayTenantToken,
    GATEWAY_UPLOAD_CONFIG: Buffer.from(JSON.stringify({ token: gatewayTenantToken, origins })).toString("base64"),
    DOCUMENT_SERVICE_TOKEN: hex(),
    CHAT_SERVICE_TOKEN: hex(),
    DOCUMENT_REPORTING_TOKEN: hex(),
    CHAT_REPORTING_TOKEN: hex(),
    TENANT_NOTIFICATION_TOKEN: hex(),
    DOC_NOTIFICATION_TOKEN: hex(),
    CHAT_RETRIEVAL_TOKEN: hex(),
    CHAT_HMAC_KEY: hex(),
    RETRIEVAL_TENANT_TOKEN: hex(),
    RETRIEVAL_DOCUMENT_TOKEN: hex(),
    // Tự điền: mô hình trả lời của Hỏi đáp AI (bất kỳ API tương thích OpenAI) và email.
    // Chat chỉ báo sẵn sàng khi cả bốn giá trị có nội dung, và gateway chờ chat. Giá trị giữ chỗ
    // trỏ tới tên miền không tồn tại để hệ thống vẫn khởi động được khi chưa có API key.
    CHAT_LLM_BASE_URL: "http://llm-not-configured.invalid/v1",
    CHAT_LLM_MODEL: "not-configured",
    CHAT_LLM_API_KEY: "not-configured",
    CHAT_LLM_API_ACCESS_TOKEN: hex(),
    CHAT_OPENAI_API_KEY: "",
    SMTP_URL: "",
    MAIL_FROM: "",
  };
}

export const formatEnv = (env) => Object.entries(env).map(([key, value]) => `${key}=${value}`).join("\n") + "\n";

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: "inherit", cwd: repo, ...options });
  if (result.error) throw new Error(`Không chạy được "${command}": ${result.error.message}`);
  if (result.status !== 0) throw new Error(`"${command}" kết thúc với mã ${result.status}`);
  return result.stdout ?? "";
}

function readEnv() {
  const file = join(dataDir(), ".env");
  if (!existsSync(file)) throw new Error("Chưa có cấu hình. Chạy: node infrastructure/local-full/local-full.mjs init");
  return Object.fromEntries(readFileSync(file, "utf8").split("\n")
    .filter((line) => line && !line.startsWith("#") && line.includes("="))
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1).trim()]));
}

/** Containers run as their own users, so the mounted repo files must be readable by everyone. */
function makeReadable(path) {
  const stat = statSync(path);
  chmodSync(path, stat.mode | (stat.isDirectory() ? 0o755 : 0o644));
  if (stat.isDirectory()) for (const name of readdirSync(path)) makeReadable(join(path, name));
}
const mounted = ["infrastructure/gateway/kong/kong.yml", "infrastructure/gateway/opa/policies", "infrastructure/sandbox/s3-init.sh",
  "infrastructure/sandbox/qwen_cpu_fixture.py", "infrastructure/sandbox/qwen_smoke.py", "infrastructure/local-full/mongo-init.js", "scripts"];

function init(args) {
  const data = dataDir();
  const envFile = join(data, ".env");
  if (existsSync(envFile)) throw new Error(`Đã có cấu hình ở ${envFile}; không ghi đè vì dữ liệu cũ sẽ không mở được.`);
  const unknown = args.filter((arg) => !/^(--ai|--web-port=.*|--subnet=.*)$/.test(arg));
  if (unknown.length) throw new Error(`Không hiểu tham số: ${unknown.join(" ")}. Dùng --ai, --web-port=8080, --subnet=10.245.20`);
  const port = args.find((arg) => arg.startsWith("--web-port="))?.split("=")[1] ?? "8080";
  const subnet = args.find((arg) => arg.startsWith("--subnet="))?.split("=")[1] ?? "10.245.20";
  if (!/^\d{2,5}$/.test(port) || !/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(subnet)) throw new Error("Dùng --web-port=8080 và --subnet=10.245.20");
  assertNoOldData(run("docker", ["volume", "ls", "-q"], { stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" }).split("\n"));
  mkdirSync(data, { recursive: true, mode: 0o700 });
  chmodSync(data, 0o700);
  run("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "3650", "-subj", "/CN=kong",
    "-addext", "subjectAltName=DNS:kong,DNS:localhost,IP:127.0.0.1",
    "-keyout", join(data, "key.pem"), "-out", join(data, "cert.pem")], { stdio: "ignore" });
  // The files are mounted one by one; the directory itself stays private to this user.
  for (const name of ["key.pem", "cert.pem"]) chmodSync(join(data, name), 0o644);
  writeFileSync(envFile, formatEnv(createEnv({ data, webPort: Number(port), ai: args.includes("--ai"), subnet })), { mode: 0o600, flag: "wx" });
  console.log(`Đã tạo cấu hình trong ${data}\nEmail và mật khẩu quản trị: SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD trong tệp .env đó.`);
}

/** New passwords cannot open a database created with the old ones, and the project name is shared. */
export function assertNoOldData(volumes, project = "eduassist-local") {
  if (!volumes.includes(`${project}_mongo-data`)) return;
  throw new Error(`Máy này đã có dữ liệu của một lần chạy trước (volume ${project}_mongo-data), mật khẩu mới sẽ không mở được.\n`
    + "Dùng lại thư mục .test-data/local-full/ cũ (hoặc chạy ở bản clone đã tạo nó), hay xóa dữ liệu cũ theo mục \"Làm lại từ đầu\" trong README.");
}

/** A variable exported in the shell would silently override the generated .env file, so drop those. */
export function composeEnvironment(source, environment = process.env, data) {
  const child = { ...environment };
  for (const [, name] of source.replace(/\$\$/g, "").matchAll(/\$\{([A-Z0-9_]+)/g)) delete child[name];
  // Đường dẫn ghi trong .env có thể đã cũ nếu thư mục cấu hình được chép sang chỗ khác.
  if (data) child.LOCAL_FULL_DATA = data;
  return child;
}

function compose(args, { profiles, capture = false } = {}) {
  const env = readEnv();
  const selected = profiles ?? (env.DOCUMENT_INDEXING === "true" ? ["retrieval", "embedding"] : []);
  return run("docker", ["compose", "--env-file", join(dataDir(), ".env"), "-f", composeFile,
    ...selected.flatMap((name) => ["--profile", name]), ...args], {
    env: composeEnvironment(readFileSync(composeFile, "utf8"), process.env, dataDir()),
    ...(capture ? { stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" } : {}),
  });
}

/** Each organisation needs its storage ledger once; the repo creates it only through this script. */
function initStorage() {
  const list = 'mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin '
    + `--eval 'db.getSiblingDB("tenant_db").tenants.find({deleted:false},{_id:1}).forEach(t => print(t._id.toString()))'`;
  const found = compose(["exec", "-T", "mongo", "sh", "-c", list], { capture: true }).split("\n").filter((id) => /^[a-f0-9]{24}$/.test(id));
  if (!found.length) return console.log("Chưa có tổ chức nào. Tạo tổ chức trên web rồi chạy lại.");
  for (const id of found) compose(["run", "--rm", "--no-deps", "--entrypoint", "/bin/sh", "migrate", "-ec",
    'STORAGE_MIGRATION_URI="$DOCUMENT_URI" node scripts/storage-quota-migrate.mjs "$1" --apply --uploads-paused', "sh", id]);
}

export const buildOrder = (ai) => ["s3", "s3-init", "auth-service", "tenant-service", "notification-service", "migrate",
  "document-service", "chat-service", ...(ai ? ["retrieval-service"] : []), "kong", "web"];

function main(command, args) {
  if (command === "init") return init(args);
  if (command === "build") {
    // One service at a time: building everything together can exhaust memory.
    const services = args.length ? args : buildOrder(readEnv().DOCUMENT_INDEXING === "true");
    for (const service of services) compose(["build", service]);
    return;
  }
  if (command === "up") {
    for (const path of mounted) makeReadable(join(repo, path));
    // migrate chạy lại mỗi lần `up` và đòi hỏi không ai đang ghi bộ đếm hạn mức.
    compose(["stop", "tenant-service"]);
    compose(["up", "-d", "--no-build"]);
    // Kong và OPA chỉ đọc cấu hình lúc khởi động; tạo lại để nhận thay đổi sau `git pull`.
    return compose(["up", "-d", "--no-build", "--no-deps", "--force-recreate", "--wait", "opa", "kong"]);
  }
  if (command === "init-storage") return initStorage();
  if (command === "download-model") return compose(["run", "--rm", "embedding-download"], { profiles: ["embedding-download"] });
  if (command === "down") return compose(["down"]); // Volumes, and so all data, are kept.
  if (command === "status") return compose(["ps"]);
  if (command === "logs") return compose(["logs", "--tail", "100", ...args]);
  throw new Error("Lệnh: init [--ai] [--web-port=8080] [--subnet=10.245.20] | build [service...] | download-model | up | init-storage | status | logs [service] | down");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(process.argv[2], process.argv.slice(3)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
