/** Host mode: bus requests only reach pages that handle them, and no request can take the host down. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vm from 'node:vm';
import { WebSocket } from 'ws';
import { parseCookies } from '../host/auth';
import { emitAll, ipcMain } from '../host/electronShim';
import { Gateway } from '../host/gateway';
import { asClientMsg } from '../host/protocol';
import type { PtyBridge } from '../host/ptyBridge';

async function host() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-host-'));
  ipcMain.removeHandler('host:sessions'); ipcMain.removeHandler('host:ptys');
  const gw = new Gateway({ port: 0, bind: '127.0.0.1', home, platform: process.platform, version: '0' }, { orphans: [] } as unknown as PtyBridge) as any;
  await gw.start();
  const port = gw.server.address().port as number;
  const cookie = `aios_host=${gw.store.pair(gw.store.newCode(), 'test')}`;
  const close = () => { gw.server.closeAllConnections(); gw.server.close(); };
  return { gw, port, cookie, close };
}

/** A connected page that has been welcomed; `got` collects the bus intents it receives. */
async function page(port: number, cookie: string, hello: object) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { cookie, origin: `http://127.0.0.1:${port}` } });
  const got: string[] = [];
  const waiting: Array<() => void> = [];
  ws.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.t === 'ev' && m.ch === 'shell:intent') got.push(m.a[0].ask);
    else waiting.shift()?.();
  });
  const reply = () => new Promise<void>((done) => waiting.push(done));
  await new Promise((done, fail) => { ws.once('open', done); ws.once('error', fail); });
  const welcomed = reply();
  ws.send(JSON.stringify({ t: 'hello', v: 1, ...hello }));
  await welcomed;
  /** One round trip: the host has seen this page act, and whatever it sent before has arrived. */
  const act = () => { const r = reply(); ws.send(JSON.stringify({ t: 'invoke', id: 1, ch: 'no:such', a: [] })); return r; };
  return { ws, got, act };
}

const until = async (ok: () => boolean) => { while (!ok()) await new Promise((r) => setTimeout(r, 10)); };
const intent = (ask: string) => emitAll('shell:intent', [{ kind: 'closeByName', name: 'nobody', ask }]);

test('hello keeps the bus declaration', () => {
  assert.deepEqual(asClientMsg({ t: 'hello', v: 1, bus: false }), { t: 'hello', v: 1, bus: false });
  assert.deepEqual(asClientMsg({ t: 'hello', v: 1, bus: 'no' }), { t: 'hello', v: 1 });
});

test('bus requests skip the phone app, and are fulfilled headless when it is the only page', async () => {
  const h = await host();
  const headless: string[] = [];
  ipcMain.on('bus:closeResult', (_e: unknown, v: any) => headless.push(v.ask));
  try {
    const cockpit = await page(h.port, h.cookie, {});            // says nothing: a cockpit
    const phone = await page(h.port, h.cookie, { bus: false });  // connected last and active last
    await phone.act();
    intent('a1');
    await cockpit.act(); await phone.act();
    assert.deepEqual([cockpit.got, phone.got, headless], [['a1'], [], []]);

    cockpit.ws.close();
    await until(() => h.gw.clients.size === 1);
    intent('a2');
    await phone.act();
    assert.deepEqual([phone.got, headless], [[], ['a2']]);
    phone.ws.close();
  } finally { h.close(); }
});

test('web-shell: the cockpit declares it handles bus intents, the phone page does not', () => {
  const hello = (pathname: string) => {
    let sent = '';
    let sock: any;
    class FakeWS { constructor() { sock = this; } send(m: string) { sent = m; } }
    const window = { __AIOS_HOST__: { protocol: 1 }, __AIOS_PRELOAD__: () => undefined };
    const ctx = vm.createContext({ window, document: { addEventListener: () => undefined }, location: { protocol: 'https:', host: 'x', pathname }, WebSocket: FakeWS });
    vm.runInContext(fs.readFileSync('renderer/web/web-shell.js', 'utf8'), ctx);
    sock.onopen();
    return JSON.parse(sent).bus;
  };
  assert.equal(hello('/renderer/index.html'), true);
  assert.equal(hello('/m'), false);
});

test('a malformed cookie is skipped', () => {
  assert.deepEqual(parseCookies('x=%; a=1'), { a: '1' });
});

test('bad requests are answered with an error and the host keeps serving', async () => {
  const h = await host();
  const status = (p: string, headers: Record<string, string>) => new Promise<number>((done, fail) => {
    const req = http.request({ host: '127.0.0.1', port: h.port, path: p, headers }, (res) => { res.resume(); done(res.statusCode || 0); });
    req.on('upgrade', (res, socket) => { socket.destroy(); done(res.statusCode || 0); });
    req.on('error', fail);
    req.end();
  });
  try {
    assert.equal(await status('/', { cookie: 'x=%' }), 302);
    assert.equal(await status('/ws', { cookie: 'x=%', connection: 'Upgrade', upgrade: 'websocket' }), 403);
    assert.equal(await status('//', {}), 400);
    h.gw.bootScript = () => { throw new Error('boom'); };
    assert.equal(await status('/web/boot.js', { cookie: h.cookie }), 500);
    h.gw.devices.verify = () => { throw new Error('boom'); };
    assert.equal(await status('/ws', { connection: 'Upgrade', upgrade: 'websocket' }), 400);
    delete h.gw.devices.verify;
    assert.equal(await status('/pair', {}), 200);
  } finally { h.close(); }
});
