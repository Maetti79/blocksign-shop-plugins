import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { Paperless, root, type PaperlessConfig } from "./paperless.ts";

export function createApp(config: PaperlessConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send: typeof fetch = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "Paperless-ngx", path: root,
    recordLabel: "Dokument", idLabel: "Dokument-ID", idMaxLength: 10,
    verifySendOnRetry: true, stableInvitationKey: true, preview: true,
    documentHint: "Prüfen Sie die unveränderte Original-PDF. Die Empfängeradresse wird bewusst manuell eingegeben.",
    archiveActionText: "Bestätigtes PDF als neue Paperless-Version ablegen",
    archiveDoneText: "Bestätigtes PDF wurde als neue Version abgelegt und per SHA-256 geprüft.",
    archivePendingText: "Paperless-ngx verarbeitet die neue Version noch. Ablage erneut prüfen.",
  }, store, blocksign, new Paperless(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("PAPERLESS_NGX", env);
  const config = {
    apiUrl: env.PAPERLESS_NGX_API_URL ?? "", apiToken: env.PAPERLESS_NGX_API_TOKEN ?? "",
    origin: settings.origin, proxySecret: settings.proxySecret,
  };
  const paperless = new Paperless(config);
  await paperless.verify();
  if (checkOnly) return true;
  process.umask(0o077);
  const namespace = `paperless-ngx:${new URL(config.apiUrl).origin}${new URL(config.apiUrl).pathname}`;
  const store = new Store(resolve(settings.directory), settings.key, namespace, "paperless-ngx.sqlite");
  createApp(config, store, transport(settings.apiKey)).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
