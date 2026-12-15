import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { Rentman, root, type RentmanConfig } from "./rentman.ts";

export function createApp(config: RentmanConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send: typeof fetch = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "Rentman", path: root,
    recordLabel: "Projekt", idLabel: "Projekt-ID", idMaxLength: 15,
    verifySendOnRetry: true, preview: true,
    documentHint: "Prüfen Sie das PDF aus dem Rentman-Projekt. Die Empfängeradresse stammt aus dem zugeordneten Kundenkontakt und muss vor dem Versand bestätigt werden.",
    archiveActionText: "Nachweis in Rentman vermerken",
    archiveDoneText: "Bestätigtes PDF und Audit-Trail bleiben über BlockSign abrufbar; SHA-256-Nachweis in Rentman vermerkt.",
    archivePendingText: "Rentman-Nachweis noch nicht bestätigt.",
  }, store, blocksign, new Rentman(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("RENTMAN", env);
  const config = {
    apiUrl: env.RENTMAN_API_URL ?? "https://api.rentman.net/",
    apiToken: env.RENTMAN_API_TOKEN ?? "",
    evidenceField: env.RENTMAN_BLOCKSIGN_FIELD ?? "",
    origin: settings.origin, proxySecret: settings.proxySecret,
  };
  const rentman = new Rentman(config);
  await rentman.verify();
  if (checkOnly) return true;
  process.umask(0o077);
  const instance = new URL(config.apiUrl);
  instance.pathname = instance.pathname.replace(/\/+$/, "") + "/";
  const namespace = `rentman:${instance.href}${config.evidenceField}`;
  const store = new Store(resolve(settings.directory), settings.key, namespace, "rentman.sqlite");
  createApp(config, store, transport(settings.apiKey)).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
