import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { archiveLimit, environment } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { JiraCloud, root, type JiraCloudConfig } from "./jira-cloud.ts";

export function createApp(config: JiraCloudConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send: typeof fetch = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "Jira Cloud", path: root,
    recordLabel: "Vorgang", idLabel: "Jira-Vorgangsschlüssel", idMaxLength: 26,
    verifySendOnRetry: true, preview: true, stableInvitationKey: true, archiveSizeLimit: archiveLimit,
    documentHint: "Prüfen Sie die PDF-Anlage des fest konfigurierten Jira-Projekts. Die Empfängeradresse wird bewusst manuell eingegeben.",
  }, store, blocksign, new JiraCloud(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("JIRA_CLOUD", env);
  const config: JiraCloudConfig = {
    baseUrl: env.JIRA_CLOUD_BASE_URL ?? "", email: env.JIRA_CLOUD_EMAIL ?? "",
    apiToken: env.JIRA_CLOUD_API_TOKEN ?? "", accountId: env.JIRA_CLOUD_ACCOUNT_ID ?? "",
    projectKey: env.JIRA_CLOUD_PROJECT_KEY ?? "",
  };
  const jira = new JiraCloud(config);
  await jira.verify();
  if (checkOnly) return true;
  process.umask(0o077);
  const namespace = `jira-cloud:${new URL(config.baseUrl).origin}:${config.accountId}:${config.projectKey.toUpperCase()}`;
  const store = new Store(resolve(settings.directory), settings.key, namespace, "jira-cloud.sqlite");
  const instance = createApp({ ...config, origin: settings.origin, proxySecret: settings.proxySecret },
    store, transport(settings.apiKey));
  instance.on("close", () => store.close());
  instance.listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
