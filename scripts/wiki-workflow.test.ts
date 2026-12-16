import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const workflow = readFileSync(new URL('../.github/workflows/wiki.yml', import.meta.url), 'utf8');

test('wiki publishes current reviewed main and reports the checked-out source SHA', () => {
  assert.match(workflow, /if: github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /ref: refs\/heads\/main/);
  assert.match(workflow, /source_sha="\$\(git rev-parse HEAD\)"/);
  assert.match(workflow, /SOURCE_SHA: \$\{\{ steps\.source\.outputs\.sha \}\}/);
  assert.doesNotMatch(workflow, /\$GITHUB_SHA/);
});

test('wiki refuses live-only pages instead of deleting the wiki tree', () => {
  assert.match(workflow, /git ls-files -z/);
  assert.match(workflow, /if \[ ! -f "\$src\/\$page" \]; then/);
  assert.match(workflow, /live-only wiki page/);
  assert.doesNotMatch(workflow, /git rm|rm -rf/);
  assert.ok(workflow.indexOf('git ls-files -z') < workflow.indexOf('cp -R'));
  assert.match(workflow, /persist-credentials: false/);
});

for (const { pages, expected } of [
  { pages: 'Home.md', expected: 0 },
  { pages: 'Home.md\\0Live-only.md', expected: 1 },
  { pages: 'Home.md\\0Live only\\npage.md', expected: 1 },
]) {
  test(`publication guard handles NUL-delimited page list ${JSON.stringify(pages)}`, () => {
    const start = workflow.indexOf('git ls-files -z');
    const end = workflow.indexOf('cp -R');
    assert.ok(start >= 0 && end > start);
    const guard = workflow.slice(start, end);
    const result = spawnSync('bash', ['-c', `set -euo pipefail\ngit() { printf '%b\\0' "$PAGES"; }\n${guard}\nprintf 'publish-ready'`], {
      encoding: 'utf8',
      env: { ...process.env, src: fileURLToPath(new URL('../docs/wiki', import.meta.url)), PAGES: pages },
    });
    assert.equal(result.status, expected, result.stderr);
    assert.equal(result.stdout.includes('publish-ready'), expected === 0);
  });
}
