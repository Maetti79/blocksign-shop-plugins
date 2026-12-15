import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { ErpNext, root, type FrappeConfig } from "./erpnext.ts";

export function createApp(config: FrappeConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send: typeof fetch = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "ERPNext", path: root,
    recordLabel: "", idLabel: "ERPNext-Dokument", verifySendOnRetry: true, archiveSizeLimit: sourceLimit, preview: true,
    documentHint: "Prüfen Sie das aus ERPNext erzeugte PDF vor dem Versand. Nur eingereichte, aktive Angebote und Verkaufsaufträge sind versendbar.",
  }, store, blocksign, new ErpNext(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("ERPNEXT", env);
  const config = {
    baseUrl: env.FRAPPE_BASE_URL ?? "", apiKey: env.FRAPPE_API_KEY ?? "", apiSecret: env.FRAPPE_API_SECRET ?? "",
    printFormat: env.FRAPPE_PRINT_FORMAT || "Standard", origin: settings.origin, proxySecret: settings.proxySecret,
  };
  const erp = new ErpNext(config);
  const user = await erp.verifyUser();
  if (checkOnly) return true;
  process.umask(0o077);
  const store = new Store(resolve(settings.directory), settings.key, `erpnext:${new URL(config.baseUrl).origin}:${user}`, "erpnext.sqlite");
  createApp(config, store, transport(settings.apiKey)).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
