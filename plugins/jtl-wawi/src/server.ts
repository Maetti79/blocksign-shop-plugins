import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { Jtl, type JtlConfig } from "./jtl.ts";

export function createApp(config: JtlConfig & { origin: string; proxySecret: string }, store: Store, blocksign: ReturnType<typeof transport>, send = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "JTL-Wawi", path: "/jtl-wawi",
    recordLabel: "Auftrag", idLabel: "Interne Auftrags-ID (UUID)", verifySendOnRetry: true,
  }, store, blocksign, new Jtl(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("JTL_WAWI", env);
  const localResource = env.JTL_WAWI_ORDER_RESOURCE ?? "salesOrders";
  if (localResource !== "sales-orders" && localResource !== "salesOrders") throw new Error("Invalid Wawi order resource");
  const connection: JtlConfig = env.JTL_WAWI_TENANT_ID ? {
    tenant: env.JTL_WAWI_TENANT_ID, clientId: env.JTL_WAWI_CLIENT_ID ?? "", clientSecret: env.JTL_WAWI_CLIENT_SECRET ?? "",
    appId: env.JTL_WAWI_APP_ID ?? "", appVersion: env.JTL_WAWI_APP_VERSION ?? "",
  } : {
    base: env.JTL_WAWI_API_BASE ?? "http://127.0.0.1:64110/api/eazybusiness/", apiKey: env.JTL_WAWI_API_KEY ?? "",
    appId: env.JTL_WAWI_APP_ID ?? "", appVersion: env.JTL_WAWI_APP_VERSION ?? "",
    challenge: env.JTL_WAWI_CHALLENGE ?? "", resource: localResource,
  };
  const tenant = "tenant" in connection
    ? connection.tenant : new URL(connection.base).href + "/" + connection.appId;
  if (checkOnly) {
    const api = new Jtl({...connection, formId: env.JTL_WAWI_FORM_ID, company: env.JTL_WAWI_COMPANY_ID});
    if (!env.JTL_WAWI_TEST_ORDER_ID) return false;
    await api.title(env.JTL_WAWI_TEST_ORDER_ID);
    return true;
  }
  process.umask(0o077);
  const store = new Store(resolve(settings.directory), settings.key, "jtl-wawi:" + tenant + "/" + (env.JTL_WAWI_COMPANY_ID ?? ""), "jtl-wawi.sqlite");
  createApp({
    origin: settings.origin, proxySecret: settings.proxySecret, ...connection,
    formId: env.JTL_WAWI_FORM_ID, company: env.JTL_WAWI_COMPANY_ID,
  }, store, transport(settings.apiKey)).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
