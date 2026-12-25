import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { loadEnv, type Plugin } from "vite";
import { readdirSync, readFileSync } from "node:fs";
import { resolveGatewayOrigin } from "./src/shared/api/gatewayConfig.ts";

/** pdf.js fetches these by name at run time, so they keep their names under a folder for its version. */
function pdfjsFiles(): Plugin {
  const root = new URL("./node_modules/pdfjs-dist/", import.meta.url);
  return {
    name: "pdfjs-files",
    apply: "build",
    generateBundle() {
      const { version } = JSON.parse(readFileSync(new URL("package.json", root), "utf8")) as { version: string };
      for (const folder of ["wasm", "cmaps", "standard_fonts"]) {
        for (const name of readdirSync(new URL(`${folder}/`, root))) {
          // Scripting in PDFs is never enabled.
          if (name.startsWith("quickjs")) continue;
          this.emitFile({ type: "asset", fileName: `pdfjs-${version}/${folder}/${name}`, source: readFileSync(new URL(`${folder}/${name}`, root)) });
        }
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ["VITE_", "DEV_"]);
  if (env.VITE_PUBLIC_API_BASE_URL?.trim()) resolveGatewayOrigin(env.VITE_PUBLIC_API_BASE_URL, "");
  const target = env.DEV_GATEWAY_UPSTREAM?.trim() ? resolveGatewayOrigin(env.DEV_GATEWAY_UPSTREAM, "") : undefined;
  const certFile = env.DEV_TLS_CERT_FILE?.trim();
  const keyFile = env.DEV_TLS_KEY_FILE?.trim();
  if (Boolean(certFile) !== Boolean(keyFile)) throw new Error("Set both DEV_TLS_CERT_FILE and DEV_TLS_KEY_FILE for HTTPS development.");
  let https;
  if (certFile && keyFile) {
    try { https = { cert: readFileSync(certFile), key: readFileSync(keyFile) }; }
    catch { throw new Error("DEV_TLS_CERT_FILE and DEV_TLS_KEY_FILE must point to readable local certificate/key files."); }
  }
  return {
    plugins: [react(), pdfjsFiles()],
    server: {
      https,
      proxy: target ? { "/api": { target, changeOrigin: true, secure: true } } : undefined,
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      include: ["src/**/*.test.{ts,tsx}"],
      css: true,
      clearMocks: true,
    },
  };
});
