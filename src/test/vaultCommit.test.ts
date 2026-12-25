/** Host commits into a vault whose pre-commit hook refuses a raw `git commit`. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { vaultCommit } from '../host/vaultCommit';

const author = { name: 'AIOS memory', email: 'memory@aios.local' };

function repo(): { dir: string; git: (...a: string[]) => string; file: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-commit-'));
  const git = (...a: string[]) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.name', 'x'); git('config', 'user.email', 'x@x');
  const file = path.join(dir, 'vault', '00 - notes', 'n.md');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'n\n');
  return { dir, git, file };
}

test('host commit: goes through the vault aios-commit, with its author, without pushing', async () => {
  const r = repo();
  const script = path.join(r.dir, 'hooks', 'vault', 'aios-commit');
  fs.mkdirSync(path.dirname(script), { recursive: true });
  fs.writeFileSync(script, '#!/usr/bin/env bash\nprintf \'%s\\n\' "$0" "$GIT_AUTHOR_NAME" "$@" > called.txt\n');
  assert.equal(await vaultCommit(r.dir, [r.file], 'memory: x', author), null);
  assert.deepEqual(fs.readFileSync(path.join(r.dir, 'called.txt'), 'utf8').trim().split('\n'),
    ['hooks/vault/aios-commit', 'AIOS memory', '-m', 'memory: x', '--no-push', '--', 'vault/00 - notes/n.md']);
});

test('host commit: a refusal comes back with the script\'s reason', async () => {
  const r = repo();
  const script = path.join(r.dir, 'hooks', 'vault', 'aios-commit');
  fs.mkdirSync(path.dirname(script), { recursive: true });
  fs.writeFileSync(script, '#!/usr/bin/env bash\necho "secret scan blocked" >&2\nexit 1\n');
  assert.match(String(await vaultCommit(r.dir, [r.file], 'm', author)), /secret scan blocked/);
});

test('host commit: a repo without aios-commit uses plain git', async () => {
  const r = repo();
  assert.equal(await vaultCommit(r.dir, [r.file], 'memory: y', author), null);
  assert.equal(r.git('log', '-1', '--format=%an|%s'), 'AIOS memory|memory: y');
});
