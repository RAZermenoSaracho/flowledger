import test from 'node:test';
import assert from 'node:assert/strict';
import { checkWorkflows } from '../check-workflows.mjs';

const cases = [
  ['flow mapping runner expression fails', 'checks.yml', 'b: { runs-on: "${{ vars.R }}", steps: [] }', true],
  ['custom Ubuntu runner fails', 'checks.yml', 'runs-on: ubuntu-mybox', true],
  ['escaped trigger fails', 'checks.yml', 'on: "pull_\\x72equest_target"', true],
  ['Ubuntu ARM runner passes', 'checks.yml', 'runs-on: ubuntu-24.04-arm', false],
  ['large macOS runner passes', 'checks.yml', 'runs-on: macos-14-xlarge', false],
  ['GitHub-hosted workflow passes', 'checks.yml', 'on: push\njobs:\n  test:\n    runs-on: ubuntu-latest', false],
  ['former production self-hosted runner workflow fails', 'deploy-prod.yml', 'runs-on: self-hosted', true],
  ['scalar self-hosted runner fails', 'checks.yml', 'runs-on: self-hosted', true],
  ['inline runner list fails', 'checks.yml', 'runs-on: [self-hosted, linux]', true],
  ['block runner list fails', 'checks.yml', 'runs-on:\n  - self-hosted\n  - linux', true],
  ['pull_request_target key fails', 'checks.yml', 'on:\n  pull_request_target:', true],
  ['inline trigger list fails', 'checks.yml', 'on: [push, pull_request_target]', true],
  ['commented runner passes', 'checks.yml', '# runs-on: self-hosted', false],
  ['block trigger list fails', 'checks.yml', 'on:\n  - push\n  - pull_request_target', true],
  ['trailing comments pass', 'checks.yml', 'on: push # pull_request_target:\nruns-on: ubuntu-latest # self-hosted', false],
  ['scalar trigger fails', 'checks.yml', 'on: pull_request_target', true],
  ['flow mapping trigger fails', 'checks.yml', 'on: { pull_request_target: {} }', true],
  ['mixed-case self-hosted fails', 'checks.yml', 'runs-on: Self-Hosted', true],
  ['runner expression fails', 'checks.yml', 'runs-on: ${{ matrix.os }}', true],
  ['runner mapping fails', 'checks.yml', 'runs-on:\n  group: prod\n  labels: x', true],
  ['self-hosted matrix fails', 'checks.yml', 'os: [self-hosted]\nruns-on: ubuntu-24.04', true],
  ['hosted inline list passes', 'checks.yml', 'runs-on: [ubuntu-24.04]', false],
  ['macOS runner passes', 'checks.yml', 'runs-on: macos-14', false],
  ['hosted block list passes', 'checks.yml', 'runs-on:\n  - ubuntu-24.04\n  - windows-latest', false],
  ['runner alias fails', 'checks.yml', 'runs-on: *runner', true],
  ['custom runner fails', 'checks.yml', 'runs-on: custom', true],
  ['empty runner fails', 'checks.yml', 'runs-on:', true],
];

for (const [title, name, text, fails] of cases) {
  test(title, () => {
    const errors = checkWorkflows([{ name, text }]);
    assert.equal(errors.length, fails ? 1 : 0);
    if (fails) assert.ok(errors[0].startsWith(`${name}: `));
  });
}
