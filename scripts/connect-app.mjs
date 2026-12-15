import { cli } from "./packages/typescript/src/connect-cli.ts";
import { readPrivate } from "./packages/typescript/src/connect.ts";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const {integration} = JSON.parse(readFile("package.json"));
function readFile(name) {
  return readFileSync(new URL(name, import.meta.url), "utf8");
}
const args = process.argv.slice(2);
const entry = new URL("./plugins/" + integration + "/src/server.ts", import.meta.url);
async function checkProvider(env) {
  if (integration === "shopify") {
    const {loadConfig} = await import("./plugins/shopify/src/config.ts");
    const {shopify} = await import("./plugins/shopify/src/shopify.ts");
    await shopify(loadConfig(env)).verifyShop();
    return true;
  }
  return (await import(entry)).start(env, true);
}
if (args[0] !== "start") await cli(args, integration, checkProvider);
else {
  const file = resolve(process.env.BLOCKSIGN_CONNECT_FILE || join(homedir(), ".config", "blocksign", integration, "connection.json"));
  const app = file + ".app.json";
  const config = existsSync(app) ? JSON.parse(readPrivate(app)) : {};
  const prefix = integration.toUpperCase().replaceAll("-", "_") + "_";
  for (const [key,value] of Object.entries(config)) {
    if ((key.startsWith(prefix) || (integration === "erpnext" && key.startsWith("FRAPPE_")) ||
        (integration === "shopify" && key === "BLOCKSIGN_SHOPIFY_CONFIG")) && typeof value === "string")
      process.env[key] ??= value;
  }
  if (!process.env.BLOCKSIGN_ESIGN_API_KEY) process.env.BLOCKSIGN_CONNECT_FILE = file;
  const child = spawn(process.execPath, [fileURLToPath(entry)], {stdio:"inherit"});
  for (const signal of ["SIGTERM","SIGINT"]) process.on(signal, () => child.kill(signal));
  child.on("exit", code => { process.exitCode = code ?? 1; });
}
