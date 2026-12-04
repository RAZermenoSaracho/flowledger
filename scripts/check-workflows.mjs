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

function isHostedLabel(value) {
  const literal = value.trim().replace(/^(["'])(.*)\1$/, '$2');
  return /^(ubuntu|windows|macos)-[a-z0-9.-]+$/i.test(literal);
}

function isHostedRunner(value) {
  if (value.startsWith('[') && value.endsWith(']')) {
    const labels = value.slice(1, -1).split(',');
    return labels.length > 0 && labels.every(isHostedLabel);
  }
  return isHostedLabel(value);
}

/** Checks triggers and allowlists literal GitHub-hosted runner labels except in deploy-prod.yml. */
export function checkWorkflows(files) {
  const errors = [];
  for (const { name, text } of files) {
    let runnerIndent = null;
    let runnerItems = 0;
    let prohibitedTrigger = false;
    let prohibitedRunner = false;
    for (const source of text.split(/\r?\n/)) {
      const line = withoutComment(source);
      if (!line.trim()) continue;
      const indent = line.search(/\S/);
      if (runnerIndent !== null && indent <= runnerIndent && !/^\s*-\s+/.test(line)) {
        if (!runnerItems) prohibitedRunner = true;
        runnerIndent = null;
      }
      if (/\bpull_request_target\b/.test(line)) prohibitedTrigger = true;
      if (/self-hosted/i.test(line)) prohibitedRunner = true;
      const runner = line.match(/^\s*["']?runs-on["']?\s*:\s*(.*)$/);
      if (runner) {
        if (runnerIndent !== null && !runnerItems) prohibitedRunner = true;
        runnerIndent = null;
        if (runner[1].trim()) {
          if (!isHostedRunner(runner[1].trim())) prohibitedRunner = true;
        } else {
          runnerIndent = indent;
          runnerItems = 0;
        }
      } else if (runnerIndent !== null) {
        const item = line.match(/^\s*-\s+(.+)$/);
        if (!item || !isHostedLabel(item[1])) prohibitedRunner = true;
        runnerItems += 1;
      }
    }
    if (runnerIndent !== null && !runnerItems) prohibitedRunner = true;
    if (prohibitedTrigger) errors.push(`${name}: pull_request_target trigger is prohibited`);
    if (prohibitedRunner && basename(name) !== 'deploy-prod.yml') {
      errors.push(`${name}: only literal GitHub-hosted runner labels are allowed outside deploy-prod.yml`);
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
