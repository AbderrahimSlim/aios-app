/* aios-host — the AIOS App's main process, headless, served to browsers (docs/rfcs/cloud-mode.md).

   USAGE  (after `npm run compile`; `npm run host -- <cmd>` compiles first)
     node out/host/main.js                 start the host (default 127.0.0.1:4800)
     node out/host/main.js pair            print a one-time pairing code (10 min) for a new device
     node out/host/main.js devices         list paired devices
     node out/host/main.js revoke <id>     revoke a device (its open connections close within seconds)

   ENV   AIOS_HOST_PORT (4800) · AIOS_HOST_BIND (127.0.0.1) · AIOS_HOST_HOME (~/.aios/host) · AIOS_HOST_DEBUG=1

   Remote access: keep the loopback bind and publish it on your tailnet with TLS, e.g.
     tailscale serve --bg --https=8443 http://127.0.0.1:4800
   A browser only grants the microphone on https or localhost, so TLS is not optional for voice. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { app, electronModule, HOST_HOME } from './electronShim';
import { DeviceStore } from './auth';

const cmd = process.argv[2] || 'start';
const store = new DeviceStore(HOST_HOME);

function lockOrExit(): void {
  fs.mkdirSync(HOST_HOME, { recursive: true });
  const lock = path.join(HOST_HOME, 'host.pid');
  try {
    const pid = Number(fs.readFileSync(lock, 'utf8'));
    if (pid && pid !== process.pid) {
      try { process.kill(pid, 0); console.error(`aios-host already running (pid ${pid}).`); process.exit(1); } catch { /* stale lock */ }
    }
  } catch { /* no lock */ }
  fs.writeFileSync(lock, String(process.pid));
  process.on('exit', () => { try { if (Number(fs.readFileSync(lock, 'utf8')) === process.pid) fs.unlinkSync(lock); } catch { /* gone */ } });
}

async function start(): Promise<void> {
  lockOrExit();
  /* Every `require('electron')` in the main process resolves to the host stand-in. */
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const Module = require('node:module');
  const load = Module._load;
  /* The desktop updater downloads and installs an app bundle: meaningless on a host (updated with git). */
  const { EventEmitter } = require('node:events');
  const updater = Object.assign(new EventEmitter(), {
    autoDownload: false, autoInstallOnAppQuit: false, logger: null,
    checkForUpdates: () => Promise.resolve(null), checkForUpdatesAndNotify: () => Promise.resolve(null),
    downloadUpdate: () => Promise.resolve([]), quitAndInstall: () => undefined, setFeedURL: () => undefined,
  });
  /* Every pty lives in the session supervisor, so a host restart never ends a session.
     AIOS_HOST_NO_SUPERVISOR=1 keeps ptys in this process (they then end with it). */
  const { PtyBridge } = await import('./ptyBridge');
  const bridge = new PtyBridge();
  const useSupervisor = process.env.AIOS_HOST_NO_SUPERVISOR !== '1';
  if (useSupervisor) {
    await bridge.connect();
    if (bridge.orphans.length) console.log(`[host] ${bridge.orphans.length} session(s) survived the restart; reopen them by name to take them back`);
  }
  const ptyModule = bridge.module();
  Module._load = function (request: string, ...rest: unknown[]) {
    if (request === 'electron') return electronModule;
    if (request === 'electron-updater') return { autoUpdater: updater, default: { autoUpdater: updater } };
    if (request === 'node-pty' && useSupervisor) return ptyModule;
    return load.call(this, request, ...rest);
  };

  const port = Number(process.env.AIOS_HOST_PORT || 4800);
  const bind = process.env.AIOS_HOST_BIND || '127.0.0.1';
  const { Gateway } = await import('./gateway');
  /* The voice assistant's name ("name" in jarvis.json; Jarvis by default): shown by the pages, the
     routines and the persona. Read once at start: renaming takes a host restart. */
  const { assistantIdentity } = await import('../jarvis/identity');
  const who = assistantIdentity(HOST_HOME);
  const gw = new Gateway({ port, bind, home: HOST_HOME, platform: process.platform, version: app.getVersion(), assistant: who.name }, bridge);
  await gw.start();

  /* The unmodified main process: registers its ~150 IPC handlers, the command bus, the panel host. */
  require('../main/main');
  /* No page process on a host: nothing would ever send `shell:viewReady`, and the bus would dead-letter
     every spawn, resume and send. The gateway takes them with or without a browser connected. */
  (await import('../main/viewHealth')).viewHealth.markReady();
  setImmediate(() => app.markReady());

  /* Read-only bookkeeping (MyLittleCRM), when jarvis.json names its API: { "mylittlecrm": "http://127.0.0.1:3001/api" }. */
  const mlcServers = () => {
    let url = '';
    try { url = String(JSON.parse(fs.readFileSync(path.join(HOST_HOME, 'jarvis.json'), 'utf8').replace(/^\uFEFF/, '')).mylittlecrm || ''); } catch { url = ''; }
    return url ? { mylittlecrm: { command: process.execPath, args: [path.join(__dirname, '..', 'jarvis', 'mlcMcp.js')], env: { MLC_URL: url } } } : undefined;
  };

  let jarvis: import('../jarvis/host').JarvisApi | undefined;
  /* Jarvis: the voice conductor (AIOS_JARVIS=0 to leave it off). */
  if (process.env.AIOS_JARVIS !== '0') {
    try {
      const { ipcMain, emitAll } = await import('./electronShim');
      const roots = (await ipcMain.handlers.get('fs:roots')?.({ sender: null })) as { framework?: string | null } | undefined;
      if (roots?.framework) {
        const { startJarvis } = await import('../jarvis/host');
        /* Gmail, Drive, agenda: the accounts listed in jarvis.json "google", through the operator's own server. */
        const google = (await import('../jarvis/google')).googleForJarvis(HOST_HOME, roots.framework);
        jarvis = startJarvis({
          hostHome: HOST_HOME, framework: roots.framework, broadcast: emitAll, identity: who, google: google.accounts,
          listNodes: () => gw.nodes.list().map((n) => ({ id: n.id, machine: n.machine, capabilities: n.capabilities.length })),
          mcpServers: {
            'aios-nodes': {
              command: process.execPath,
              args: [path.join(__dirname, '..', 'jarvis', 'nodesMcp.js')],
              env: { AIOS_HOST_PORT: String(port), AIOS_INTERNAL_TOKEN_FILE: path.join(HOST_HOME, 'internal.token'), AIOS_SCREENS_DIR: path.join(roots.framework, 'vault', '02 - assets', 'generated', 'screens') },
            },
            ...mlcServers(),
            ...google.servers,
          },
        });
        const j = jarvis;
        gw.nodes.activeMachine = () => j.activeMachine();
        gw.nodes.onChange = () => j.nodesChanged();
      } else console.warn('[jarvis] not started: no AIOS framework found');
    } catch (e) { console.error('[jarvis] failed to start:', e); }
  }

  /* Agent chat for local apps (MyLittleCRM's "Assistant compta"): read-only, MyLittleCRM's MCP only. */
  if (process.env.AIOS_AGENT_CHAT !== '0') {
    try {
      const { ipcMain } = await import('./electronShim');
      const roots = (await ipcMain.handlers.get('fs:roots')?.({ sender: null })) as { framework?: string | null } | undefined;
      if (roots?.framework) {
        const { AgentChat } = await import('./agentChat');
        gw.agentChat = new AgentChat({
          framework: roots.framework,
          hostHome: HOST_HOME,
          mcpServers: mlcServers() || {},
        });
      }
    } catch (e) { console.error('[agent-chat] failed to start:', e); }
  }

  /* Phase 3: routines from the vault, the governor, and the memory distiller. */
  {
    const { ipcMain } = await import('./electronShim');
    const roots = (await ipcMain.handlers.get('fs:roots')?.({ sender: null })) as { framework?: string | null } | undefined;
    if (roots?.framework) {
      const framework = roots.framework;
      const { Scheduler, activity, INBOX } = await import('./scheduler');
      const { listSessions } = await import('./mobile');
      /* A pty that outlived the previous host is numbered 1_000_000 + sid (gateway FOREIGN_BASE):
         the main process does not know it, so it is killed through the bridge. */
      const closeTerminals = (name: string) => {
        for (const p of gw.ptys().filter((x) => x.name === name)) {
          const orphan = bridge.orphans.find((o) => 1_000_000 + o.rec.sid === p.id);
          if (orphan) orphan.pty.kill(); else ipcMain.emit('pty:kill', { sender: null }, { id: p.id });
        }
      };
      const sched = new Scheduler({ framework, hostHome: HOST_HOME, terminals: () => gw.ptys().map((p) => p.name), sessions: () => listSessions(), closeTerminals, assistantName: who.name, askJarvis: jarvis ? (t) => jarvis!.ask(t) : undefined });
      if (process.env.AIOS_SCHEDULER !== '0') sched.start();
      /* aios-brain: the vault as a remote MCP connector (own loopback port, published alone by Funnel). */
      if (process.env.AIOS_BRAIN !== '0') {
        const { Brain } = await import('./brain');
        const brain = new Brain(HOST_HOME, framework, () => gw.ptys().map((p) => p.name).filter((n) => n && n !== 'terminal'));
        brain.start();
        gw.brain = brain;
      }
      const readJson = (f: string) => { try { return JSON.parse(fs.readFileSync(path.join(HOST_HOME, f), 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; } };
      const mem = readJson('memory.json');
      if (process.env.AIOS_MEMORY !== '0' && mem.enabled !== false) {
        const { Distiller } = await import('./distiller');
        new Distiller({ framework, hostHome: HOST_HOME, idleMinutes: Number(mem.idleMinutes) || 15, maxPerHour: Number(mem.maxPerHour) || 6, maxFiveHourPct: Number(mem.maxFiveHourPct) || 70 }).start();
      }
      /* Optional: keep a session named "<assistant>-mobile" (jarvis-mobile by default) alive, to pick up from
         the Claude app (Remote Control). After a rename, the old "jarvis-mobile" is no longer kept: it ends
         on its own or is closed from the Sessions tab. */
      if (readJson('jarvis.json').mobileSession === true) {
        const mobile = who.mobileSession;
        /* Optional `"mobileProfile": "mobile-min"` in jarvis.json: the relaunched session loads only the MCP servers of
           ~/.aios/mcp-profiles/<name>.json (the bus honours the request's `mcpProfile`, see main/mcpProfile). Read at
           each relaunch, so a change needs no host restart. */
        const mobileProfile = () => { const p = readJson('jarvis.json').mobileProfile; return typeof p === 'string' && p ? p : undefined; };
        let lastRequest = 0;
        const keep = (retry = true) => {
          const state = sched.revive(mobile);
          if (state === 'keep') lastRequest = 0;
          if (state === 'start' && lastRequest) {
            /* A request written earlier and still no session: the bus took it without effect (a connected page
               asleep, a launch that failed). Say so, instead of staying silent. */
            activity(HOST_HOME, 'bus', `relance de « ${mobile} » sans effet : demandée il y a ${Math.round((Date.now() - lastRequest) / 60_000)} min, aucune session`);
            lastRequest = 0;
          }
          if (state === 'closed' && retry) setTimeout(() => keep(false), 15_000);   // once the dead terminal has exited
          if (state !== 'start' || sched.blocked()) return;
          try {
            fs.mkdirSync(INBOX, { recursive: true });
            const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
            fs.writeFileSync(path.join(INBOX, `${stamp}-${mobile}.json`), JSON.stringify({ name: mobile, task: `Tu es la session mobile de ${who.name} : l'opérateur te rejoint depuis l'app Claude (Remote Control). Lis USER.md, puis attends ses messages.`, tier: 'scale', effort: 'medium', ...(mobileProfile() ? { mcpProfile: mobileProfile() } : {}) }));
            sched.track(mobile);
            lastRequest = Date.now();
            activity(HOST_HOME, 'bus', `session « ${mobile} » relancée pour l’app Claude`);
          } catch (e) { console.error(`[host] ${mobile} keep-alive:`, e); }   // a timer must never crash the host
        };
        setTimeout(keep, 60_000);
        setInterval(keep, 5 * 60_000).unref();
      }
    }
  }

  const loop = bind === '127.0.0.1' || bind === 'localhost' || bind === '::1';
  console.log(`aios-host ${app.getVersion()} — http://${loop ? '127.0.0.1' : bind}:${port}/`);
  if (!loop) console.warn('WARNING: listening beyond loopback without TLS. Prefer the loopback bind behind `tailscale serve`.');
  if (store.list().length === 0) console.log(`No device paired yet. Pairing code (10 min): ${store.newCode()}`);

  const stop = () => app.quit();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

switch (cmd) {
  case 'start':
    start().catch((e) => { console.error('aios-host failed to start:', e); process.exit(1); });
    break;
  case 'pair':
    console.log(`Pairing code (10 min, single use): ${store.newCode()}`);
    break;
  case 'devices':
    for (const d of store.list()) console.log(`${d.id}  ${new Date(d.lastSeen).toISOString()}  ${d.name}`);
    break;
  case 'revoke':
    console.log(store.revoke(process.argv[3] || '') ? 'revoked' : 'no such device');
    break;
  default:
    console.error(`unknown command: ${cmd}`);
    process.exit(2);
}
