import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { Dolibarr, root, type DolibarrConfig } from "./dolibarr.ts";

export function createApp(config: DolibarrConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send: typeof fetch = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "Dolibarr", path: root,
    recordLabel: "Auftrag", idLabel: "Dolibarr-Auftrags-ID", idMaxLength: 15,
    verifySendOnRetry: true, preview: true,
    documentHint: "Wählen Sie ein PDF aus dem Dolibarr-Auftrag. Die Empfängeradresse stammt aus dem zugeordneten Geschäftspartner und muss bestätigt werden.",
  }, store, blocksign, new Dolibarr(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("DOLIBARR", env);
  const config = {
    baseUrl: env.DOLIBARR_BASE_URL ?? "", apiKey: env.DOLIBARR_API_KEY ?? "",
    entity: env.DOLIBARR_ENTITY, origin: settings.origin, proxySecret: settings.proxySecret,
  };
  const dolibarr = new Dolibarr(config);
  await dolibarr.verify();
  if (checkOnly) return true;
  process.umask(0o077);
  const store = new Store(resolve(settings.directory), settings.key, "dolibarr:" + dolibarr.namespace(), "dolibarr.sqlite");
  createApp(config, store, transport(settings.apiKey)).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
