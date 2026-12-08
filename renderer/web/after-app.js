/* HOST MODE (browser) — adjustments that must run after app.js has defined its globals.

   app.js builds file:// URLs for its viewers (images, PDFs, HTML exports). A page served over
   http(s) may not load file://, and the file lives on the host anyway, so the same path is asked of
   the host's /hostfile route instead (which only serves inside the allowed roots). `fileUrl` is a
   top-level function declaration in a classic script, hence a writable global. */
(function () {
  'use strict';
  if (!window.glassShell || !window.glassShell.hostMode) return;
  if (typeof window.fileUrl === 'function') {
    window.fileUrl = function (p) { return '/hostfile?p=' + encodeURIComponent(String(p)); };
  }

  /* The socket came back to the SAME host: it let go of this page's terminals and chat watches when the old
     socket closed, so keystrokes are refused in silence and the terminals stay frozen. Take each one back and
     watch again. A pane's id is wired into app.js's handlers and can never be remapped, and the gateway adopts
     BY NAME (the first detached pty of that name), so the host's list is walked in its own order. */
  const ipc = window.__aiosIpc;
  if (!ipc) return;
  const RETRY_MS = [2000, 5000, 15000, 30000];   // the host may not have seen the old socket die yet
  let run = 0, timer = 0;
  const notice = (p, text) => p.term.write('\r\n\x1b[33m[' + text + ']\x1b[0m\r\n');

  function ended(id, p) {   // it exited while we were away: what app.js's onPtyExit would have done
    p.exited = true;
    if (p.composing && p.name) { p.composing = false; window.glassShell.busComposing(p.name, false); }
    p.term.write('\r\n\x1b[2m[session ended]\x1b[0m\r\n');
    chatSkinOnExit(id, p); paintRunning(); paintZoneView();
  }

  async function retake(attempt) {
    const mine = ++run;
    /* Read before asking: a terminal opened while the question is in flight must not read as ended. */
    const open = new Map([...panes].filter(([, p]) => p.kind === 'term' && !p.exited));
    let ptys;
    try { ptys = await ipc.invoke('host:ptys'); } catch { return; }   // lost again: the next reconnect retries
    if (mine !== run) return;
    for (const [id, p] of open) if (panes.get(id) === p && !p.exited && !ptys.some((x) => x.id === id)) ended(id, p);
    const strangers = new Set();   // names with a detached pty that is not ours ahead of ours
    const held = [];
    for (const live of ptys) {
      const p = open.get(live.id);
      if (!p) { if (!live.attached) strangers.add(live.name); continue; }
      if (panes.get(live.id) !== p || p.exited || live.mine) continue;
      if (live.attached) { held.push(p); continue; }
      if (strangers.has(live.name)) { notice(p, 'terminal non repris : un autre terminal détaché porte le même nom'); continue; }
      let id;
      try { id = await ipc.invoke('pty:spawn', { cols: p.term.cols, rows: p.term.rows, name: live.name }); } catch { continue; }
      if (mine !== run) return;
      if (id !== live.id) {   // it vanished in between and the host started a new shell: not wanted
        if (!ptys.some((x) => x.id === id)) window.glassShell.ptyKill(id);
        continue;
      }
      /* A pty taken back swallows the next pty:run (the opening command): spend it on nothing now. */
      void window.glassShell.ptyRun(id, '').catch(() => {});
      window.glassShell.ptyResize(id, p.term.cols, p.term.rows);
      const cs = p.chatSkin;
      if (cs && cs.watched !== null) { cs.watched = null; chatSkinSync(id, p); }
    }
    if (!held.length) return;
    if (attempt < RETRY_MS.length) timer = setTimeout(() => { void retake(attempt + 1); }, RETRY_MS[attempt]);
    else for (const p of held) notice(p, 'terminal ouvert sur un autre appareil : ferme-le là-bas puis recharge cette page');
  }
  ipc.on('host:reconnected', () => { clearTimeout(timer); void retake(0); });
})();
