import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { EasyVerein, root, type EasyVereinConfig } from "./easyverein.ts";

export function createApp(config: EasyVereinConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send: typeof fetch = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "easyVerein", path: root,
    recordLabel: "Mitglied", idLabel: "easyVerein-Mitglieds-ID", verifySendOnRetry: true,
    archiveSizeLimit: sourceLimit, preview: true, stableInvitationKey: true,
    documentHint: "Prüfen Sie den easyVerein-Mitgliedsantrag vor dem Versand. Die Rückablage ersetzt erst nach Abschluss die Antrags-PDF am selben Mitglied.",
  }, store, blocksign, new EasyVerein(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("EASYVEREIN", env);
  const config = { apiKey: env.EASYVEREIN_API_KEY ?? "", origin: settings.origin, proxySecret: settings.proxySecret };
  const account = await new EasyVerein(config).verify();
  if (checkOnly) return true;
  process.umask(0o077);
  const store = new Store(resolve(settings.directory), settings.key, `easyverein:${account}`, "easyverein.sqlite");
  createApp(config, store, transport(settings.apiKey)).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
