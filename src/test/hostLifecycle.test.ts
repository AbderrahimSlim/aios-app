/** Host mode: finished routine terminals, the distiller's checkpoint, a lost session supervisor.
    Run through `npm test` (isolated home): the scheduler writes under ~/.aios. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { Distiller } from '../host/distiller';
import type { SessionRow } from '../host/mobile';
import { PtyBridge } from '../host/ptyBridge';
import { INBOX, Scheduler } from '../host/scheduler';

const isolated = !!process.env.AIOS_TEST_HOME;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'aios-life-'));
const row = (name: string, status: SessionRow['status'], updatedAt: number): SessionRow =>
  ({ name, aliases: [], status, folder: '', updatedAt, kind: '', entrypoint: '', sessionId: '' });

test('a finished routine terminal is closed, then the next run starts', { skip: !isolated }, () => {
  const root = tmp();
  const dir = path.join(root, 'vault', '00 - notes', 'routines');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'relance.md'), '---\nschedule: "0 18 * * *"\n---\nFais le travail.\n');
  const name = 'routine-relance';
  const at = (min: number) => new Date(2026, 11, 6, 18, min);
  let terminals = [name];
  let rows = [row(name, 'busy', 0)];
  const s = new Scheduler({ framework: root, hostHome: root, terminals: () => terminals, sessions: () => rows, closeTerminals: (n) => { terminals = terminals.filter((t) => t !== n); rows = []; } });
  const requests = () => (fs.existsSync(INBOX) ? fs.readdirSync(INBOX).filter((f) => f.endsWith(`-${name}.json`)) : []);
  const before = requests().length;
  s.tick(at(0));
  assert.deepEqual(terminals, [name], 'a working session is never closed');
  rows = [row(name, 'other', 0)];
  s.tick(at(1));
  assert.deepEqual(terminals, [name], 'nor one waiting on a question');
  rows = [row(name, 'idle', at(0).getTime())];
  s.tick(at(2));
  assert.deepEqual(terminals, [name], 'nor one only just idle');
  s.tick(at(10));
  assert.deepEqual(terminals, []);
  assert.equal(requests().length, before, 'not launched while the old terminal closes');
  s.tick(at(11));
  assert.equal(requests().length, before + 1);
  fs.rmSync(root, { recursive: true, force: true });
});

test('keep-alive: a first question is left alone, a dead Claude is replaced, across restarts', () => {
  const root = tmp();
  let terminals: string[] = [];
  let rows: SessionRow[] = [];
  const make = () => new Scheduler({ framework: root, hostHome: root, terminals: () => terminals, sessions: () => rows, closeTerminals: () => { terminals = []; } });
  let s = make();
  assert.equal(s.revive('x-mobile'), 'start');
  s.track('x-mobile');
  terminals = ['x-mobile'];
  s = make();
  assert.equal(s.revive('x-mobile'), 'keep', 'never seen yet: it may be asking something');
  rows = [row('x-mobile', 'idle', 0)];
  assert.equal(s.revive('x-mobile'), 'keep');
  rows = [];
  assert.equal(make().revive('x-mobile'), 'closed');
  assert.equal(s.revive('x-mobile'), 'start');
  fs.rmSync(root, { recursive: true, force: true });
});

test('keep-alive: a launch never seen is given up on after 15 min, and a dateless flag starts counting', () => {
  const root = tmp();
  let terminals: string[] = ['x-mobile'];
  const rows: SessionRow[] = [];
  const make = () => new Scheduler({ framework: root, hostHome: root, terminals: () => terminals, sessions: () => rows, closeTerminals: () => { terminals = []; } });
  const t0 = Date.UTC(2026, 11, 15, 10, 0);
  const min = (n: number) => t0 + n * 60_000;
  let s = make();
  s.track('x-mobile', t0);
  assert.equal(s.revive('x-mobile', min(14)), 'keep', 'inside the limit: it may be on a first question');
  s = make();                                                // the date survives a restart
  assert.equal(s.revive('x-mobile', min(16)), 'closed', 'past the limit: terminal closed');
  assert.equal(s.revive('x-mobile', min(17)), 'start');
  assert.match(fs.readFileSync(path.join(root, 'activity.jsonl'), 'utf8'), /jamais vue après 16 min/);
  fs.writeFileSync(path.join(root, 'launched-sessions.json'), JSON.stringify({ 'x-mobile': false }));
  fs.rmSync(path.join(root, 'launched-at.json'));
  terminals = ['x-mobile'];
  s = make();
  assert.equal(s.revive('x-mobile', min(100)), 'keep', 'a flag with no date starts counting now');
  assert.equal(s.revive('x-mobile', min(116)), 'closed');
  fs.rmSync(root, { recursive: true, force: true });
});

test('distiller: the first line after a checkpoint is kept', async () => {
  const root = tmp();
  const file = path.join(root, 's.jsonl');
  const first = '{"type":"user","message":{"content":"déjà lu"}}\n';
  fs.writeFileSync(file, first + '{"customTitle":"today"}\n');
  const d = new Distiller({ framework: root, hostHome: root, idleMinutes: 1, maxPerHour: 1, maxFiveHourPct: 100 });
  const inner = d as unknown as { cp: Record<string, number>; save: () => void; sessionName: (raw: string) => string | null };
  inner.save = () => undefined;
  const seen: string[] = [];
  inner.sessionName = (raw) => { seen.push(raw); return null; };
  inner.cp[file] = Buffer.byteLength(first);
  await d.distill(file, fs.statSync(file).size);
  assert.equal(seen[0], '{"customTitle":"today"}\n');
  inner.cp[file] = 3;   // mid-line: the partial line is dropped
  seen.length = 0;
  await d.distill(file, fs.statSync(file).size);
  assert.equal(seen[0], '{"customTitle":"today"}\n');
  fs.rmSync(root, { recursive: true, force: true });
});

test('a lost supervisor fails pending spawns and is reconnected', async () => {
  const root = tmp();
  const address = process.platform === 'win32' ? `\\\\.\\pipe\\aios-test-${process.pid}-${Date.now()}` : path.join(root, 's.sock');
  let server!: net.Server;
  let sock!: net.Socket;
  let generation = 0;
  const spawns: unknown[] = [];
  const start = () => {
    const pid = ++generation;
    server = net.createServer((c) => {
      sock = c;
      c.setEncoding('utf8');
      c.on('data', (d: string) => {
        for (const m of d.split('\n').filter(Boolean).map((l) => JSON.parse(l))) {
          if (m.op === 'hello') c.write(JSON.stringify({ op: 'welcome', pid, ptys: [] }) + '\n');
          if (m.op === 'spawn') spawns.push(m);
        }
      });
    });
    server.listen(address);
  };
  const bridge = new PtyBridge({ address, token: () => 't', startSupervisor: start, retryDelayMs: 10 });
  const until = async (ok: () => boolean) => { for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(ok()); };
  await bridge.connect();
  const pty = bridge.module();
  let exit = 0;
  pty.spawn('sh', [], {}).onExit((e) => { exit = e.exitCode; });
  await until(() => spawns.length === 1);
  server.close(); sock.destroy();
  await until(() => exit === 1);
  await until(() => generation === 2);
  await new Promise((r) => setTimeout(r, 100));
  pty.spawn('sh', [], {});
  await until(() => spawns.length === 2);
  /* Stop for good: no further restart. */
  (bridge as unknown as { reconnecting: boolean }).reconnecting = true;
  server.close(); sock.destroy();
  fs.rmSync(root, { recursive: true, force: true });
});
