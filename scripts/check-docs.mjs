#!/usr/bin/env node
/**
 * Documentation reference check.
 *
 * Fails (exit 1) when a Markdown file has a relative link to a missing file, or when any
 * tracked text file has a backticked `docs/...` path that does not exist. Prints one
 * `file:line -> target` line per failure. Node standard library only.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const SKIP = [/^node_modules\//, /(^|\/)node_modules\//, /^\.agents\/skills\//, /^\.claude\/skills\/(?!deploy\/)/, /^openspec\/changes\//, /package-lock\.json$/];
const TEXT = /\.(md|ts|tsx|js|mjs|cjs|json|ya?ml|sh)$/;

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter((f) => f && TEXT.test(f) && !SKIP.some((re) => re.test(f)) && existsSync(join(root, f)));

const failures = [];
for (const file of files) {
  const lines = readFileSync(join(root, file), 'utf8').split('\n');
  const isMarkdown = file.endsWith('.md');
  let fenced = false;
  lines.forEach((line, i) => {
    if (isMarkdown && /^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const targets = [];
    for (const m of line.matchAll(/`(docs\/[^`\s]+)`/g)) targets.push([m[1], root]);
    if (isMarkdown && !fenced) {
      for (const m of line.matchAll(/\]\(([^)\s]+)\)/g)) {
        if (!/^([a-z][a-z0-9+.-]*:|#|\/)/i.test(m[1])) targets.push([m[1], join(root, dirname(file))]);
      }
    }
    for (const [raw, base] of targets) {
      const path = raw.split('#')[0].replace(/[.,;:]+$/, '');
      if (!path || /[*<>{}$]/.test(path)) continue;
      if (!existsSync(resolve(base, path))) failures.push(`${file}:${i + 1} -> ${raw}`);
    }
  });
}

if (failures.length > 0) {
  console.error(failures.join('\n'));
  console.error(`\n${failures.length} broken documentation reference(s).`);
  process.exit(1);
}
console.log(`docs:check OK (${files.length} files)`);
