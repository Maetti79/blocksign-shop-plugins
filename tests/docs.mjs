import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "..");
const overviewFiles = ["README.md", "liesmich.md"];
const detailFiles = [
  "docs/README.md",
  "docs/en/shops.md",
  "docs/en/crm.md",
  "docs/en/erp.md",
  "docs/en/others.md",
  "docs/en/use-cases.md",
  "docs/en/development.md",
  "docs/de/shops.md",
  "docs/de/crm.md",
  "docs/de/erp.md",
  "docs/de/others.md",
  "docs/de/use-cases.md",
  "docs/de/development.md",
];

function read(relativePath) {
  return readFileSync(join(root, relativePath), "utf8");
}

function anchors(markdown) {
  return new Set([...markdown.matchAll(/^#{1,6}\s+(.+)$/gm)].map(([, heading]) => heading
    .trim().toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, "").replace(/ /g, "-")));
}

function catalog(markdown, start, end) {
  const startIndex = markdown.indexOf(start);
  const endIndex = markdown.indexOf(end, startIndex);
  assert.notEqual(startIndex, -1, `Missing catalog heading: ${start}`);
  assert.notEqual(endIndex, -1, `Missing catalog end heading: ${end}`);
  return markdown.slice(startIndex, endIndex);
}

test("overview pages stay compact and expose the requested entry points", () => {
  const english = read("README.md");
  const german = read("liesmich.md");

  assert.ok(english.split("\n").length < 150, "README.md is no longer compact");
  assert.ok(german.split("\n").length < 150, "liesmich.md is no longer compact");

  for (const heading of ["## BlockSign", "## Account, billing, €0 subscription and pay per use", "## API", "## MCP", "## Core features", "## Integrations and packages", "## Documentation by system type"]) {
    assert.ok(english.includes(heading), `README.md misses ${heading}`);
  }
  for (const heading of ["## BlockSign", "## Konto, Abrechnung, 0-€-Abonnement und Pay-per-Use", "## API", "## MCP", "## Kernfunktionen", "## Integrationen und Pakete", "## Dokumentation nach Systemtyp"]) {
    assert.ok(german.includes(heading), `liesmich.md misses ${heading}`);
  }
});

test("every plugin appears exactly once in both integration catalogs", () => {
  const plugins = readdirSync(join(root, "plugins"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const english = catalog(read("README.md"), "## Integrations and packages", "## Documentation by system type");
  const german = catalog(read("liesmich.md"), "## Integrationen und Pakete", "## Dokumentation nach Systemtyp");

  assert.equal(plugins.length, 32, "Update the catalog test when adding or removing plugins");
  for (const plugin of plugins) {
    const guide = `plugins/${plugin}/README.md`;
    assert.ok(existsSync(join(root, guide)), `${plugin} has no README.md`);
    assert.equal(english.split(guide).length - 1, 1, `${plugin} must occur once in the English catalog`);
    assert.equal(german.split(guide).length - 1, 1, `${plugin} must occur once in the German catalog`);
  }
});

test("local links in the new documentation system resolve", () => {
  for (const relativePath of [...overviewFiles, ...detailFiles]) {
    const markdown = read(relativePath);
    for (const match of markdown.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const target = match[1].trim();
      if (/^(?:https?:|mailto:|#)/.test(target)) continue;
      const [localTarget, anchor] = target.split("#", 2);
      const resolved = resolve(root, dirname(relativePath), localTarget);
      assert.ok(
        existsSync(resolved),
        `${relativePath} contains a broken local link: ${target}`,
      );
      if (anchor && resolved.endsWith(".md")) {
        assert.ok(anchors(readFileSync(resolved, "utf8")).has(anchor), `${relativePath} contains a broken heading link: ${target}`);
      }
    }
  }
});
