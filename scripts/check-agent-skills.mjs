import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  CLAUDE_ONLY_SKILLS,
  MIRRORED_SKILLS,
  agentsSkills,
  claudeSkills,
  expectedMirror,
  listFiles,
} from "./sync-agent-skills.mjs";

const JUNK = new Set([".DS_Store", "Thumbs.db"]);
const errors = [];

const dirs = (root) =>
  readdirSync(root).filter((n) => !JUNK.has(n) && statSync(join(root, n)).isDirectory());
const isOpenspec = (n) => n.startsWith("openspec-");

const claudeDirs = dirs(claudeSkills);
const agentsEntries = readdirSync(agentsSkills).filter((n) => !JUNK.has(n));

for (const name of claudeDirs) {
  if (!isOpenspec(name) && !MIRRORED_SKILLS.includes(name) && !CLAUDE_ONLY_SKILLS.includes(name)) {
    errors.push(`.claude/skills/${name}: not listed in MIRRORED_SKILLS or CLAUDE_ONLY_SKILLS (scripts/sync-agent-skills.mjs)`);
  }
}

for (const name of MIRRORED_SKILLS) {
  if (!claudeDirs.includes(name)) errors.push(`.claude/skills/${name}: missing`);
  if (!agentsEntries.includes(name)) errors.push(`.agents/skills/${name}: missing (run npm run skills:sync)`);
}

for (const name of claudeDirs.filter(isOpenspec)) {
  if (!agentsEntries.includes(name)) errors.push(`.agents/skills/${name}: missing (run openspec update)`);
}
for (const name of agentsEntries.filter(isOpenspec)) {
  if (!claudeDirs.includes(name)) errors.push(`.claude/skills/${name}: missing (run openspec update)`);
}

for (const name of agentsEntries) {
  const ok =
    isOpenspec(name) ||
    MIRRORED_SKILLS.includes(name) ||
    (name === ".openspec-target" && statSync(join(agentsSkills, name)).isFile());
  if (!ok) errors.push(`.agents/skills/${name}: unexpected entry`);
}

const expected = expectedMirror();
const actual = new Set();
for (const skill of MIRRORED_SKILLS) {
  const base = join(agentsSkills, skill);
  if (!existsSync(base)) continue;
  for (const file of listFiles(base)) actual.add(`${skill}/${file}`);
}
for (const [path, bytes] of expected) {
  if (!actual.has(path)) errors.push(`.agents/skills/${path}: missing (run npm run skills:sync)`);
  else if (!readFileSync(join(agentsSkills, path)).equals(bytes)) {
    errors.push(`.agents/skills/${path}: differs from .claude/skills (run npm run skills:sync)`);
  }
}
for (const path of actual) {
  if (!expected.has(path)) errors.push(`.agents/skills/${path}: not in .claude/skills (run npm run skills:sync)`);
}

if (errors.length > 0) {
  for (const e of errors) console.error(e);
  process.exit(1);
}
console.log("agent skills ok");
