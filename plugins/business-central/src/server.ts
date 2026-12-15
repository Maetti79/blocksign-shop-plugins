import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { BusinessCentral, root, type BusinessCentralConfig } from "./business-central.ts";

export function createApp(config: BusinessCentralConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send: typeof fetch = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "Business Central", path: root,
    recordLabel: "", idLabel: "Angebots-ID", verifySendOnRetry: true, preview: true,
    documentHint: "Prüfen Sie das aktuell aus Business Central erzeugte Angebots-PDF vor dem Versand. Nur Angebote im Status Draft oder Sent sind versendbar.",
  }, store, blocksign, new BusinessCentral(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("BUSINESS_CENTRAL", env);
  const config = {
    tenantId: env.BUSINESS_CENTRAL_TENANT_ID ?? "", clientId: env.BUSINESS_CENTRAL_CLIENT_ID ?? "",
    clientSecret: env.BUSINESS_CENTRAL_CLIENT_SECRET ?? "", environment: env.BUSINESS_CENTRAL_ENVIRONMENT ?? "production",
    companyId: env.BUSINESS_CENTRAL_COMPANY_ID ?? "", language: env.BUSINESS_CENTRAL_LANGUAGE ?? "de-DE",
    origin: settings.origin, proxySecret: settings.proxySecret,
  };
  const business = new BusinessCentral(config);
  const company = await business.verify();
  if (checkOnly) return true;
  process.umask(0o077);
  const namespace = `business-central:${config.tenantId}/${config.environment}/${company}`;
  const store = new Store(resolve(settings.directory), settings.key, namespace, "business-central.sqlite");
  createApp(config, store, transport(settings.apiKey)).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
