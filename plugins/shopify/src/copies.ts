import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { evidence } from "../../../packages/typescript/src/blocksign.ts";
import type { Transport } from "../../../packages/typescript/src/blocksign.ts";
import { mailbox } from "./config.ts";
import type { Config, Recipient } from "./config.ts";
import type { Job } from "./commerce.ts";

export type Deliver = (from: string, to: string, pdf: Buffer) => Promise<void>;
export function message(from: string, to: string, pdf: Buffer): string {
  if (!mailbox(from) || !mailbox(to)) throw new Error("Invalid copy mailbox.");
  const boundary = "blocksign-" + randomUUID();
  return [
    "From: " + from, "To: " + to, "Subject: BlockSign - Signiertes Dokument",
    "MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="' + boundary + '"', "",
    "--" + boundary, "Content-Type: text/plain; charset=us-ascii", "",
    "Im Anhang finden Sie eine Kopie des signierten Dokuments.", "",
    "--" + boundary, "Content-Type: application/pdf", "Content-Transfer-Encoding: base64",
    'Content-Disposition: attachment; filename="BlockSign.pdf"', "",
    pdf.toString("base64").match(/.{1,76}/g)?.join("\r\n"), "--" + boundary + "--", "",
  ].join("\r\n");
}

export const sendmail: Deliver = async (from, to, pdf) => {
  const data = message(from, to, pdf);
  await new Promise<void>((resolve, reject) => {
    const child = spawn("/usr/sbin/sendmail", ["-i", "-t", "-f", from], {
      stdio: ["pipe", "ignore", "ignore"], timeout: 15_000, env: { PATH: "/usr/bin:/bin" },
    });
    child.on("error", reject);
    child.stdin.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error("Mail handoff failed.")));
    child.stdin.end(data);
  });
};

const recipients: Recipient[] = ["customer", "merchant"];
export function queued(job: Job): boolean {
  return job.documents.some((doc) => recipients.some((r) => doc.copies?.[r] === "queued"));
}

// One document per tick. A lost handoff acknowledgement must never cause a duplicate.
export async function sendCopies(job: Job, config: Config, blocksign: Transport, persist: () => void, deliver: Deliver) {
  const document = job.documents.find((doc) => recipients.some((r) => doc.copies?.[r] === "queued"));
  if (!document?.copies || !document.completed || document.placement.signature_level === "pod") return;
  const copies = document.copies;
  const [file] = await evidence(document, blocksign, "pdf");
  for (const recipient of recipients) {
    if (copies[recipient] !== "queued") continue;
    const address = recipient === "customer" ? job.email : document.merchant;
    if (recipient === "merchant" && address?.toLowerCase() === job.email.toLowerCase() && copies.customer) {
      copies.merchant = copies.customer;
      persist();
      continue;
    }
    copies[recipient] = "pending_review";
    persist();
    try {
      if (!config.mail || !mailbox(address) || (recipient === "merchant" && address !== config.mail.merchant)) {
        throw new Error("Copy recipient unavailable.");
      }
      await deliver(config.mail.from, address, file.content);
      copies[recipient] = "accepted";
    } catch {
      console.warn("A signed Shopify copy requires manual review.");
    }
    persist();
  }
}
