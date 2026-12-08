/**
 * Host mode: after the socket comes back, the browser cockpit takes its terminals back (renderer/web/after-app.js).
 * The script is plain browser code, so it runs here against a toy gateway that adopts by name like the real one.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as vm from 'node:vm';

const src = fs.readFileSync('renderer/web/after-app.js', 'utf8');

interface Pty { id: number; name: string; attached: boolean; mine: boolean }

async function reconnect(ptys: Pty[], open: number[]) {
  const calls: string[] = [];
  let reconnected = (): void => {};
  let fresh = 100;
  const panes = new Map(open.map((id) => [id, {
    kind: 'term', exited: false, term: { cols: 80, rows: 24, write: () => {} },
    chatSkin: { watched: 'sid' as string | null },
  }]));
  const ipc = {
    on: (_ch: string, fn: () => void) => { reconnected = fn; },
    invoke: async (ch: string, o?: { name: string }) => {
      if (ch === 'host:ptys') return ptys.map((p) => ({ ...p }));
      const back = ptys.find((p) => !p.attached && p.name === o!.name);
      if (back) { back.attached = back.mine = true; calls.push(`adopt ${back.id}`); return back.id; }
      calls.push('spawn'); return fresh++;
    },
  };
  const glassShell = {
    hostMode: true, busComposing: () => {}, ptyResize: () => {},
    ptyRun: async (id: number, cmd: string) => { calls.push(`run ${id} "${cmd}"`); return true; },
    ptyKill: (id: number) => calls.push(`kill ${id}`),
  };
  vm.runInNewContext(src, {
    window: { glassShell, __aiosIpc: ipc }, panes, setTimeout: () => 0, clearTimeout: () => {},
    chatSkinSync: (id: number) => calls.push(`watch ${id}`),
    chatSkinOnExit: () => {}, paintRunning: () => {}, paintZoneView: () => {},
  });
  reconnected();
  await new Promise((r) => setImmediate(r));
  return { calls, panes };
}

const free = (id: number, name: string): Pty => ({ id, name, attached: false, mine: false });

test('each pane gets its own pty back, same names included, and is watched again', async () => {
  const { calls } = await reconnect([free(1, 'terminal'), free(2, 'terminal')], [2, 1]);
  assert.deepEqual(calls, ['adopt 1', 'run 1 ""', 'watch 1', 'adopt 2', 'run 2 ""', 'watch 2']);
});

test('a pty that is gone ends its pane and never starts a new shell', async () => {
  const { calls, panes } = await reconnect([], [1]);
  assert.equal(panes.get(1)!.exited, true);
  assert.deepEqual(calls, []);
});

test('a pty held elsewhere, or hidden behind a stranger of the same name, is left alone', async () => {
  const { calls } = await reconnect([{ id: 1, name: 'a', attached: true, mine: false }, free(7, 'b'), free(2, 'b')], [1, 2]);
  assert.deepEqual(calls, []);
});
