import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { billing, connect, ConnectError, fileStore, readPrivate, signingScopes } from "./connect.ts";

const fields: Record<string, string> = {
  qonekto: "TENANT API_TOKEN", "lexware-office": "API_KEY", easyverein: "API_KEY",
  "business-central": "TENANT_ID CLIENT_ID CLIENT_SECRET COMPANY_ID", casavi: "API_KEY API_SECRET PROPERTY_ID",
  epilot: "ACCESS_TOKEN ENTITY_SCHEMA FILE_ATTRIBUTE", erpnext: "FRAPPE_BASE_URL FRAPPE_API_KEY FRAPPE_API_SECRET",
  dolibarr: "BASE_URL API_KEY",
  openproject: "WORKSPACE_ID BASE_URL API_TOKEN", personio: "CLIENT_ID CLIENT_SECRET ARCHIVE_CATEGORY_ID",
  rentman: "API_TOKEN BLOCKSIGN_FIELD", smartrecruiters: "CLIENT_ID CLIENT_SECRET",
  hubspot: "ACCESS_TOKEN PORTAL_ID",
  pipedrive: "COMPANY_HOST API_TOKEN DOWNLOAD_HOSTS", propstack: "API_KEY DOWNLOAD_HOSTS",
  nextcloud: "BASE_URL USERNAME APP_PASSWORD", onoffice: "CUSTOMER_WEB_ID PROVIDER_SECRET",
  assfinet: "CLIENT_ID CLIENT_SECRET LICENSE DOWNLOAD_HOSTS", "jtl-wawi": "APP_ID APP_VERSION",
  shopify: "SHOPIFY_CLIENT_ID SHOPIFY_CLIENT_SECRET BLOCKSIGN_SHOPIFY_CONFIG",
};

function requirements(id: string) {
  if (!Object.hasOwn(fields, id)) return [];
  const prefix = id.toUpperCase().replaceAll("-", "_");
  const names = fields[id].split(" ");
  if (id === "shopify") return names;
  names.push("PUBLIC_URL", "STORAGE_DIR", "STORAGE_KEY");
  if (!["assfinet", "onoffice"].includes(id)) names.push("PROXY_SECRET");
  if (id === "jtl-wawi") names.push(...(process.env.JTL_WAWI_TENANT_ID ? ["CLIENT_ID", "CLIENT_SECRET"] : ["API_KEY", "CHALLENGE"]));
  return names.map(name => name.startsWith("FRAPPE_") ? name : prefix + "_" + name);
}

async function ask(label: string, hidden = false) {
  if (!process.stdin.isTTY) throw new ConnectError("interactive_terminal_required");
  process.stderr.write(label + " > ");
  const silent = new Writable({ write(_chunk, _enc, done) { done(); } });
  const reader = createInterface({input: process.stdin, output: hidden ? silent : process.stderr, terminal: true});
  try { return (await reader.question("")).trim(); }
  finally { reader.close(); if (hidden) process.stderr.write("\n"); }
}

export async function cli(args: string[], packagedId?: string, probe?: (env: NodeJS.ProcessEnv) => Promise<boolean>) {
  const json = args.includes("--json");
  const nonInteractive = args.includes("--non-interactive") || !process.stdin.isTTY;
  const report = (data: Record<string, unknown>) => console.log(json ? JSON.stringify(data) :
    Object.entries(data).map(([k,v]) => k + "  " + (Array.isArray(v) ? v.join(", ") : v)).join("\n"));
  const value = (key: string) => args.includes(key) ? args[args.indexOf(key) + 1] : undefined;
  try {
    const cmd = args[0] ?? "help";
    if (cmd === "help" || args.includes("--help")) {
      report({usage: "blocksign setup|login|status|test|doctor|billing|logout|update --integration ID [--config FILE] [--json] [--non-interactive]"});
      return;
    }
    const id = packagedId || value("--integration");
    if (!id || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(id)) throw new ConnectError("integration_required");
    if (cmd === "billing") {
      if (id === "shopify") throw new ConnectError("use_shop_admin");
      return report({url: billing});
    }
    if (cmd === "update") return report({url:"https://github.com/Maetti79/blocksign-shop-plugins/releases", action:"Check the matching package and back up your private configuration before updating."});
    if (!["login","setup","status","test","doctor","logout"].includes(cmd)) throw new ConnectError("unknown_command");
    const file = resolve(value("--config") || process.env.BLOCKSIGN_CONNECT_FILE || join(homedir(), ".config", "blocksign", id, "connection.json"));
    const store = fileStore(file);
    const client = connect(id, store);
    const app = file + ".app.json";
    const required = requirements(id);
    const saved: Record<string, string> = existsSync(app) ? JSON.parse(readPrivate(app)) : {};
    const missing = () => required.filter(key => !(process.env[key] || saved[key]));
    const key = process.env.BLOCKSIGN_ESIGN_API_KEY;
    if (cmd === "logout") {
      if (key) throw new ConnectError("server_key_managed_externally");
      if (!args.includes("--yes") && (nonInteractive || await ask("Installation trennen? [ja]") !== "ja")) throw new ConnectError("confirmation_required");
      await client.logout();
      return report({disconnected:true});
    }
    if (cmd === "setup" && !nonInteractive && !existsSync(app) && required.length) {
      const dir = dirname(file);
      for (const name of missing()) {
        if (name.endsWith("_STORAGE_DIR")) saved[name] = join(dir, "data");
        else if (name.endsWith("_STORAGE_KEY")) {
          const storage = name.replace(/_KEY$/, "_DIR");
          const folder = process.env[storage] || saved[storage];
          if (!folder || (existsSync(folder) && readdirSync(folder).length)) throw new ConnectError("existing_storage_key_required");
          saved[name] = randomBytes(32).toString(id === "nextcloud" ? "hex" : "base64");
        } else if (name.endsWith("_PROXY_SECRET")) saved[name] = randomBytes(32).toString("hex");
        else saved[name] = await ask(name, /KEY|PASSWORD|SECRET|TOKEN|CHALLENGE/.test(name));
        if (!saved[name]) throw new ConnectError("required_value_missing");
      }
      writeFileSync(app, JSON.stringify(saved, null, 2), {mode:0o600, flag:"wx", flush:true});
      report({privateSettings:app, proxy:"Configure the reverse proxy as described in the integration README."});
    }
    if (!key && !store.read() && (nonInteractive || !["login","setup"].includes(cmd))) {
      report({connected:false, next_action:"login", missingSettings:missing()});
      process.exitCode = 2;
      return;
    }
    const info = key ? await client.testKey(key) : store.read() ? await client.status() :
      await client.login(({uri,code,seconds}) => {
        process.stderr.write("BlockSign im Browser öffnen: " + uri + "\nCode: " + code + " (" + seconds + " s)\n");
      });
    const missingScopes = signingScopes.filter(s => !key && s !== "offline_access" && !info.scopes.includes(s));
    const ok = info.can_send && info.billing_state === "ready" && info.next_action === "none" && !missingScopes.length;
    let provider = required.length ? "not tested" : "not applicable";
    if (probe && required.length && !missing().length && ["setup","test","doctor"].includes(cmd)) {
      try {
        const env: NodeJS.ProcessEnv = {...process.env, BLOCKSIGN_CONNECT_FILE:file};
        for (const setting of required) env[setting] ||= saved[setting];
        provider = await probe(env) ? "verified" : "settings only";
      } catch { provider = "failed"; }
    }
    report({integration:id, connected:true, organization:info.organization?.name ?? "-", billing:info.billing_state,
      next_action: info.next_action, signatureReady:ok, missingScopes, missingSettings:missing(),
      provider, ...(key ? {auth:"api_key"} : {config:file}),
      ...(packagedId && required.length ? {start:"npm start"} : {})});
    if (!ok || missing().length || provider === "failed") process.exitCode = 2;
  } catch (e) {
    report({error: e instanceof ConnectError ? e.message : "configuration_or_connection_failed"});
    process.exitCode = 1;
  }
}
