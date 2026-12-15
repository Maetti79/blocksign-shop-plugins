import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { attachmentLimit, root, SmartRecruiters, type SmartRecruitersConfig } from "./smartrecruiters.ts";

export function createApp(config: SmartRecruitersConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send: typeof fetch = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "SmartRecruiters", path: root,
    recordLabel: "Bewerbung", idLabel: "Kandidaten-ID~Job-ID", idMaxLength: 257, verifySendOnRetry: true,
    archiveSizeLimit: attachmentLimit, preview: true,
    documentHint: "Prüfen Sie das PDF im Kontext dieser Bewerbung. Die bestätigte Fassung wird als neuer GENERIC_FILE-Anhang derselben Bewerbung abgelegt.",
  }, store, blocksign, new SmartRecruiters(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("SMARTRECRUITERS", env);
  const config = {
    clientId: env.SMARTRECRUITERS_CLIENT_ID ?? "", clientSecret: env.SMARTRECRUITERS_CLIENT_SECRET ?? "",
    origin: settings.origin, proxySecret: settings.proxySecret,
  };
  const account = await new SmartRecruiters(config).verify();
  if (checkOnly) return true;
  process.umask(0o077);
  const store = new Store(resolve(settings.directory), settings.key, `smartrecruiters:${account}`, "smartrecruiters.sqlite");
  createApp(config, store, transport(settings.apiKey)).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
