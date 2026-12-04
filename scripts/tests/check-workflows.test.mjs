import test from 'node:test';
import assert from 'node:assert/strict';
import { checkWorkflows } from '../check-workflows.mjs';

const cases = [
  ['GitHub-hosted workflow passes', 'checks.yml', 'on: push\njobs:\n  test:\n    runs-on: ubuntu-latest', false],
  ['production self-hosted runner passes', 'deploy-prod.yml', 'runs-on: self-hosted', false],
  ['scalar self-hosted runner fails', 'checks.yml', 'runs-on: self-hosted', true],
  ['inline runner list fails', 'checks.yml', 'runs-on: [self-hosted, linux]', true],
  ['block runner list fails', 'checks.yml', 'runs-on:\n  - self-hosted\n  - linux', true],
  ['pull_request_target key fails', 'checks.yml', 'on:\n  pull_request_target:', true],
  ['inline trigger list fails', 'checks.yml', 'on: [push, pull_request_target]', true],
  ['commented runner passes', 'checks.yml', '# runs-on: self-hosted', false],
  ['block trigger list fails', 'checks.yml', 'on:\n  - push\n  - pull_request_target', true],
  ['trailing comments pass', 'checks.yml', 'on: push # pull_request_target:\nruns-on: ubuntu-latest # self-hosted', false],
];

test('workflow trigger and runner policy cases', () => {
  for (const [title, name, text, fails] of cases) {
    const errors = checkWorkflows([{ name, text }]);
    assert.equal(errors.length, fails ? 1 : 0, title);
    if (fails) assert.ok(errors[0].startsWith(`${name}: `));
  }
});
