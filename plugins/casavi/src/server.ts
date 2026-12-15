import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { Casavi, root, type CasaviConfig } from "./casavi.ts";

export function createApp(config: CasaviConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send: typeof fetch = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "casavi", path: root,
    recordLabel: "Ticket", idLabel: "Ticket-Referenz-ID", idMaxLength: 160,
    verifySendOnRetry: true, preview: true, archiveSizeLimit: sourceLimit,
    documentHint: "Prüfen Sie die PDF-Anlage aus dem fest konfigurierten Objekt. Die Kontaktadresse aus dem Ticket muss vor dem Versand bestätigt werden.",
  }, store, blocksign, new Casavi(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("CASAVI", env);
  const config = {
    apiUrl: env.CASAVI_API_URL ?? "https://api.mycasavi.com/v1/",
    apiKey: env.CASAVI_API_KEY ?? "", apiSecret: env.CASAVI_API_SECRET ?? "",
    propertyId: env.CASAVI_PROPERTY_ID ?? "", origin: settings.origin, proxySecret: settings.proxySecret,
  };
  const casavi = new Casavi(config);
  await casavi.verify();
  if (checkOnly) return true;
  process.umask(0o077);
  const namespace = `casavi:${new URL(config.apiUrl).origin}:${config.propertyId}`;
  const store = new Store(resolve(settings.directory), settings.key, namespace, "casavi.sqlite");
  createApp(config, store, transport(settings.apiKey)).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
