import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { HubSpot, type HubSpotConfig } from "./hubspot.ts";

export function createApp(config: HubSpotConfig & { origin: string; proxySecret: string }, store: Store, blocksign: ReturnType<typeof transport>, send = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "HubSpot", path: "/hubspot",
    recordLabel: "Deal", idLabel: "HubSpot-Deal-ID", verifySendOnRetry: true,
    preview: true, stableInvitationKey: true,
  }, store, blocksign, new HubSpot(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("HUBSPOT", env);
  const accessToken = env.HUBSPOT_ACCESS_TOKEN ?? "";
  const portalId = env.HUBSPOT_PORTAL_ID ?? "";
  const config = { origin: settings.origin, proxySecret: settings.proxySecret, accessToken, portalId };
  const hubspot = new HubSpot(config);
  await hubspot.verifyAccount();
  if (checkOnly) return true;
  process.umask(0o077);
  const store = new Store(resolve(settings.directory), settings.key, "hubspot:" + portalId, "hubspot.sqlite");
  createApp(config, store, transport(settings.apiKey))
    .listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
