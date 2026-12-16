import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readdirSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { connect, ConnectError, fileStore, readPrivate, signingScopes } from "./connect.ts";
import { guideBilling, terminalQr } from "./connect-guide.ts";

const fields: Record<string, string> = {
  qonekto: "TENANT API_TOKEN", "lexware-office": "API_KEY", easyverein: "API_KEY",
  "business-central": "TENANT_ID CLIENT_ID CLIENT_SECRET COMPANY_ID", casavi: "API_KEY API_SECRET PROPERTY_ID",
  epilot: "ACCESS_TOKEN ENTITY_SCHEMA FILE_ATTRIBUTE", erpnext: "FRAPPE_BASE_URL FRAPPE_API_KEY FRAPPE_API_SECRET",
  dolibarr: "BASE_URL API_KEY", weclapp: "API_URL API_TOKEN", moco: "BASE_URL API_KEY",
  openproject: "WORKSPACE_ID BASE_URL API_TOKEN", personio: "CLIENT_ID CLIENT_SECRET ARCHIVE_CATEGORY_ID",
  rentman: "API_TOKEN BLOCKSIGN_FIELD", smartrecruiters: "CLIENT_ID CLIENT_SECRET",
  hubspot: "ACCESS_TOKEN PORTAL_ID", salesforce: "LOGIN_URL CLIENT_ID CLIENT_SECRET",
  "jira-cloud": "BASE_URL EMAIL API_TOKEN ACCOUNT_ID PROJECT_KEY",
  pipedrive: "COMPANY_HOST API_TOKEN DOWNLOAD_HOSTS", propstack: "API_KEY DOWNLOAD_HOSTS",
  nextcloud: "BASE_URL USERNAME APP_PASSWORD", onoffice: "CUSTOMER_WEB_ID PROVIDER_SECRET",
  sharepoint: "TENANT_ID CLIENT_ID CLIENT_SECRET SITE_ID DRIVE_ID SOURCE_FOLDER_ID ARCHIVE_FOLDER_ID",
  "paperless-ngx": "API_URL API_TOKEN",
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
  const silent = new Writable({ write(_chunk, _enc, done) { done(); } });
  const reader = createInterface({input: process.stdin, output: hidden ? silent : process.stderr, terminal: true});
  try {
    // Put the terminal in raw mode before exposing the prompt, including for immediate paste.
    if (hidden) {
      if (!process.stdin.isRaw) throw new ConnectError("private_input_unavailable");
      process.stderr.write(label + " > ");
    }
    return (await reader.question(hidden ? "" : label + " > ")).trim();
  } finally { reader.close(); if (hidden) process.stderr.write("\n"); }
}

function safeName(name?: string) {
  return typeof name === "string" ? name.replace(/[\x00-\x1f\x7f-\x9f]/g, "") : "-";
}

function instructions(action: string, billing?: string, missing = false) {
  if (missing) return "Signaturrechte fehlen. Bestehende Aufträge prüfen und die benötigten Rechte in BlockSign neu bestätigen.";
  switch (action) {
    case "reauthorize": return "Zugriff in BlockSign prüfen und die Installation erneut autorisieren.";
    case "contact_workspace_admin": return "Die Administration der Organisation muss die Freigabe prüfen.";
    case "use_shop_admin": return "Abrechnung in der Shopify-Administration prüfen.";
    case "billing_page_unavailable": return "Abrechnung derzeit nicht erreichbar. Später setup erneut starten.";
    case "check_status_after_billing": return "Nach der Bestätigung im Browser setup mit demselben Profil erneut starten.";
    case "connection_mismatch": return "Installation oder Organisation stimmt nicht überein. Das zugehörige Profil prüfen.";
    case "unsupported_client": return "Connect ist für diese Integration nicht aktiviert. Vorhandene API-Key-Einrichtung beibehalten.";
    case "slow_down": return "BlockSign bittet um eine Pause. Status später erneut prüfen.";
  }
  if (billing === "blocked") return "Versand gesperrt. Die Administration der Organisation kontaktieren.";
  if (billing === "past_due") return "Bestehende Abrechnung durch den zuständigen Administrator prüfen lassen.";
  if (billing === "setup_required") return "Abrechnung für diese Organisation ist noch nicht eingerichtet.";
}

function platformStep(id: string) {
  switch (id) {
    case "onoffice": return "Dienst im onOffice Marketplace aktivieren und aus einem Datensatz öffnen.";
    case "assfinet": return "Anwendung aus assfinet starten und den Benutzerzugriff bestätigen.";
    case "propstack": return "PROPSTACK_TEST_CONTACT_ID für einen freigegebenen Kontakt setzen und test wiederholen.";
    case "jtl-wawi": return "JTL_WAWI_TEST_ORDER_ID für einen freigegebenen Auftrag setzen und test wiederholen.";
    default: return "Zugriff im Fremdsystem gemäß der Integrationsanleitung prüfen.";
  }
}

export async function cli(args: string[], packagedId?: string, probe?: (env: NodeJS.ProcessEnv) => Promise<boolean>) {
  const json = args.includes("--json");
  const nonInteractive = json || args.includes("--non-interactive") || !process.stdin.isTTY || !process.stderr.isTTY;
  const interactive = !nonInteractive && !json;
  const showLink = (url: string, complete?: string, code?: string) => {
    process.stderr.write(url + "\n");
    if (interactive && !args.includes("--no-qr") && !process.env.NO_COLOR &&
        process.env.TERM !== "dumb") {
      process.stderr.write(terminalQr(complete ?? url, code, process.stderr.columns || Number(process.env.COLUMNS)));
    }
  };
  const report = (data: Record<string, unknown>) => console.log(json ? JSON.stringify(data) :
    Object.entries(data).map(([k,v]) => k + "  " + (Array.isArray(v) ? v.join(", ") : v)).join("\n"));
  const value = (key: string) => args.includes(key) ? args[args.indexOf(key) + 1] : undefined;
  try {
    const cmd = args[0] === "connect" ? "setup" : args[0] ?? "help";
    if (cmd === "help" || args.includes("--help")) {
      report({usage: "blocksign connect|setup|login|status|test|doctor|billing|logout|update --integration ID [--config FILE] [--json] [--non-interactive] [--no-qr] [--no-wait]"});
      return;
    }
    const id = packagedId || value("--integration");
    if (!id || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(id)) throw new ConnectError("integration_required");
    if (cmd === "billing" && id === "shopify") throw new ConnectError("use_shop_admin");
    if (cmd === "update") return report({url:"https://github.com/Maetti79/blocksign-shop-plugins/releases", action:"Check the matching package and back up your private configuration before updating."});
    if (!["login","setup","status","test","doctor","logout","billing"].includes(cmd)) throw new ConnectError("unknown_command");
    const file = resolve(value("--config") || process.env.BLOCKSIGN_CONNECT_FILE || join(homedir(), ".config", "blocksign", id, "connection.json"));
    const store = fileStore(file);
    const client = connect(id, store);
    const app = file + ".app.json";
    const required = requirements(id);
    const original = existsSync(app) ? readPrivate(app) : undefined;
    const saved: Record<string, string> = original === undefined ? {} : JSON.parse(original);
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new ConnectError("invalid_config");
    const missing = () => required.filter(key => !(process.env[key] || saved[key]));
    const key = process.env.BLOCKSIGN_ESIGN_API_KEY;
    if (cmd === "logout") {
      if (key) throw new ConnectError("server_key_managed_externally");
      if (!args.includes("--yes") && (nonInteractive || await ask("Installation trennen? [ja]") !== "ja")) throw new ConnectError("confirmation_required");
      await client.logout();
      return report({disconnected:true});
    }
    if (!key && !store.read() && (nonInteractive || !["login","setup"].includes(cmd))) {
      report({connected:false, next_action:"login", missingSettings:missing()});
      process.exitCode = 2;
      return;
    }
    const status = () => key ? client.testKey(key) : client.status();
    const previous = key || store.read() ? await status() : undefined;
    if (key && previous && existsSync(file + ".organization") &&
        readPrivate(file + ".organization") !== JSON.stringify([id, previous.organization?.id])) {
      throw new ConnectError("connection_mismatch");
    }
    if (cmd === "setup" && interactive && missing().length) {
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
      // Collect input before taking the lock. Refuse to overwrite concurrent setup changes.
      await store.locked(async () => {
        if ((existsSync(app) ? readPrivate(app) : undefined) !== original) throw new ConnectError("configuration_changed");
        const temp = app + "." + randomUUID();
        try {
          writeFileSync(temp, JSON.stringify(saved, null, 2), {mode:0o600, flag:"wx", flush:true});
          renameSync(temp, app);
        } finally { rmSync(temp, {force:true}); }
      });
      if (!json) report({privateSettings:app, proxy:"Configure the reverse proxy as described in the integration README."});
    }
    let sameBrowser = false;
    let info = previous ??
      await client.login(({uri,code,seconds,complete}) => {
        sameBrowser = !!complete;
        process.stderr.write("BlockSign Connect · " + id + "\n");
        process.stderr.write("Bei BlockSign anmelden oder registrieren. Beim Öffnen des Textlinks den Kurzcode eingeben.\n");
        showLink(uri, complete, code);
        process.stderr.write("Code: " + code + " (" + seconds + " s)\n");
        process.stderr.write("Code im Browser vergleichen und nur bei Übereinstimmung Workspace und Rechte bestätigen.\n");
      });
    const missingRights = () => signingScopes.filter(s => s !== "offline_access" && !info.scopes.includes(s));
    let action: string | undefined;
    let publicLink: string | undefined;
    if ((cmd === "billing" || (cmd === "setup" && interactive && !missing().length)) && !missingRights().length) {
      const flow = await guideBilling(id, info, {
        sameBrowser,
        status: remaining => client.pollStatus(remaining, key), wait: cmd === "setup" && !args.includes("--no-wait"),
        show(url, state, waiting) {
          if (!interactive) { publicLink = url; return; }
          process.stderr.write("Organisation  " + safeName(info.organization?.name) + "\n");
          process.stderr.write(state === "past_due" ? "Bitte Abrechnung im Browser prüfen.\n" :
            "Bitte Abrechnung im Browser einrichten. Die CLI erfasst keine Zahlungsdaten.\n");
          if (url) showLink(url);
          else process.stderr.write("Im selben Browser fortfahren. Kein weiterer Scan nötig.\n");
          if (waiting) process.stderr.write("Warte bis zu fünf Minuten auf die Bestätigung von BlockSign.\n");
        },
      });
      info = flow.info;
      action = flow.action;
    }
    const missingScopes = missingRights();
    const ok = info.can_send && info.billing_state === "ready" && info.next_action === "none" && !missingScopes.length;
    let provider = required.length ? "not tested" : "not applicable";
    if (probe && required.length && !missing().length && ["setup","test","doctor"].includes(cmd)) {
      try {
        const env: NodeJS.ProcessEnv = {...process.env, BLOCKSIGN_CONNECT_FILE:file};
        for (const setting of required) env[setting] ||= saved[setting];
        provider = await probe(env) ? "verified" : "settings only";
      } catch { provider = "failed"; }
    }
    const guidance = instructions(action ?? info.next_action, info.billing_state, missingScopes.length > 0);
    const manual = provider === "settings only" ? platformStep(id) : undefined;
    report({integration:id, connected:true, organization:safeName(info.organization?.name), billing:info.billing_state,
      ...(publicLink ? {url:publicLink} : {}), ...(guidance ? {guidance} : {}), ...(manual ? {providerStep:manual} : {}),
      next_action: info.next_action, ...(action ? {action} : {}), signatureReady:ok, missingScopes, missingSettings:missing(),
      provider, ...(key ? {auth:"api_key"} : {config:file}),
      ...(packagedId && ok && !missing().length && provider === "verified" ? {start:"npm start"} : {})});
    if (cmd === "billing" ? action !== "check_status_after_billing" && !ok :
        !ok || missing().length || provider === "failed") process.exitCode = 2;
  } catch (e) {
    const error = e instanceof ConnectError ? e.message : "configuration_or_connection_failed";
    const guidance = instructions(error);
    report({error,...(guidance ? {guidance} : {})});
    process.exitCode = 1;
  }
}
