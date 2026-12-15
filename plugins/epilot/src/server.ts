import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { Epilot, root, type EpilotConfig } from "./epilot.ts";

export function createApp(config: EpilotConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send: typeof fetch = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "epilot", path: root,
    recordLabel: "Vorgang", idLabel: "epilot-Entitäts-ID", verifySendOnRetry: true,
    archiveSizeLimit: sourceLimit, preview: true,
    documentHint: "Prüfen Sie das private epilot-PDF vor dem Versand. Die Rückablage erzeugt eine neue private Datei am selben Vorgang.",
  }, store, blocksign, new Epilot(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("EPILOT", env);
  const config = {
    accessToken: env.EPILOT_ACCESS_TOKEN ?? "", entitySchema: env.EPILOT_ENTITY_SCHEMA ?? "",
    fileAttribute: env.EPILOT_FILE_ATTRIBUTE ?? "", origin: settings.origin, proxySecret: settings.proxySecret,
  };
  const account = await new Epilot(config).verify();
  if (checkOnly) return true;
  process.umask(0o077);
  const store = new Store(resolve(settings.directory), settings.key, `epilot:${account}`, "epilot.sqlite");
  createApp(config, store, transport(settings.apiKey)).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
