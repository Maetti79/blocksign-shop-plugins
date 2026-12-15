import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { Lexware, type LexwareConfig, organization, pacedFetch, root } from "./lexware.ts";

export function createApp(config: LexwareConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send = pacedFetch()) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "Lexware Office", path: root,
    recordLabel: "", idLabel: "Beleg", verifySendOnRetry: true,
  }, store, blocksign, new Lexware(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("LEXWARE_OFFICE", env);
  const apiKey = env.LEXWARE_OFFICE_API_KEY ?? "";
  const send = pacedFetch();
  const organizationId = await organization(apiKey, send);
  if (checkOnly) return true;
  process.umask(0o077);
  const store = new Store(resolve(settings.directory), settings.key, "lexware-office:" + organizationId, "lexware-office.sqlite");
  createApp({
    origin: settings.origin, proxySecret: settings.proxySecret, apiKey, organizationId,
  }, store, transport(settings.apiKey), send).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
