import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { OpenProject, root, type OpenProjectConfig } from "./openproject.ts";

export function createApp(config: OpenProjectConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send: typeof fetch = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "OpenProject", path: root,
    recordLabel: "Arbeitspaket", idLabel: "Arbeitspaket-ID", idMaxLength: 15,
    verifySendOnRetry: true, preview: true,
    documentHint: "Prüfen Sie die PDF-Anlage aus dem fest konfigurierten Projekt. Die Empfängeradresse wird bewusst manuell eingegeben, weil OpenProject-Arbeitspakete kein einheitliches Empfängerfeld besitzen.",
  }, store, blocksign, new OpenProject(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("OPENPROJECT", env);
  const config = {
    baseUrl: env.OPENPROJECT_BASE_URL ?? "", apiToken: env.OPENPROJECT_API_TOKEN ?? "",
    workspaceId: Number(env.OPENPROJECT_WORKSPACE_ID ?? ""),
    origin: settings.origin, proxySecret: settings.proxySecret,
  };
  const openProject = new OpenProject(config);
  await openProject.verify();
  if (checkOnly) return true;
  process.umask(0o077);
  const instance = new URL(config.baseUrl);
  instance.pathname = instance.pathname.replace(/\/+$/, "") + "/";
  const namespace = `openproject:${instance.href}${config.workspaceId}`;
  const store = new Store(resolve(settings.directory), settings.key, namespace, "openproject.sqlite");
  createApp(config, store, transport(settings.apiKey)).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
