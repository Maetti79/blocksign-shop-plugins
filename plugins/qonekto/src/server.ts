import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { Qonekto, type QonektoConfig } from "./qonekto.ts";
import { root } from "./search.ts";

export function createApp(config: QonektoConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send: typeof fetch = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "AMEISE über Qonekto", path: root,
    recordLabel: "", idLabel: "Kunden-ID", verifySendOnRetry: true, archiveSizeLimit: sourceLimit, preview: true,
    documentHint: "Prüfen Sie das Original vor dem Versand. Nur PDFs bis 10 MiB sind möglich. Die Ablage in AMEISE erfolgt auf Wunsch intern.",
  }, store, blocksign, new Qonekto(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("QONEKTO", env);
  const config = {
    tenant: env.QONEKTO_TENANT ?? "", token: env.QONEKTO_API_TOKEN ?? "",
    origin: settings.origin, proxySecret: settings.proxySecret,
  };
  await new Qonekto(config).verifyTenant();
  if (checkOnly) return true;
  process.umask(0o077);
  const store = new Store(resolve(settings.directory), settings.key, "qonekto:" + config.tenant, "qonekto.sqlite");
  createApp(config, store, transport(settings.apiKey)).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
