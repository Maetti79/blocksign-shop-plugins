import { placement } from "../../../packages/typescript/src/blocksign.ts";
import { chooseRule } from "./commerce.ts";
import { shopifyId, type Config, type Rule } from "./config.ts";
import { requiredFile, type FileRef, type Source } from "./templates.ts";

export const settingsQuery = `query BlockSignProductSettings($id: ID!) {
  node(id: $id) {
    id
    ... on ProductVariant {
      ...BlockSignFields
      product { id status tags ...BlockSignFields }
    }
    ... on Product { status tags ...BlockSignFields }
  }
}
fragment BlockSignFields on HasMetafields {
  pdf: metafield(namespace: "custom", key: "blocksign_pdf") {
    type reference { __typename ... on GenericFile { id fileStatus mimeType url } }
  }
  kind: metafield(namespace: "custom", key: "blocksign_type") { type value }
  level: metafield(namespace: "custom", key: "blocksign_level") { type value }
  mode: metafield(namespace: "custom", key: "blocksign_mode") { type value }
  page: metafield(namespace: "custom", key: "blocksign_page") { type value }
  x: metafield(namespace: "custom", key: "blocksign_x") { type value }
  y: metafield(namespace: "custom", key: "blocksign_y") { type value }
}`;

type Scalar = { type: string; value: string } | null;
type Fields = {
  id: string;
  pdf: Parameters<typeof requiredFile>[0];
  kind: Scalar; level: Scalar; mode: Scalar; page: Scalar; x: Scalar; y: Scalar;
};
type Product = Fields & { tags: string[]; status: string };
export type SettingsNode = Product | (Fields & { product: Product });
export type Selection = { rule: Rule; pdf?: FileRef };

function token(field: Scalar, fallback: string): string {
  if (field === null) return fallback;
  if (field?.type !== "single_line_text_field" || typeof field.value !== "string") {
    throw new Error("Invalid BlockSign choice field.");
  }
  return field.value.trim().toLowerCase().replace(/[ -]+/g, "_");
}

function coordinate(field: Scalar, fallback: number): number {
  if (field === null) return fallback;
  if (field?.type !== "number_integer" || !/^\d+$/.test(field.value) || !Number.isSafeInteger(Number(field.value))) {
    throw new Error("Invalid BlockSign page or position.");
  }
  return Number(field.value);
}

export function selectProduct(config: Pick<Config, "rules">, source: Source, node: SettingsNode | null, purchase = false): Selection | undefined {
  const product = node && ("product" in node ? node.product : node);
  if (!node || !product || node.id !== (source.variant ?? source.product) ||
      !!source.variant !== ("product" in node) || !Array.isArray(product.tags) ||
      (source.product && product.id !== source.product) || shopifyId("Product", product.id) !== product.id) {
    throw new Error("Unexpected Shopify product settings.");
  }
  // Manual rules also take precedence when a buyer opens the generated variant link.
  if (purchase && (product.status !== "ACTIVE" || !source.variant || chooseRule(config, {
    id: "", quantity: 1, currentQuantity: 1, variant: { id: source.variant }, product,
  }))) return undefined;

  const pdf = node.pdf ?? product.pdf;
  const fields = ["kind", "level", "mode", "page", "x", "y"] as const;
  if (pdf === null && fields.every((key) => node[key] === null && product[key] === null)) return undefined;
  const file = requiredFile(pdf);
  const kind = token(node.kind ?? product.kind, "signature");
  const level = token(node.level ?? product.level, "ees");
  const when = token(node.mode ?? product.mode, "after_payment");
  const signature = ["signatur", "signature", "unterschrift"].includes(kind);
  const before = ["vor_bezahlung", "before_payment"].includes(when);
  if (!signature && !["pod", "proof_of_delivery", "zustellnachweis"].includes(kind)) {
    throw new Error("Invalid BlockSign document type.");
  }
  if (!before && !["nach_bezahlung", "after_payment"].includes(when)) throw new Error("Invalid BlockSign timing.");
  if (level !== "ees" && level !== "aes" && level !== "fes" && level !== "qes") throw new Error("Invalid BlockSign level.");
  if (before && !source.variant) throw new Error("Signing before payment needs a specific variant.");
  if (purchase && !before) return undefined;
  const spec = placement({
    document_type: signature ? "signature" : "pod", signature_level: level,
    ...(signature ? { page: coordinate(node.page ?? product.page, 1),
      x: coordinate(node.x ?? product.x, 50), y: coordinate(node.y ?? product.y, 50) } : {}),
  });
  return { pdf: file, rule: {
    variant: source.variant, product: source.variant ? undefined : product.id,
    slug: before ? "variant-" + source.variant!.split("/").at(-1) : undefined,
    flow: before ? "before_payment" : "after_payment", mode: "signature",
    documents: [{ metafield: "custom.blocksign_pdf", placement: spec }],
  } };
}
