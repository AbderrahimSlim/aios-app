/** Host mode: what the gateway answers for the main process when the renderer cannot. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { emitAll, ipcMain } from '../host/electronShim';
import { Gateway } from '../host/gateway';
import type { PtyBridge } from '../host/ptyBridge';

test('a bus kill with no page open is answered at once, with what was closed', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-host-'));
  let killed = 0;
  const pty = { pid: 4242, onData: () => undefined, onExit: () => undefined, kill: () => { killed++; } };
  const bridge = { orphans: [{ pty, rec: { sid: 1, meta: { name: 'worker' }, tail: '' } }] } as unknown as PtyBridge;
  new Gateway({ port: 0, bind: '127.0.0.1', home, platform: process.platform, version: '0' }, bridge);
  const answers: unknown[] = [];
  ipcMain.on('bus:closeResult', (_e: unknown, v: unknown) => answers.push(v));
  emitAll('shell:intent', [{ kind: 'closeByName', name: 'worker', ask: 'a1' }]);
  emitAll('shell:intent', [{ kind: 'closeByName', name: 'nobody', ask: 'a2' }]);
  assert.equal(killed, 1);
  assert.deepEqual(answers, [{ ask: 'a1', closed: 1, busy: [], refused: false }, { ask: 'a2', closed: 0, busy: [], refused: false }]);
});

test('pty:busy reads a pty left by a previous host instead of answering "cannot tell"', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-host-'));
  const pty = { pid: process.pid, onData: () => undefined, onExit: () => undefined };
  const bridge = { orphans: [{ pty, rec: { sid: 2, meta: { name: 'old' }, tail: '' } }] } as unknown as PtyBridge;
  ipcMain.removeHandler('host:sessions'); ipcMain.removeHandler('host:ptys');
  const gw = new Gateway({ port: 0, bind: '127.0.0.1', home, platform: process.platform, version: '0' }, bridge) as any;
  const id = 1_000_002;
  const res = await new Promise<any>((done) => { gw.out = (_c: unknown, m: unknown) => done(m); assert.equal(gw.ptyOp({ wc: null }, { t: 'invoke', ch: 'pty:busy', a: [[id]], id: 7 }), true); });
  assert.equal(res.ok, true);
  assert.equal(res.v[id].shell, process.pid);
});
