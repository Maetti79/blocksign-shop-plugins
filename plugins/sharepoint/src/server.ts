import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { archiveLimit, environment } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { SharePoint, root, type SharePointConfig } from "./sharepoint.ts";

export function createApp(config: SharePointConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send: typeof fetch = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "Microsoft SharePoint", path: root,
    recordLabel: "Vertragsordner", idLabel: "SharePoint-Ordner-ID", idMaxLength: 200,
    verifySendOnRetry: true, preview: true, stableInvitationKey: true, archiveSizeLimit: archiveLimit,
    documentHint: "Prüfen Sie das PDF aus der fest konfigurierten Dokumentbibliothek. Die Empfängeradresse wird bewusst manuell eingegeben.",
  }, store, blocksign, new SharePoint(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("SHAREPOINT", env);
  const config: SharePointConfig = {
    tenantId: env.SHAREPOINT_TENANT_ID ?? "", clientId: env.SHAREPOINT_CLIENT_ID ?? "",
    clientSecret: env.SHAREPOINT_CLIENT_SECRET ?? "", siteId: env.SHAREPOINT_SITE_ID ?? "",
    driveId: env.SHAREPOINT_DRIVE_ID ?? "", sourceFolderId: env.SHAREPOINT_SOURCE_FOLDER_ID ?? "",
    archiveFolderId: env.SHAREPOINT_ARCHIVE_FOLDER_ID ?? "",
  };
  const sharepoint = new SharePoint(config);
  await sharepoint.verify();
  if (checkOnly) return true;
  process.umask(0o077);
  const namespace = `sharepoint:${config.tenantId}:${config.siteId}:${config.driveId}:${config.sourceFolderId}`;
  const store = new Store(resolve(settings.directory), settings.key, namespace, "sharepoint.sqlite");
  const server = createApp({ ...config, origin: settings.origin, proxySecret: settings.proxySecret }, store, transport(settings.apiKey));
  server.on("close", () => store.close());
  server.listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
