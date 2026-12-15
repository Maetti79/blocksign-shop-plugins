import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { environment } from "../../../packages/typescript/src/record-api.ts";
import { createRecordApp } from "../../../packages/typescript/src/record-app.ts";
import { Moco, root, type MocoConfig } from "./moco.ts";

export function createApp(config: MocoConfig & { origin: string; proxySecret: string }, store: Store,
  blocksign: Transport, send: typeof fetch = fetch) {
  return createRecordApp({
    origin: config.origin, proxySecret: config.proxySecret, name: "MOCO", path: root,
    recordLabel: "Angebot", idLabel: "MOCO-Angebots-ID", idMaxLength: 15,
    verifySendOnRetry: true, preview: true,
    documentHint: "Prüfen Sie das aktuell erzeugte MOCO-Angebots-PDF. Die Empfängeradresse stammt aus der dem Angebot fest zugeordneten Kundenfreigabe und muss bestätigt werden.",
  }, store, blocksign, new Moco(config, send));
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const settings = environment("MOCO", env);
  const config = {
    baseUrl: env.MOCO_BASE_URL ?? "", apiKey: env.MOCO_API_KEY ?? "",
    origin: settings.origin, proxySecret: settings.proxySecret,
  };
  const moco = new Moco(config);
  const user = await moco.verify();
  if (checkOnly) return true;
  process.umask(0o077);
  const store = new Store(resolve(settings.directory), settings.key, `moco:${moco.namespace()}:${user}`, "moco.sqlite");
  createApp(config, store, transport(settings.apiKey)).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
