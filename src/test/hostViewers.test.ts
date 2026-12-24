/** Host mode: several screens on one terminal, one writer (host:watch / host:take / host:release). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { WebSocket } from 'ws';
import { ipcMain } from '../host/electronShim';
import { Gateway } from '../host/gateway';
import type { PtyBridge } from '../host/ptyBridge';

test('a watcher reads and cannot write; control moves, and comes back when the taker goes', async () => {
  const writes: string[] = [];
  const sizes: string[] = [];
  ipcMain.removeHandler('host:sessions'); ipcMain.removeHandler('host:ptys'); ipcMain.removeHandler('pty:spawn');
  ipcMain.handle('pty:spawn', () => 1);
  ipcMain.on('pty:write', (_e: unknown, m: any) => writes.push(m.data));
  ipcMain.on('pty:resize', (_e: unknown, m: any) => sizes.push(`${m.cols}x${m.rows}`));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-host-'));
  const gw = new Gateway({ port: 0, bind: '127.0.0.1', home, platform: process.platform, version: '0' }, { orphans: [] } as unknown as PtyBridge) as any;
  await gw.start();
  const port = gw.server.address().port as number;
  const cookie = `aios_host=${gw.store.pair(gw.store.newCode(), 'test')}`;

  async function page() {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { cookie, origin: `http://127.0.0.1:${port}` } });
    const events: Array<[string, any]> = [];
    const replies = new Map<number, (m: any) => void>();
    let n = 0, welcome: () => void = () => {};
    ws.on('message', (d) => {
      const m = JSON.parse(String(d));
      if (m.t === 'ev') events.push([m.ch, m.a[0]]);
      else if (m.t === 'res') replies.get(m.id)?.(m);
      else welcome();
    });
    await new Promise((done, fail) => { ws.once('open', done); ws.once('error', fail); });
    const welcomed = new Promise<void>((done) => { welcome = done; });
    ws.send(JSON.stringify({ t: 'hello', v: 1 }));
    await welcomed;
    const invoke = (ch: string, ...a: unknown[]) => new Promise<any>((done) => { replies.set(++n, done); ws.send(JSON.stringify({ t: 'invoke', id: n, ch, a })); });
    const send = (ch: string, ...a: unknown[]) => ws.send(JSON.stringify({ t: 'send', ch, a }));
    /** A round trip: what this page sent before has been handled, and what the host sent before has arrived. */
    const sync = () => invoke('no:such');
    const data = () => events.filter(([ch]) => ch === 'pty:data').map(([, m]) => m.data).join('');
    const control = () => events.filter(([ch]) => ch === 'host:control').map(([, m]) => m.control);
    return { ws, invoke, send, sync, data, control };
  }
  const out = (data: string) => gw.router.wc.send('pty:data', { id: 1, data });

  try {
    const a = await page(), b = await page();
    assert.equal((await a.invoke('pty:spawn', { cols: 120, rows: 30, name: 'x' })).v, 1);
    out('before ');
    const w = (await b.invoke('host:watch', 1)).v;
    assert.deepEqual([w.tail, w.control, w.cols, w.rows], ['before ', false, 120, 30]);
    assert.equal((await b.invoke('host:watch', 99)).ok, false);

    out('live');
    b.send('pty:write', { id: 1, data: 'refused' });
    b.send('pty:resize', { id: 1, cols: 40, rows: 20 });
    b.send('pty:kill', 1);
    await b.sync(); await a.sync();
    assert.deepEqual([a.data(), b.data(), writes, sizes], ['before live', 'live', [], []]);

    await b.invoke('host:watch', 1);                       // the kill above only ended its watch
    await b.invoke('host:take', 1, { cols: 40, rows: 20 });
    a.send('pty:write', { id: 1, data: 'refused' });
    b.send('pty:write', { id: 1, data: 'from-b' });
    await a.sync(); await b.sync();
    assert.deepEqual([writes, sizes, a.control(), b.control()], [['from-b'], ['40x20'], [false], [true]]);

    /* A number that is not a pane id (a zoom factor) is not taken for one. */
    assert.notEqual((await a.invoke('shell:zoom', 1)).e, 'pty owned by another client');
    assert.equal((await a.invoke('chatSkin:unwatch', 1)).e, 'pty owned by another client');

    await b.invoke('host:release', 1);                     // back to who had it, at its size
    await a.sync();
    assert.deepEqual([sizes.at(-1), a.control()], ['120x30', [false, true]]);

    await b.invoke('host:take', 1, { cols: 40, rows: 20 });
    b.ws.close();
    while (gw.clients.size !== 1) await new Promise((r) => setTimeout(r, 10));
    await a.sync();
    assert.deepEqual([sizes.at(-1), a.control().at(-1)], ['120x30', true]);
    a.send('pty:write', { id: 1, data: 'from-a' });
    await a.sync();
    assert.equal(writes.at(-1), 'from-a');
    a.ws.close();
  } finally {
    gw.server.closeAllConnections(); gw.server.close();
    ipcMain.removeHandler('pty:spawn');
  }
});
