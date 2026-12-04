import { readdir, readFile } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
import { pathToFileURL } from 'node:url';

function withoutComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const character = line[i];
    if (quote) {
      if (character === quote && (quote !== '"' || line[i - 1] !== '\\')) quote = null;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

/** Checks workflow sources for prohibited triggers and runner assignments. */
export function checkWorkflows(files) {
  const errors = [];
  for (const { name, text } of files) {
    let runnerIndent = null;
    let prohibitedTrigger = false;
    let prohibitedRunner = false;
    for (const source of text.split(/\r?\n/)) {
      const line = withoutComment(source);
      if (!line.trim()) continue;
      const indent = line.search(/\S/);
      if (runnerIndent !== null && indent <= runnerIndent) runnerIndent = null;
      if (/^\s*(?:["']?pull_request_target["']?\s*:|-\s*["']?pull_request_target["']?\s*$)/.test(line)
        || /^\s*["']?on["']?\s*:\s*\[[^\]]*\bpull_request_target\b/.test(line)) {
        prohibitedTrigger = true;
      }
      const runner = line.match(/^\s*runs-on\s*:\s*(.*)$/);
      if (runner) {
        runnerIndent = indent;
        if (/(?:^|[\s\[,'"])self-hosted(?:$|[\s\],'"])/.test(runner[1])) prohibitedRunner = true;
      } else if (runnerIndent !== null && /^\s*-\s*["']?self-hosted["']?\s*$/.test(line)) {
        prohibitedRunner = true;
      }
    }
    if (prohibitedTrigger) errors.push(`${name}: pull_request_target trigger is prohibited`);
    if (prohibitedRunner && basename(name) !== 'deploy-prod.yml') {
      errors.push(`${name}: self-hosted runners are only allowed in deploy-prod.yml`);
    }
  }
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const directory = resolve(import.meta.dirname, '../.github/workflows');
  const names = (await readdir(directory)).filter((name) => /\.ya?ml$/.test(name)).sort();
  const files = await Promise.all(names.map(async (name) => ({
    name,
    text: await readFile(resolve(directory, name), 'utf8'),
  })));
  const errors = checkWorkflows(files);
  if (errors.length) {
    for (const error of errors) console.error(error);
    process.exitCode = 1;
  } else {
    console.log('workflows ok');
  }
}
