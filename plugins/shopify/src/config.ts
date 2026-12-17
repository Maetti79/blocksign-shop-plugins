import { connect, credentialFor, fileStore, type ConnectStatus, type ConnectStore } from "../../../packages/typescript/src/connect.ts";
import { realpathSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { placement } from "../../../packages/typescript/src/blocksign.ts";
import type { PlacementInput } from "../../../packages/typescript/src/blocksign.ts";

export type Template = ({ file: string; metafield?: never } | { metafield: string; file?: never }) & {
  placement?: PlacementInput;
};
export type Recipient = "customer" | "merchant";
export interface Rule {
  variant?: string;
  product?: string;
  tag?: string;
  flow: "after_payment" | "before_payment";
  mode: "download" | "shipment" | "membership" | "signature";
  documents: Template[];
  copies?: Recipient[];
  download?: string;
  slug?: string;
}
export interface Config {
  shop: string;
  productMetafields?: boolean;
  includeCustomerName?: boolean;
  appSecret: string;
  appId: string;
  blocksignKey: ReturnType<typeof credentialFor>;
  workspaceStatus: () => Promise<ConnectStatus>;
  db: string;
  files?: string;
  mail?: { from: string; merchant?: string };
  archive?: string;
  rules: Rule[];
  port: number;
}

export function shopifyId(type: "Order" | "Customer" | "Product" | "ProductVariant", id: string | number): string {
  const value = typeof id === "number" && Number.isSafeInteger(id) ? String(id) : id;
  if (typeof value !== "string") throw new Error("Invalid Shopify resource identifier.");
  const prefix = "gid://shopify/" + type + "/";
  const digits = value.startsWith(prefix) ? value.slice(prefix.length) : value;
  if (!/^[1-9][0-9]{0,19}$/.test(digits)) throw new Error("Invalid Shopify resource identifier.");
  return prefix + digits;
}

export function filename(value: string): string {
  if (typeof value !== "string" || !/^[a-z0-9][a-z0-9._-]{0,119}\.pdf$/i.test(value)) throw new Error("Enter a PDF basename.");
  return value;
}

function directory(value: string): string {
  if (!isAbsolute(value)) throw new Error("Use an absolute path for private storage.");
  const path = realpathSync(value);
  if (!statSync(path).isDirectory()) throw new Error("Use an existing directory for private storage.");
  return path;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const path = env.BLOCKSIGN_SHOPIFY_CONFIG;
  if (!path) throw new Error("Set BLOCKSIGN_SHOPIFY_CONFIG to the private configuration file.");
  const local = JSON.parse(readFileSync(path, "utf8")) as Partial<Config>;
  const { SHOPIFY_CLIENT_ID: appId, SHOPIFY_CLIENT_SECRET: appSecret } = env;
  const blocksignKey = credentialFor("shopify", env);
  if (!appId || !appSecret || !blocksignKey || (typeof blocksignKey === "string" && !/^[!-~]{1,512}$/.test(blocksignKey))
    || !local.shop || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(local.shop)
    || (local.includeCustomerName !== undefined && typeof local.includeCustomerName !== "boolean")
    || (local.productMetafields !== undefined && typeof local.productMetafields !== "boolean")
    || !local.db || !isAbsolute(local.db) || !Array.isArray(local.rules)) {
    throw new Error("Configure the Shopify store, app credentials, private database and BlockSign connection.");
  }
  const files = local.files ? directory(local.files) : undefined;
  const archive = local.archive ? directory(local.archive) : undefined;
  const slugs = new Set();
  const selectors = new Set();
  const rules = local.rules.map((rule): Rule => {
    const fields = [rule.variant, rule.product, rule.tag].filter(Boolean);
    if (fields.length > 1 || !["after_payment", "before_payment"].includes(rule.flow)
      || !["download", "shipment", "membership", "signature"].includes(rule.mode) || !Array.isArray(rule.documents)
      || rule.documents.length < 1 || rule.documents.length > 20
      || (rule.tag !== undefined && (typeof rule.tag !== "string" || !rule.tag.trim()))) {
      throw new Error("Invalid Shopify product rule.");
    }
    if (rule.variant) rule.variant = shopifyId("ProductVariant", rule.variant);
    if (rule.product) rule.product = shopifyId("Product", rule.product);
    const selector = rule.variant ?? rule.product ?? (rule.tag ? "tag:" + rule.tag : "global");
    if (selectors.has(selector)) throw new Error("Duplicate Shopify product rule.");
    selectors.add(selector);
    if (rule.flow === "before_payment") {
      if (!rule.variant || !rule.slug || !/^[a-z0-9][a-z0-9-]{0,70}$/.test(rule.slug) || slugs.has(rule.slug)) {
        throw new Error("Each before-payment rule needs one unique variant and purchase slug.");
      }
      if (local.productMetafields && /^variant-[0-9]+$/.test(rule.slug)) {
        throw new Error("The variant-ID purchase link is reserved for product metafields.");
      }
      slugs.add(rule.slug);
    }
    if (rule.copies !== undefined && (!Array.isArray(rule.copies) || rule.copies.some((r) => !["customer", "merchant"].includes(r)))) {
      throw new Error("Choose customer and/or merchant for signed PDF copies.");
    }
    rule.documents = rule.documents.map((document): Template => {
      const spec = placement(document.placement);
      if (spec.document_type === "pod" && rule.copies?.length) throw new Error("Signed copies require a signature.");
      if (document.metafield !== undefined) {
        if (document.file !== undefined || typeof document.metafield !== "string"
          || !/^[a-zA-Z0-9_-]{3,255}\.[a-zA-Z0-9_-]{2,64}$/.test(document.metafield)) {
          throw new Error("Use one Shopify file_reference in namespace.key format.");
        }
        return { metafield: document.metafield, placement: spec };
      }
      if (!files) throw new Error("Local PDF templates require private storage.");
      return { file: filename(document.file), placement: spec };
    });
    if (rule.mode === "download" || rule.mode === "membership") {
      if (!files) throw new Error("Private downloads require private storage.");
      rule.download = filename(rule.download ?? "download.pdf");
      if (rule.documents.some((document) => document.file?.toLowerCase() === rule.download?.toLowerCase())) {
        throw new Error("Use separate files for confirmations and customer downloads.");
      }
    }
    if (rule.mode === "signature" || rule.mode === "shipment") delete rule.download;
    return rule;
  });
  const port = Number(env.PORT || 3000);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT.");

  let mail: Config["mail"];
  if (rules.some((rule) => rule.copies?.length)) {
    const from = env.BLOCKSIGN_SHOPIFY_COPY_FROM;
    const merchant = env.BLOCKSIGN_SHOPIFY_MERCHANT_EMAIL;
    if (!mailbox(from) || (rules.some((r) => r.copies?.includes("merchant")) && !mailbox(merchant))) {
      throw new Error("Configure the sender and requested merchant mailbox for signed copies.");
    }
    mail = { from, merchant };
  }
  // A legacy key must pass the same workspace preflight without creating a Connect profile.
  const keyOnly: ConnectStore = {
    read: () => undefined, save: () => { throw new Error("Read-only profile."); },
    clear: () => { throw new Error("Read-only profile."); }, locked: (run) => run(),
  };
  const client = connect("shopify", typeof blocksignKey === "string" ? keyOnly : fileStore(env.BLOCKSIGN_CONNECT_FILE!));
  const workspaceStatus = () => typeof blocksignKey === "string" ? client.testKey(blocksignKey) : client.status();
  return { shop: local.shop, includeCustomerName: local.includeCustomerName === true,
    productMetafields: local.productMetafields === true, mail, appSecret, appId, blocksignKey, workspaceStatus, files, archive, rules,
    db: resolve(directory(dirname(local.db)), local.db), port };
}

export function mailbox(value?: string | null): value is string {
  return typeof value === "string" && value.length <= 254
    && /^[a-z0-9_+][a-z0-9._+'-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value);
}

export function asset(root: string | undefined, file: string, limit = 16 * 1024 * 1024): Buffer {
  if (!root) throw new Error("Missing private storage.");
  const path = realpathSync(join(root, filename(file)));
  const stat = statSync(path);
  if (dirname(path) !== root || !stat.isFile() || stat.size > limit) throw new Error("Private PDF unavailable.");
  const buffer = readFileSync(path);
  if (buffer.length > limit || buffer.subarray(0, 5).toString() !== "%PDF-") throw new Error("Invalid private PDF.");
  return buffer;
}
