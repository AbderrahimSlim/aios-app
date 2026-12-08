/** aios-brain: the parts that decide who and what gets in. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { Brain, pkceOk, redirectAllowed, vaultPath } from '../host/brain';

test('only Claude callbacks and loopback apps may register', () => {
  assert.equal(redirectAllowed('https://claude.ai/api/mcp/auth_callback'), true);
  assert.equal(redirectAllowed('https://claude.com/api/mcp/auth_callback'), true);
  assert.equal(redirectAllowed('http://localhost:33418/callback'), true);
  assert.equal(redirectAllowed('http://127.0.0.1:5555/cb'), true);
  assert.equal(redirectAllowed('https://evil.example/callback'), false);
  assert.equal(redirectAllowed('https://claude.ai.evil.example/api/mcp/auth_callback'), false);
  assert.equal(redirectAllowed('http://localhost.evil.example/cb'), false);
});

test('PKCE S256 is checked exactly', () => {
  const v = crypto.randomBytes(40).toString('base64url');
  const c = crypto.createHash('sha256').update(v).digest('base64url');
  assert.equal(pkceOk(v, c), true);
  assert.equal(pkceOk(v + 'x', c), false);
  assert.equal(pkceOk('short', crypto.createHash('sha256').update('short').digest('base64url')), false, 'verifier too short');
});

test('vault paths stay in the vault and avoid hidden and secret files', () => {
  const vault = path.resolve('/tmp/vault');
  assert.equal(vaultPath(vault, '00 - notes/projects/a.md'), path.join(vault, '00 - notes', 'projects', 'a.md'));
  assert.equal(vaultPath(vault, '../USER.md'), null);
  assert.equal(vaultPath(vault, '00 - notes/../../x.md'), null);
  assert.equal(vaultPath(vault, '.obsidian/workspace.json'), null);
  assert.equal(vaultPath(vault, 'notes/.env'), null);
  assert.equal(vaultPath(vault, ''), null);
});

/** A configured Brain behind a throwaway server, with one client holding a live refresh token. */
async function served() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-brain-'));
  const redirect = 'https://claude.ai/api/mcp/auth_callback';
  fs.writeFileSync(path.join(home, 'brain.json'), JSON.stringify({ githubClientId: 'i', githubClientSecret: 's', publicBaseUrl: 'https://brain.example' }));
  fs.writeFileSync(path.join(home, 'brain-state.json'), JSON.stringify({
    clients: [{ id: 'c_live', name: 'live', redirectUris: [redirect], createdAt: 1 }],
    tokens: [{ hash: crypto.createHash('sha256').update('good').digest('hex'), kind: 'refresh', clientId: 'c_live', login: 'me', exp: Date.now() + 60_000 }],
  }));
  const brain = new Brain(home, home, () => []) as any;
  const server = http.createServer((req, res) => { void brain.handle(req, res); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const token = (f: Record<string, string>) => fetch(`${base}/token`, { method: 'POST', body: new URLSearchParams(f) });
  const register = () => fetch(`${base}/register`, { method: 'POST', body: JSON.stringify({ redirect_uris: [redirect] }) });
  return { brain, base, redirect, token, register, close: () => { server.closeAllConnections(); server.close(); } };
}

test("others' failures never block a valid refresh token or grant", async () => {
  const s = await served();
  try {
    for (let i = 0; i < 40; i++) assert.equal((await s.token({ grant_type: 'refresh_token', refresh_token: 'bad', client_id: 'c_live' })).status, 400);
    assert.equal((await s.token({ grant_type: 'refresh_token', refresh_token: 'good', client_id: 'c_live' })).status, 200);
    const verifier = crypto.randomBytes(40).toString('base64url');
    s.brain.grants.set(crypto.createHash('sha256').update('code').digest('hex'), { clientId: 'c_live', redirectUri: s.redirect, challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), login: 'me', at: Date.now() });
    assert.equal((await s.token({ grant_type: 'authorization_code', code: 'code', client_id: 'c_live', redirect_uri: s.redirect, code_verifier: verifier })).status, 200);
  } finally { s.close(); }
});

test('registrations never evict a client with live tokens; pending and grants expire and are capped', async () => {
  const s = await served();
  try {
    for (let i = 0; i < 60; i++) assert.equal((await s.register()).status, 201);
    assert.ok(s.brain.clients.length <= 50);
    assert.ok(s.brain.clients.some((c: { id: string }) => c.id === 'c_live'));

    const authorize = () => fetch(`${s.base}/authorize?${new URLSearchParams({ client_id: 'c_live', redirect_uri: s.redirect, response_type: 'code', code_challenge_method: 'S256', code_challenge: 'x' })}`);
    for (let i = 0; i < 110; i++) await (await authorize()).text();
    assert.equal(s.brain.pending.size, 100);

    for (const p of s.brain.pending.values()) p.at -= 11 * 60_000;
    s.brain.grants.set('old', { clientId: 'c_live', at: Date.now() - 6 * 60_000 });
    await (await fetch(`${s.base}/`)).text();
    assert.equal(s.brain.pending.size, 0);
    assert.equal(s.brain.grants.size, 0);
  } finally { s.close(); }
});
