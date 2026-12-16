import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { Weclapp, root, type WeclappConfig } from "./weclapp.ts";

export function createApp(config: WeclappConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send: typeof fetch = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "weclapp", path: root,
    recordLabel: "Angebot", idLabel: "Angebots-ID", idMaxLength: 20,
    verifySendOnRetry: true, stableInvitationKey: true, preview: true,
    documentHint: "Prüfen Sie das aktuelle weclapp-Angebots-PDF. Eine eindeutige Empfängeradresse aus dem Angebot wird vorbelegt und muss vor dem Versand bestätigt werden.",
    archiveActionText: "Bestätigtes PDF in weclapp ablegen",
    archiveDoneText: "Bestätigtes PDF wurde am ursprünglichen weclapp-Angebot abgelegt und per SHA-256 geprüft.",
    archivePendingText: "weclapp-Ablage noch nicht bestätigt.",
  }, store, blocksign, new Weclapp(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("WECLAPP", env);
  const config = {
    apiUrl: env.WECLAPP_API_URL ?? "", apiToken: env.WECLAPP_API_TOKEN ?? "",
    origin: settings.origin, proxySecret: settings.proxySecret,
  };
  const weclapp = new Weclapp(config);
  await weclapp.verify();
  if (checkOnly) return true;
  process.umask(0o077);
  const namespace = `weclapp:${new URL(config.apiUrl).origin}`;
  const store = new Store(resolve(settings.directory), settings.key, namespace, "weclapp.sqlite");
  createApp(config, store, transport(settings.apiKey)).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
