import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", ".agents", "skills");
const junk = new Set([".DS_Store", "Thumbs.db"]);

const offenders = readdirSync(root).filter((name) => {
  if (junk.has(name)) return false;
  if (name === ".openspec-target") return !statSync(join(root, name)).isFile();
  return !(name.startsWith("openspec-") && statSync(join(root, name)).isDirectory());
});

if (offenders.length > 0) {
  for (const name of offenders) {
    console.error(`.agents/skills/${name}: only openspec-* directories and .openspec-target are allowed; vendored skills belong in .claude/skills`);
  }
  process.exit(1);
}
console.log(".agents/skills layout ok");
