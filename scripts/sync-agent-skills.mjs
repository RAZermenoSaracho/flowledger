import { Buffer } from "node:buffer";
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

const repoRoot = join(import.meta.dirname, "..");
export const claudeSkills = join(repoRoot, ".claude", "skills");
export const agentsSkills = join(repoRoot, ".agents", "skills");

/** Skills authored once under `.claude/skills` and mirrored byte-for-byte (plus path rewrite) into `.agents/skills`. */
export const MIRRORED_SKILLS = [
  "banner-design",
  "brand",
  "design",
  "design-system",
  "slides",
  "ui-styling",
  "ui-ux-pro-max",
];

/** Skills that exist only in the Claude tree on purpose. */
export const CLAUDE_ONLY_SKILLS = ["deploy"];

const JUNK = new Set([".DS_Store", "Thumbs.db", "__pycache__"]);

/** Lists every file under `dir` as POSIX-style relative paths, skipping OS and Python junk. */
export function listFiles(dir) {
  const out = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (JUNK.has(entry.name) || entry.name.endsWith(".pyc")) continue;
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(relative(dir, full).split("\\").join("/"));
    }
  };
  walk(dir);
  return out.sort();
}

/**
 * Returns the bytes the Codex mirror must hold for a canonical file.
 * Only `SKILL.md` is rewritten: its command examples must point at the tree Codex reads.
 */
export function mirrorContent(relPath, bytes) {
  if (relPath !== "SKILL.md") return bytes;
  return Buffer.from(bytes.toString("utf8").replaceAll(".claude/skills/", ".agents/skills/"));
}

/** Maps `<skill>/<file>` to the expected mirror bytes for every mirrored skill present in `.claude/skills`. */
export function expectedMirror() {
  const expected = new Map();
  for (const skill of MIRRORED_SKILLS) {
    const base = join(claudeSkills, skill);
    if (!existsSync(base)) continue;
    for (const file of listFiles(base)) {
      expected.set(`${skill}/${file}`, mirrorContent(file, readFileSync(join(base, file))));
    }
  }
  return expected;
}

/** Rebuilds the mirrored skills in `.agents/skills` from `.claude/skills`; generator-owned `openspec-*` are untouched. */
export function sync() {
  for (const skill of MIRRORED_SKILLS) {
    const src = join(claudeSkills, skill);
    const dest = join(agentsSkills, skill);
    rmSync(dest, { recursive: true, force: true });
    if (!existsSync(src)) continue;
    cpSync(src, dest, { recursive: true, filter: (p) => !JUNK.has(p.split(/[\\/]/).pop()) && !p.endsWith(".pyc") });
    const entry = join(dest, "SKILL.md");
    if (existsSync(entry)) writeFileSync(entry, mirrorContent("SKILL.md", readFileSync(entry)));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  sync();
  console.log(`synced ${MIRRORED_SKILLS.length} skills into .agents/skills`);
}
