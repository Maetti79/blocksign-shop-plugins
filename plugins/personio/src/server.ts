import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { Personio, root, type PersonioConfig } from "./personio.ts";

export function createApp(config: PersonioConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send: typeof fetch = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "Personio", path: root,
    recordLabel: "Mitarbeiter", idLabel: "Personio-Personen-ID", verifySendOnRetry: true,
    archiveSizeLimit: sourceLimit, preview: true, stableInvitationKey: true,
    documentHint: "Prüfen Sie das Personio-Dokument vor dem Versand. Nur PDFs mit abgeschlossenem Virenscan werden angeboten.",
  }, store, blocksign, new Personio(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("PERSONIO", env);
  const config = {
    clientId: env.PERSONIO_CLIENT_ID ?? "", clientSecret: env.PERSONIO_CLIENT_SECRET ?? "",
    archiveCategory: env.PERSONIO_ARCHIVE_CATEGORY_ID ?? "", sourceCategory: env.PERSONIO_SOURCE_CATEGORY_ID || undefined,
    origin: settings.origin, proxySecret: settings.proxySecret,
  };
  const account = await new Personio(config).verify();
  if (checkOnly) return true;
  process.umask(0o077);
  const store = new Store(resolve(settings.directory), settings.key, `personio:${account}`, "personio.sqlite");
  createApp(config, store, transport(settings.apiKey)).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
