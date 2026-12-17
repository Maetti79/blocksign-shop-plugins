import { placement, sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { asset, shopifyId } from "./config.ts";
import type { Config, Rule } from "./config.ts";
import type { JobDocument } from "./commerce.ts";
import type { Shopify } from "./shopify.ts";

const maxPDF = 10 * 1024 * 1024;
export type FileRef = { __typename: string; id: string; fileStatus: string; mimeType: string; url: string };
type Owner = { id: string; metafield: { type: string; reference: FileRef | null } | null };
type Query = <T>(source: string, variables: object) => Promise<T>;
export type Source = { variant?: string; product?: string };

export async function resolveTemplate(query: Query, source: Source, field: string): Promise<FileRef> {
  const [namespace, key] = field.split(".");
  const fragment = `id metafield(namespace: $namespace, key: $key) {
    type reference { __typename ... on GenericFile { id fileStatus mimeType url } }
  }`;
  let owner: Owner;
  if (source.variant) {
    const id = shopifyId("ProductVariant", source.variant);
    const { productVariant } = await query<{ productVariant: (Owner & { product: Owner }) | null }>(
      `query BlockSignVariantPDF($id: ID!, $namespace: String!, $key: String!) {
        productVariant(id: $id) { ${fragment} product { ${fragment} } }
      }`, { id, namespace, key });
    if (!productVariant || productVariant.id !== id || !productVariant.product?.id
        || (source.product && productVariant.product.id !== source.product)) throw new Error("Unexpected Shopify variant.");
    // Only an absent override inherits the product. Broken overrides must block the order.
    owner = productVariant.metafield === null ? productVariant.product : productVariant;
  } else {
    if (!source.product) throw new Error("The line has no Shopify product.");
    const id = shopifyId("Product", source.product);
    const { product } = await query<{ product: Owner | null }>(
      `query BlockSignProductPDF($id: ID!, $namespace: String!, $key: String!) {
        product(id: $id) { ${fragment} }
      }`, { id, namespace, key });
    if (!product || product.id !== id) throw new Error("Unexpected Shopify product.");
    owner = product;
  }
  return requiredFile(owner.metafield);
}

export function requiredFile(field: Owner["metafield"]): FileRef {
  const file = field?.reference;
  if (field?.type !== "file_reference" || file?.__typename !== "GenericFile"
      || !/^gid:\/\/shopify\/GenericFile\/[1-9]\d{0,19}$/.test(file.id)
      || file.fileStatus !== "READY" || file.mimeType !== "application/pdf" || !file.url) {
    throw new Error("A required Shopify PDF is missing or unavailable.");
  }
  return file;
}

export async function downloadTemplate(url: string): Promise<Buffer> {
  const target = new URL(url);
  if (target.protocol !== "https:" || target.hostname !== "cdn.shopify.com" || target.port
    || target.username || target.password || target.hash || !/^\/s\/files\/(?:\d+\/)+files\/[^/]+$/i.test(target.pathname)
    || /%2f|%5c/i.test(target.pathname)) throw new Error("Invalid Shopify file URL.");
  const response = await fetch(target.href, {
    redirect: "error", credentials: "omit", signal: AbortSignal.timeout(20_000),
    headers: { Accept: "application/pdf" },
  });
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Empty Shopify PDF response.");
  try {
    if (response.status !== 200 || Number(response.headers.get("content-length")) > maxPDF
      || response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/pdf") {
      throw new Error("Invalid Shopify PDF response.");
    }
    const parts: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxPDF) throw new Error("Shopify PDF exceeds 10 MiB.");
      parts.push(value);
    }
    const pdf = Buffer.concat(parts, size);
    if (pdf.subarray(0, 5).toString() !== "%PDF-" || !/%%EOF[\x00\t\n\f\r ]*$/.test(pdf.subarray(-1024).toString("latin1"))) {
      throw new Error("Invalid or incomplete Shopify PDF.");
    }
    return pdf;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

// Reuse the same bytes across lines. Hold only pending uploads in private SQLite storage.
export function templates(config: Config, api: Shopify) {
  const blobs = new Map<string, Buffer>();
  const byId = new Map<string, string>();
  let total = 0;
  async function snapshot(rule: Rule, source: Source, selected?: FileRef) {
    if (selected && (rule.documents.length !== 1 || rule.documents[0].metafield !== "custom.blocksign_pdf")) {
      throw new Error("Unexpected product template.");
    }
    const documents: JobDocument[] = [];
    for (const template of rule.documents) {
      const document: JobDocument = {
        file: "", hash: "", phase: "upload", completed: false, placement: placement(template.placement),
      };
      if (template.metafield !== undefined) {
        const { id, url } = selected ?? await api.template(source, template.metafield);
        let hash = byId.get(id);
        if (!hash) {
          const data = await downloadTemplate(url);
          hash = sha256(data);
          if (!blobs.has(hash)) {
            total += data.length;
            if (total > 32 * 1024 * 1024) throw new Error("Combined Shopify PDFs exceed 32 MiB.");
            blobs.set(hash, data);
          }
          byId.set(id, hash);
        }
        document.shopifyFileId = id;
        document.file = "shopify-" + id.split("/").at(-1) + ".pdf";
        document.hash = hash;
      } else {
        document.file = template.file;
        document.hash = sha256(asset(config.files, template.file, maxPDF));
      }
      if (rule.copies?.length) {
        document.copies = {};
        for (const recipient of rule.copies) document.copies[recipient] = "queued";
        if (document.copies.merchant) document.merchant = config.mail?.merchant;
      }
      if (!documents.some((other) => (other.shopifyFileId ?? other.file) === (document.shopifyFileId ?? document.file)
        && other.hash === document.hash && JSON.stringify(other.placement) === JSON.stringify(document.placement))) {
        documents.push(document);
      }
    }
    return {
      documents,
      download: rule.download ? { file: rule.download, hash: sha256(asset(config.files, rule.download)) } : undefined,
    };
  }
  return { snapshot, blobs };
}
