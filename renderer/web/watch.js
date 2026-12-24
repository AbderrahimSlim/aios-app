/* HOST MODE (browser) — several screens, one writer (src/host/gateway.ts).

   A terminal held by another page is shown here live, read only, at its writer's size; "Prendre la main"
   makes this screen the writer, "Rendre" or closing gives it back. A page that loses control of one of its
   own terminals is told, and can take it back. Used by the cockpit (a floating button) and by the phone app
   (its Sessions rows call window.aiosWatch.open). app.js is not modified. */
(function () {
  'use strict';
  const ipc = window.__aiosIpc;
  if (!ipc || typeof window.Terminal !== 'function') return;
  const PHONE = document.body.classList.contains('aios-mobile');
  const FONT = 13, MIN_FONT = 9;   // below MIN_FONT the view scrolls sideways instead
  const CELL = 0.6, LINE = 1.2;   // a monospace cell, in font sizes
  let view = null;                           // { id, name, term, box, host, state, button, control, ready, size }
  const banners = new Map();                 // pty id → banner

  function el(tag, style, text) {
    const n = document.createElement(tag);
    if (style) n.style.cssText = style;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  const BUTTON = 'font:13px system-ui,sans-serif;padding:8px 14px;border-radius:8px;border:1px solid #3d444d;background:#21262d;color:#e6edf3;cursor:pointer;white-space:nowrap';
  const button = (text, id, onClick) => {
    const b = el('button', BUTTON, text);
    b.type = 'button';
    b.id = id;
    b.addEventListener('click', onClick);
    return b;
  };
  /** app.js's own panes (cockpit only): a terminal this page shows must keep receiving after the view closes. */
  const ownPane = (id) => typeof panes !== 'undefined' && panes.has(id);   // eslint-disable-line no-undef

  /** The font at which the writer's columns fit this screen. */
  function fitFont(v) {
    const width = v.host.clientWidth - 16;
    v.term.options.fontSize = Math.max(MIN_FONT, Math.min(FONT, Math.floor(width / (v.size.cols * CELL))));
  }
  /** The size this screen offers when it writes. */
  const ownSize = (v) => ({
    cols: Math.max(20, Math.floor((v.host.clientWidth - 16) / (FONT * CELL))),
    rows: Math.max(5, Math.floor((v.host.clientHeight - 8) / (FONT * LINE))),
  });
  function setSize(v, size) {
    v.size = size;
    fitFont(v);
    v.term.resize(size.cols, size.rows);
  }

  function paint(v) {
    v.state.textContent = v.ended ? 'Session terminée' : v.control ? 'Tu as la main' : 'Lecture seule : un autre écran écrit';
    v.button.textContent = v.control ? 'Rendre la main' : 'Prendre la main';
    v.button.hidden = !!v.ended;
    v.term.options.disableStdin = !v.control;
  }

  async function toggle() {
    const v = view;
    if (!v) return;
    try {
      if (v.control) { close(); return; }
      const size = ownSize(v);
      await ipc.invoke('host:take', v.id, size);
      if (view !== v) return;
      v.control = true;
      setSize(v, size);
      paint(v);
      v.term.focus();
    } catch { v.state.textContent = 'Hôte injoignable'; }
  }

  /** Closing the view hands control back. A terminal that is also a pane here keeps receiving its output. */
  function close() {
    const v = view;
    if (!v) return;
    view = null;
    v.box.remove();
    v.term.dispose();
    if (!v.ended) {
      const own = ownPane(v.id);
      if (!own) void ipc.invoke('host:unwatch', v.id).catch(() => {});
      else if (v.control) void ipc.invoke('host:release', v.id).then(() => banner(v.id, v.name)).catch(() => {});
    }
    void refresh();
  }

  async function open(id) {
    close();
    let r;
    try { r = await ipc.invoke('host:watch', id); } catch { return; }   // gone meanwhile: the list will say so
    if (view) close();
    const box = el('div', 'position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;background:#0d1117;color:#e6edf3;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)');
    box.id = 'aios-watch';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Terminal ' + r.name);
    const head = el('div', 'display:flex;gap:10px;align-items:center;padding:8px 12px;border-bottom:1px solid #30363d');
    const titles = el('div', 'flex:1;min-width:0;font:13px system-ui,sans-serif');
    const state = el('div', 'color:#9da7b3;font-size:12px');
    state.id = 'aios-watch-state';
    titles.append(el('div', 'font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', r.name), state);
    const act = button('', 'aios-watch-take', () => void toggle());
    head.append(titles, act, button('Fermer', 'aios-watch-close', () => close()));
    const host = el('div', 'flex:1;min-height:0;overflow:auto;padding:4px 8px');
    box.append(head, host);
    document.body.appendChild(box);
    const term = new window.Terminal({ fontSize: FONT, lineHeight: 1, cols: r.cols, rows: r.rows, scrollback: 3000, disableStdin: true,
      fontFamily: 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace', theme: { background: '#0d1117' } });
    term.open(host);
    const v = view = { id: r.id, name: r.name, term, box, host, state, button: act, control: r.control, ready: false, ended: false, size: { cols: r.cols, rows: r.rows } };
    setSize(v, v.size);
    /* Replaying old output makes xterm answer the queries in it: nothing is sent until the replay is parsed. */
    term.write(r.tail, () => { v.ready = true; });
    term.onData((data) => { if (view === v && v.control && v.ready && !v.ended) ipc.send('pty:write', { id: v.id, data }); });
    paint(v);
  }

  function banner(id, name) {
    if (banners.has(id)) return;
    const bar = el('div', 'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:2147482000;display:flex;gap:10px;align-items:center;max-width:92vw;padding:8px 12px;border-radius:10px;background:#3d2e00;color:#f2cc60;border:1px solid #9e6a03;font:13px system-ui,sans-serif');
    bar.className = 'aios-watch-banner';
    const drop = () => { bar.remove(); banners.delete(id); };
    bar.append(el('span', 'min-width:0', `« ${name} » : un autre écran a la main.`),
      button('Voir', 'aios-watch-see-' + id, () => { drop(); void open(id); }),
      button('Reprendre', 'aios-watch-back-' + id, () => void ipc.invoke('host:take', id).catch(drop)),
      button('Masquer', 'aios-watch-hide-' + id, drop));
    document.body.appendChild(bar);
    banners.set(id, bar);
  }
  const unbanner = (id) => { const b = banners.get(id); if (b) { b.remove(); banners.delete(id); } };

  ipc.on('pty:data', (_e, m) => { if (view && m.id === view.id) view.term.write(m.data); });
  ipc.on('pty:exit', (_e, m) => {
    unbanner(m.id);
    if (view && m.id === view.id) { view.ended = true; view.control = false; paint(view); }
    void refresh();
  });
  ipc.on('host:size', (_e, m) => { if (view && m.id === view.id && !view.control) setSize(view, { cols: m.cols, rows: m.rows }); });
  ipc.on('host:control', (_e, m) => {
    const shown = view && view.id === m.id;
    if (shown) { view.control = m.control; paint(view); }
    if (m.control) unbanner(m.id);
    else if (!shown) banner(m.id, m.name);
  });
  ipc.on('host:reconnected', () => { close(); for (const id of [...banners.keys()]) unbanner(id); });

  // ── the cockpit's entry point: a button while another screen holds terminals ────────────────
  let opener = null, list = null;
  async function refresh() {
    if (PHONE || document.hidden) return;
    let ptys;
    try { ptys = await ipc.invoke('host:ptys'); } catch { return; }
    const held = ptys.filter((p) => p.attached && !p.mine);
    if (!held.length) { if (opener) opener.hidden = true; if (list) { list.remove(); list = null; } return; }
    if (!opener) {
      opener = button('', 'aios-watch-open', () => {
        if (list) { list.remove(); list = null; return; }
        list = el('div', 'position:fixed;right:8px;bottom:80px;z-index:2147482000;display:flex;flex-direction:column;gap:4px;max-height:50vh;overflow:auto;padding:6px;border-radius:10px;background:#161b22;border:1px solid #30363d');
        list.id = 'aios-watch-list';
        opener.held.forEach((p) => list.append(button(p.name, 'aios-watch-pty-' + p.id, () => { list.remove(); list = null; void open(p.id); })));
        document.body.appendChild(list);
      });
      opener.style.cssText = BUTTON + ';position:fixed;right:8px;bottom:40px;z-index:2147482000';
      document.body.appendChild(opener);
    }
    opener.held = held;
    opener.hidden = false;
    opener.textContent = `Terminaux ailleurs (${held.length})`;
  }
  if (!PHONE) { setInterval(() => void refresh(), 4000); void refresh(); }

  window.aiosWatch = { open };
})();
