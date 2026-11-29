/** Jarvis + Google (jarvis/google.ts): opted in per account, the operator's own server, never sending. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { googleAccounts, googleForJarvis, googleServerDef } from '../jarvis/google';
import { verdict } from '../jarvis/guard';
import { ensureWorkspace, GOOGLE_DENY } from '../jarvis/workspace';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'aios-g-'));
const server = { type: 'stdio', command: 'uvx', args: ['workspace-mcp', '--single-user'], env: { GOOGLE_CLIENT_SECRET_PATH: '/x/client_secret.json' } };

test('google: accounts come from jarvis.json only, valid addresses only', () => {
  const home = tmp();
  try {
    assert.deepEqual(googleAccounts(home), [], 'control: no file → no Google');
    fs.writeFileSync(path.join(home, 'jarvis.json'), '﻿' + JSON.stringify({ google: [' A@Example.com ', 'not-an-address', 42, 'a@example.com', 'b@ex.fr'] }));
    assert.deepEqual(googleAccounts(home), ['a@example.com', 'b@ex.fr']);
    fs.writeFileSync(path.join(home, 'jarvis.json'), JSON.stringify({ google: 'a@example.com' }));
    assert.deepEqual(googleAccounts(home), [], 'a string is not a list');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('google: the server is the one Claude Code already has (user scope, else the framework project)', () => {
  const d = tmp();
  try {
    const cj = path.join(d, 'claude.json');
    const fw = path.join(d, 'aios');
    fs.mkdirSync(fw);
    fs.writeFileSync(cj, JSON.stringify({ projects: { [fw.replace(/\\/g, '/')]: { mcpServers: { 'google-workspace': server } } } }));
    assert.deepEqual(googleServerDef(fw, cj), server, 'project scope, slashes and case ignored');
    assert.equal(googleServerDef(path.join(d, 'other'), cj), null, 'another project does not count');
    fs.writeFileSync(cj, JSON.stringify({ mcpServers: { 'google-workspace': { command: 'user' } } }));
    assert.deepEqual(googleServerDef(path.join(d, 'other'), cj), { command: 'user' });
    assert.equal(googleServerDef(fw, path.join(d, 'missing.json')), null);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('google: accounts without a server, or a server without accounts → nothing', () => {
  const d = tmp();
  try {
    const cj = path.join(d, 'claude.json');
    fs.writeFileSync(cj, JSON.stringify({ mcpServers: { 'google-workspace': server } }));
    assert.deepEqual(googleForJarvis(d, d, cj), { servers: {}, accounts: [] }, 'control: no accounts');
    fs.writeFileSync(path.join(d, 'jarvis.json'), JSON.stringify({ google: ['a@example.com'] }));
    assert.deepEqual(googleForJarvis(d, d, cj), { servers: { 'google-workspace': server }, accounts: ['a@example.com'] });
    assert.deepEqual(googleForJarvis(d, d, path.join(d, 'none.json')), { servers: {}, accounts: [] });
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('google: sending, inviting, sharing are refused by the guard; reading and drafting are not', () => {
  const g = { roots: [os.tmpdir()], stateFile: path.join(os.tmpdir(), `aios-g-taint-${process.pid}.json`) };
  for (const t of ['send_gmail_message', 'manage_event', 'manage_gmail_filter', 'manage_out_of_office', 'manage_drive_access', 'set_drive_file_permissions']) {
    assert.match(String(verdict({ tool_name: `mcp__google-workspace__${t}`, tool_input: {} }, g)), /draft/, t);
  }
  assert.match(String(verdict({ tool_name: 'mcp__claude_ai_Gmail__send_message', tool_input: {} }, g)), /draft/);
  for (const t of ['search_gmail_messages', 'get_gmail_message_content', 'draft_gmail_message', 'batch_modify_gmail_message_labels', 'get_events']) {
    assert.equal(verdict({ tool_name: `mcp__google-workspace__${t}`, tool_input: {} }, g), null, t);
  }
});

test('google: the OAuth tokens and client secret cannot be read, by any tool', () => {
  const g = { roots: [os.tmpdir()], stateFile: path.join(os.tmpdir(), `aios-g-taint2-${process.pid}.json`) };
  const dir = path.join(os.homedir(), '.google_workspace_mcp');
  assert.match(String(verdict({ tool_name: 'Read', tool_input: { file_path: path.join(dir, 'credentials', 'a@example.com.json') } }, g)), /secret/);
  assert.match(String(verdict({ tool_name: 'Read', tool_input: { file_path: path.join(dir, 'client_secret.json') } }, g)), /secret/);
  assert.match(String(verdict({ tool_name: 'Grep', tool_input: { pattern: 'refresh', path: dir + path.sep } }, g)), /secret/);
  assert.match(String(verdict({ tool_name: 'Bash', tool_input: { command: 'cat ~/.google_workspace_mcp/credentials/a.json' } }, g)), /secret/);
  assert.equal(verdict({ tool_name: 'Read', tool_input: { file_path: path.join(os.tmpdir(), 'note.md') } }, g), null, 'control');
});

test('google: workspace — persona names the accounts, settings deny the outward tools, server removed when off', () => {
  const home = tmp();
  try {
    const fw = path.join(home, 'fw');
    const ws = ensureWorkspace(home, fw, path.join(home, 'guard.js'), process.execPath, { 'google-workspace': server }, undefined, ['a@example.com', 'b@ex.fr']);
    const p = fs.readFileSync(path.join(ws.dir, 'CLAUDE.md'), 'utf8');
    assert.match(p, /## Mail, agenda, Drive/);
    assert.match(p, /`a@example\.com`, `b@ex\.fr`/);
    assert.match(p, /brouillon/);
    const deny: string[] = JSON.parse(fs.readFileSync(path.join(ws.dir, '.claude', 'settings.json'), 'utf8')).permissions.deny;
    for (const t of GOOGLE_DENY) assert.ok(deny.includes(t), t);
    assert.ok(deny.includes('mcp__google-workspace__send_gmail_message'));
    assert.ok('google-workspace' in JSON.parse(fs.readFileSync(ws.mcpConfig, 'utf8')).mcpServers);

    ensureWorkspace(home, fw, path.join(home, 'guard.js'), process.execPath, {});
    assert.ok(!('google-workspace' in JSON.parse(fs.readFileSync(ws.mcpConfig, 'utf8')).mcpServers), 'accounts taken out → server taken out');
    assert.doesNotMatch(fs.readFileSync(path.join(ws.dir, 'CLAUDE.md'), 'utf8'), /## Mail, agenda, Drive/, 'and the persona section goes with it');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
