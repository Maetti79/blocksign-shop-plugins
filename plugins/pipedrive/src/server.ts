import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { Pipedrive, type PipedriveConfig } from "./pipedrive.ts";

export function createApp(config: PipedriveConfig & { origin: string; proxySecret: string }, store: Store, blocksign: ReturnType<typeof transport>, send = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "Pipedrive", path: "/pipedrive",
    recordLabel: "Deal", idLabel: "Pipedrive-Deal-ID", verifySendOnRetry: true,
  }, store, blocksign, new Pipedrive(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("PIPEDRIVE", env);
  const company = (env.PIPEDRIVE_COMPANY_HOST ?? "").toLowerCase();
  const apiToken = env.PIPEDRIVE_API_TOKEN ?? "";
  const downloadHosts = (env.PIPEDRIVE_DOWNLOAD_HOSTS ?? "").split(",").map((host) => host.trim()).filter(Boolean);
  if (checkOnly) {
    await new Pipedrive({company, apiToken, downloadHosts}).verifyAccount();
    return true;
  }
  process.umask(0o077);
  const store = new Store(resolve(settings.directory), settings.key, "pipedrive:" + company, "pipedrive.sqlite");
  createApp({
    origin: settings.origin, proxySecret: settings.proxySecret, company, apiToken, downloadHosts,
  }, store, transport(settings.apiKey)).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
