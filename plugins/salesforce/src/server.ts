import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { archiveLimit, environment } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { Salesforce, root, type SalesforceConfig } from "./salesforce.ts";

export function createApp(config: SalesforceConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send: typeof fetch = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "Salesforce", path: root,
    recordLabel: "Opportunity", idLabel: "Salesforce-Opportunity-ID", idMaxLength: 18,
    verifySendOnRetry: true, preview: true, stableInvitationKey: true, archiveSizeLimit: archiveLimit,
    documentHint: "Prüfen Sie das PDF aus Salesforce Files. Die Empfängeradresse wird bewusst manuell eingegeben.",
  }, store, blocksign, new Salesforce(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("SALESFORCE", env);
  const config: SalesforceConfig = {
    loginUrl: env.SALESFORCE_LOGIN_URL ?? "", clientId: env.SALESFORCE_CLIENT_ID ?? "",
    clientSecret: env.SALESFORCE_CLIENT_SECRET ?? "",
  };
  const salesforce = new Salesforce(config);
  const organization = await salesforce.verifyAccount();
  if (checkOnly) return true;
  process.umask(0o077);
  const store = new Store(resolve(settings.directory), settings.key, `salesforce:${organization}:${config.clientId}`, "salesforce.sqlite");
  const server = createApp({ ...config, origin: settings.origin, proxySecret: settings.proxySecret }, store, transport(settings.apiKey));
  server.on("close", () => store.close());
  server.listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
