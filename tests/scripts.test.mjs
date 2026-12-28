import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const subscription = '11111111-1111-4111-8111-111111111111';
const target = ['--subscription', 'test-subscription', '--resource-group', 'rg-script-test'];

function harness(t, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pqc scripts '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const log = join(dir, 'azure.jsonl');
  const az = join(root, 'tests/fake-azure.py');
  return {
    run(name, args = [], input = '') {
      const result = spawnSync(join(root, 'scripts', name), args, {
        cwd: dir, encoding: 'utf8', input, timeout: 15000,
        env: {
          ...process.env, AZ: az, SCRIPT_AZ_LOG: log,
          SCRIPT_AZ_CREATED: join(dir, 'created'), ...env,
        },
      });
      assert.ifError(result.error);
      return result;
    },
    calls() {
      try {
        return readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
      } catch (error) {
        if (error.code === 'ENOENT') return [];
        throw error;
      }
    },
  };
}

for (const state of ['new', 'owned']) {
  test(`deploy provisions and packages the backend in an explicitly scoped ${state} group`, (t) => {
    const h = harness(t, { SCRIPT_AZ_GROUP: state });
    const result = h.run('deploy', [...target, '--location', 'japanwest',
      '--allowed-origin', 'http://127.0.0.1:4173', '--sku', 'B1']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /https:\/\/demo-app\.azurewebsites\.net/);
    const calls = h.calls();
    assert.equal(calls.filter(({ args }) => args.slice(0, 2).join(' ') === 'group create').length,
      state === 'new' ? 1 : 0);
    if (state === 'new') {
      assert.ok(calls.find(({ args }) => args[1] === 'create').args
        .includes('managed-by=appservice-pqc-sample'));
    }
    for (const { args } of calls) {
      assert.equal(args[args.indexOf('--subscription') + 1],
        args[0] === 'account' ? 'test-subscription' : subscription);
      assert.ok(!args.includes('login') && !args.includes('set'));
    }

    const deployment = calls.find(({ args }) => args[0] === 'deployment').args;
    assert.ok(deployment.includes(join(root, 'infra/main.bicep')));
    assert.ok(deployment.includes('allowedOrigin=http://127.0.0.1:4173'));
    const upload = calls.find(({ args }) => args[0] === 'webapp');
    assert.deepEqual(upload.files, ['backend/app.mjs', 'backend/server.mjs']);
    assert.equal(upload.args[upload.args.indexOf('--name') + 1], 'demo-app');
  });
}

test('deploy refuses an unmarked existing group before changing it', (t) => {
  const h = harness(t, { SCRIPT_AZ_GROUP: 'unowned' });
  const result = h.run('deploy', [...target, '--location', 'japanwest']);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /dedicated|managed|tag/i);
  assert.ok(h.calls().every(({ args }) =>
    !['deployment', 'webapp'].includes(args[0]) && args[1] !== 'create'));
});

for (const operation of ['account show', 'group exists', 'group show', 'deployment group', 'webapp deploy']) {
  test(`deploy propagates failure of ${operation}`, (t) => {
    const h = harness(t, { SCRIPT_AZ_FAIL: operation });
    const result = h.run('deploy', [...target, '--location', 'japanwest']);
    assert.notEqual(result.status, 0);
    const calls = h.calls();
    assert.equal(calls.at(-1).args.slice(0, 2).join(' '), operation);
  });
}

test('deploy refuses malformed deployment output before uploading', (t) => {
  const h = harness(t, { SCRIPT_AZ_BAD_OUTPUT: '1' });
  const result = h.run('deploy', [...target, '--location', 'japanwest']);
  assert.notEqual(result.status, 0);
  assert.ok(h.calls().some(({ args }) => args[0] === 'deployment'));
  assert.ok(h.calls().every(({ args }) => args[0] !== 'webapp'));
});

test('cleanup displays scoped resources and deletes only after the exact group name', (t) => {
  const h = harness(t);
  const result = h.run('cleanup', target, 'rg-script-test\n');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /demo-app/);
  assert.match(result.stdout, /11111111-1111-4111-8111-111111111111/);
  assert.match(result.stdout, /Deleted dedicated resource group: rg-script-test \(confirmed absent\)/);
  const calls = h.calls();
  assert.deepEqual(calls.map(({ args }) => args.slice(0, 2).join(' ')),
    ['account show', 'group show', 'resource list', 'group delete', 'group exists']);
  for (const { args } of calls.slice(1)) {
    assert.equal(args[args.indexOf('--subscription') + 1], subscription);
  }
  for (const { args } of calls.slice(-2)) {
    assert.equal(args[args.indexOf('--name') + 1], 'rg-script-test');
  }
});

for (const env of [{ SCRIPT_AZ_AFTER_DELETE: 'true' }, { SCRIPT_AZ_FAIL: 'group exists' }]) {
  test(`cleanup does not report completion when Azure cannot confirm absence ${JSON.stringify(env)}`, (t) => {
    const h = harness(t, env);
    const result = h.run('cleanup', target, 'rg-script-test\n');
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout, /Deleted dedicated resource group/);
    assert.match(result.stderr, /Cleanup not confirmed/);
    assert.deepEqual(h.calls().slice(-2).map(({ args }) => args.slice(0, 2).join(' ')),
      ['group delete', 'group exists']);
  });
}

for (const input of ['', 'yes\n', 'rg-other\n']) {
  test(`cleanup refuses absent or incorrect confirmation ${JSON.stringify(input)}`, (t) => {
    const h = harness(t);
    assert.notEqual(h.run('cleanup', target, input).status, 0);
    assert.ok(h.calls().some(({ args }) => args[0] === 'resource'));
    assert.ok(h.calls().every(({ args }) => args[1] !== 'delete'));
  });
}

for (const env of [
  { SCRIPT_AZ_GROUP: 'unowned' },
  { SCRIPT_AZ_WRONG_TARGET: '1' },
  { SCRIPT_AZ_FAIL: 'group show' },
  { SCRIPT_AZ_FAIL: 'resource list' },
]) {
  test(`cleanup refuses unsafe or unreadable target ${JSON.stringify(env)}`, (t) => {
    const h = harness(t, env);
    assert.notEqual(h.run('cleanup', target, 'rg-script-test\n').status, 0);
    assert.ok(h.calls().some(({ args }) => args.slice(0, 2).join(' ') === 'group show'));
    assert.ok(h.calls().every(({ args }) => args[1] !== 'delete'));
  });
}

for (const name of ['deploy', 'cleanup']) {
  test(`${name} rejects invalid arguments without Azure calls and provides help`, (t) => {
    const h = harness(t);
    for (const args of [[], ['--subscription'], [...target, '--unknown'],
      [...target, '--subscription', ''], [...target, '--resource-group', '../other']]) {
      assert.equal(h.run(name, args).status, 2);
    }
    assert.deepEqual(h.calls(), []);
    const help = h.run(name, ['--help']);
    assert.equal(help.status, 0, help.stderr);
    assert.ok(help.stdout.startsWith(`Usage: ./scripts/${name} `));
  });
}

function checkHarness(t, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pqc checks '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const log = join(dir, 'checks.jsonl');
  const fake = join(dir, 'check.mjs');
  writeFileSync(fake, `#!${process.execPath}
import { appendFileSync } from 'node:fs';
import { basename } from 'node:path';
const name = basename(process.argv[1]);
const args = process.argv.slice(2);
appendFileSync(process.env.CHECK_LOG, JSON.stringify({name, args, cwd: process.cwd()}) + '\\n');
if ([name, ...args].join(' ') === process.env.CHECK_FAIL) process.exit(9);
if (name === 'gofmt' && process.env.CHECK_UNFORMATTED) console.log('clients/go/probe.go');
`);
  chmodSync(fake, 0o755);
  for (const name of ['npm', 'go', 'gofmt', 'bash', 'python3', 'az']) {
    symlinkSync(fake, join(bin, name));
  }
  return {
    run() {
      return spawnSync('/bin/bash', [join(root, 'script/test')], {
        cwd: dir, encoding: 'utf8', timeout: 15000,
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, CHECK_LOG: log, ...env },
      });
    },
    calls() {
      try {
        return readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
      } catch (error) {
        if (error.code === 'ENOENT') return [];
        throw error;
      }
    },
  };
}

test('test entry point runs all CI checks from the repository root without installation', (t) => {
  const h = checkHarness(t);
  const result = h.run();
  assert.equal(result.status, 0, result.stderr);
  const calls = h.calls();
  const commands = calls.map(({ name, args }) => [name, ...args].join(' '));
  assert.deepEqual(commands.filter((command) => !command.startsWith('bash -n ')), [
    'npm run test:unit', 'npm run test:ui -- --project=chromium',
    'go -C clients/go test -race ./...', 'go -C clients/go vet ./...',
    'gofmt -l clients/go', 'bash tests/test-verify.sh', 'bash tests/test-conformance.sh',
    'bash tests/test-e2e.sh', 'bash tests/test-deploy.sh', 'python3 tests/test_pq_client.py',
    'az bicep build --file infra/main.bicep --stdout',
  ]);
  for (const file of ['script/server', 'script/test', 'script/deploy', 'script/cleanup',
    'script/lib/azure.sh', 'scripts/deploy', 'scripts/cleanup', 'scripts/client-conformance.sh', 'scripts/deploy-app.sh',
    'scripts/e2e.sh', 'scripts/verify-pqc.sh']) {
    assert.ok(commands.includes(`bash -n ${file}`), `Missing syntax check: ${file}`);
  }
  assert.ok(calls.every(({ cwd }) => cwd === root));
});

for (const command of ['npm run test:unit', 'go -C clients/go test -race ./...', 'gofmt -l clients/go']) {
  test(`test entry point stops and propagates ${command} failure`, (t) => {
    const h = checkHarness(t, { CHECK_FAIL: command });
    assert.equal(h.run().status, 9);
    const last = h.calls().at(-1);
    assert.equal([last.name, ...last.args].join(' '), command);
  });
}

test('test entry point rejects unformatted Go without modifying files', (t) => {
  const h = checkHarness(t, { CHECK_UNFORMATTED: '1' });
  const result = h.run();
  assert.notEqual(result.status, 0);
  assert.match(result.stdout + result.stderr, /clients\/go\/probe.go/);
  assert.equal(h.calls().at(-1).name, 'gofmt');
});
