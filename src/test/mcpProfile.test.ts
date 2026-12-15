/** main/mcpProfile: the `mcpProfile` request field of the host's mobile keep-alive (outside the spawn-inbox contract). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { resolveMcpProfile, requestedMcpProfile, profilesDir } from '../main/mcpProfile';
import { buildSpawnCmd } from '../core/commandBus';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-profile-'));
fs.mkdirSync(profilesDir(home), { recursive: true });
fs.writeFileSync(path.join(profilesDir(home), 'mobile-min.json'), '{"mcpServers":{}}');

test('mcpProfile: absent or empty adds nothing (control: every other request is unchanged)', () => {
  for (const v of [undefined, null, '']) assert.deepEqual(resolveMcpProfile(v, home), { args: [] });
});

test('mcpProfile: a profile that exists limits the session to its servers', () => {
  const r = resolveMcpProfile('mobile-min', home);
  assert.deepEqual(r, { args: ['--strict-mcp-config', `--mcp-config=${path.join(profilesDir(home), 'mobile-min.json')}`] });
});

test('mcpProfile: the launch line keeps the task out of --mcp-config (the option is variadic)', () => {
  const r = resolveMcpProfile('mobile-min', home);
  assert.ok('args' in r);
  const cmd = buildSpawnCmd('claude', 'wall-e-mobile', { task: 'go', extraArgs: (r as { args: string[] }).args, shell: 'posix' });
  assert.ok(!/--mcp-config\s/.test(cmd), `no separate-value form in: ${cmd}`);
  assert.ok(/--mcp-config=\S+ 'go'$/.test(cmd), `the task comes after a single-token option: ${cmd}`);
});

test('mcpProfile: a missing profile is an error, never a launch without it', () => {
  const r = resolveMcpProfile('nope', home);
  assert.ok('error' in r && /nope/.test(r.error) && /not launched without it/.test(r.error));
});

test('mcpProfile: a name that could leave the folder is refused', () => {
  for (const v of ['../x', 'a/b', 'a\\b', '.hidden', 'x'.repeat(41), 42, {}, ['mobile-min']]) {
    const r = resolveMcpProfile(v, home);
    assert.ok('error' in r, `refused: ${JSON.stringify(v)}`);
  }
});

test('mcpProfile: the field is read from the held request file, BOM and bad JSON included', () => {
  const f = path.join(home, 'req.json');
  fs.writeFileSync(f, '﻿' + JSON.stringify({ name: 'w', mcpProfile: 'mobile-min' }));
  assert.equal(requestedMcpProfile(f), 'mobile-min');
  fs.writeFileSync(f, '{ not json');
  assert.equal(requestedMcpProfile(f), undefined);
  assert.equal(requestedMcpProfile(path.join(home, 'gone.json')), undefined);
});
