#!/usr/bin/env node
import { cli } from "@blocksign/esign-core/connect-cli";
import { readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
if (args[0] !== "update" || args.includes("--help")) {
  await cli(args);
} else {
  const report = data => console.log(args.includes("--json") ? JSON.stringify(data) : data);
  try {
    const read = path => JSON.parse(readFileSync(path,"utf8"));
    const root = fileURLToPath(new URL(".", import.meta.url));
    const installed = {cli:read(join(root,"package.json")).version,
      core:read(new URL("../package.json",import.meta.resolve("@blocksign/esign-core"))).version};
    const index = args.indexOf("--from");
    if (index < 0) {
      report({installed, action:"Use update --from DIR with the trusted CI SDK artifact."});
    } else {
      const dir = resolve(args[index+1]);
      const {cli,core,hashes} = read(join(dir,"blocksign-versions.json"));
      const valid = value => typeof value === "string" && /^\d+\.\d+\.\d+$/.test(value);
      if (![cli,core,installed.cli,installed.core].every(valid)) throw Error();
      const names = ["blocksign-cli-"+cli+".tgz","blocksign-esign-core-"+core+".tgz"];
      for (const name of names) {
        if (createHash("sha256").update(readFileSync(join(dir,name))).digest("hex") !== hashes[name]) throw Error();
      }
      const compare = (a,b) => a.localeCompare(b,"en",{numeric:true});
      const eligible = compare(cli,installed.cli)>=0 && compare(core,installed.core)>=0 &&
        (cli!==installed.cli || core!==installed.core);
      let applied = false;
      if (eligible && args.includes("--apply")) {
        if (!args.includes("--yes") || realpathSync("node_modules/@blocksign/cli") !== realpathSync(root)) throw Error();
        const result = spawnSync("npm",["install","--offline","--ignore-scripts","--no-audit","--no-fund",
          ...names.map(name=>join(dir,name))],{stdio:["ignore","ignore","ignore"]});
        if (result.status !== 0) throw Error();
        applied = true;
      }
      report({installed,available:{cli,core},eligible,applied});
    }
  } catch {
    report({error:"check_artifacts_local_installation_and_confirmation"});
    process.exitCode = 1;
  }
}
