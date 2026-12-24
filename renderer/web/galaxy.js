/* HOST MODE (browser) — the vault as a galaxy: one dot per note, one line per [[wikilink]], one colour per
   folder. Read only: a click opens the note in the cockpit. Data: host:galaxy (src/host/galaxy.ts). */
(function () {
  'use strict';
  const ipc = window.__aiosIpc;
  const bar = document.querySelector('#ptoolbar .tgroup:last-child');
  if (!ipc || !bar) return;
  const COLORS = ['#ff7a6c', '#8ab4f8', '#81c995', '#fdd663', '#c58af9', '#78d9ec', '#fcad70', '#ff8bcb', '#c5e478', '#c8a887', '#a5adf6', '#dadce0'];
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let box = null, stopView = () => {};

  const opener = document.createElement('button');
  opener.type = 'button';
  opener.className = 'ribtn';
  opener.id = 'aios-galaxy-open';
  opener.title = 'Galaxie du coffre';
  opener.setAttribute('aria-label', 'Galaxie du coffre');
  opener.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="5" cy="6" r="2.4"/><circle cx="18" cy="8" r="2.4"/><circle cx="11" cy="18" r="2.4"/><path d="M7.3 6.4l8.4 1.3M6.2 8.1l3.8 7.8M16.7 10.1L12.3 16"/></svg>';
  opener.addEventListener('click', () => void open());
  bar.appendChild(opener);

  function close() {
    if (!box) return;
    stopView();
    box.remove();
    box = null;
    opener.focus();
  }

  async function open() {
    close();
    let data;
    try { data = await ipc.invoke('host:galaxy'); } catch { return; }
    close();
    box = document.createElement('div');
    box.id = 'aios-galaxy';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Galaxie du coffre');
    box.style.cssText = 'position:fixed;inset:0;z-index:2147482500;background:#0b0b0d;color:#ececee;font:13px system-ui,sans-serif;display:flex;flex-direction:column';
    box.innerHTML = '<div style="display:flex;gap:10px;align-items:center;padding:8px 12px;border-bottom:1px solid #26262c">'
      + '<strong>Galaxie du coffre</strong><span id="aios-galaxy-count" style="color:#93939c"></span>'
      + '<input id="aios-galaxy-search" type="search" placeholder="Chercher une note… (Entrée l’ouvre)" aria-label="Chercher une note" style="flex:1;min-width:0;max-width:420px;margin-left:auto;padding:6px 10px;border-radius:8px;border:1px solid #3d3d45;background:#121215;color:inherit">'
      + '<button id="aios-galaxy-close" type="button" style="padding:6px 14px;border-radius:8px;border:1px solid #3d3d45;background:#1a1a1f;color:inherit;cursor:pointer">Fermer</button></div>'
      + '<div style="flex:1;min-height:0;position:relative"><canvas style="position:absolute;inset:0;width:100%;height:100%;cursor:grab;touch-action:none"></canvas>'
      + '<ul id="aios-galaxy-legend" style="position:absolute;left:10px;bottom:10px;margin:0;padding:8px 10px;list-style:none;background:#121215cc;border-radius:8px;max-height:45%;overflow:auto"></ul></div>';
    document.body.appendChild(box);
    box.querySelector('#aios-galaxy-close').addEventListener('click', close);
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    view(data);
  }

  function view(data) {
    const canvas = box.querySelector('canvas'), ctx = canvas.getContext('2d');
    const search = box.querySelector('#aios-galaxy-search');
    const groups = [...new Set(data.nodes.map((n) => n.group))].sort();
    const color = (g) => COLORS[groups.indexOf(g) % COLORS.length];
    box.querySelector('#aios-galaxy-count').textContent = `${data.nodes.length} notes · ${data.links.length} liens${data.truncated ? ' (coffre tronqué)' : ''}`;
    for (const g of groups) {
      const li = document.createElement('li'), dot = document.createElement('span');
      dot.style.cssText = `display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;background:${color(g)}`;
      li.append(dot, document.createTextNode(g));
      box.querySelector('#aios-galaxy-legend').appendChild(li);
    }
    /* Start on a spiral, then: notes repel, links pull, a weak gravity keeps the whole together. */
    const nodes = data.nodes.map((n, i) => ({ ...n, x: 14 * Math.sqrt(i + 1) * Math.cos(i * 2.4), y: 14 * Math.sqrt(i + 1) * Math.sin(i * 2.4), vx: 0, vy: 0, deg: 0 }));
    const links = data.links.map(([a, b]) => [nodes[a], nodes[b]]);
    for (const [a, b] of links) { a.deg++; b.deg++; }
    let heat = 1;
    function step() {
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j], dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy + 1;
          if (d2 > 90000) continue;
          const f = 700 / d2;
          a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
        }
      }
      for (const [a, b] of links) {
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, f = (d - 60) * 0.02 / d;
        a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
      }
      for (const n of nodes) {
        n.vx -= n.x * 0.004; n.vy -= n.y * 0.004;
        n.x += Math.max(-20, Math.min(20, n.vx)) * heat; n.y += Math.max(-20, Math.min(20, n.vy)) * heat;
        n.vx *= 0.6; n.vy *= 0.6;
      }
      heat *= 0.99;
    }
    const cam = { x: 0, y: 0, k: 1 };
    let hover = null, touched = false, frame = 0;
    const size = () => ({ w: canvas.clientWidth, h: canvas.clientHeight });
    const radius = (n) => 3 + Math.min(8, Math.sqrt(n.deg) * 1.6);
    const toScreen = (n) => { const { w, h } = size(); return [w / 2 + (n.x - cam.x) * cam.k, h / 2 + (n.y - cam.y) * cam.k]; };
    function fit() {
      if (touched || !nodes.length) return;
      const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y), { w, h } = size();
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      cam.x = (x0 + x1) / 2; cam.y = (y0 + y1) / 2;
      cam.k = Math.min(2, (w - 80) / (x1 - x0 || 1), (h - 80) / (y1 - y0 || 1));
    }
    const matches = () => { const q = search.value.trim().toLowerCase(); return q ? nodes.filter((n) => n.name.toLowerCase().includes(q)) : []; };
    function draw() {
      const { w, h } = size(), dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const found = new Set(matches());
      const near = new Set(hover ? links.flatMap(([a, b]) => (a === hover ? [b] : b === hover ? [a] : [])) : []);
      for (const [a, b] of links) {
        ctx.strokeStyle = a === hover || b === hover ? '#ff7a6c' : 'rgba(255,255,255,.14)';
        ctx.beginPath(); ctx.moveTo(...toScreen(a)); ctx.lineTo(...toScreen(b)); ctx.stroke();
      }
      ctx.font = '12px system-ui,sans-serif';
      ctx.textAlign = 'center';
      for (const n of nodes) {
        const [x, y] = toScreen(n), lit = n === hover || near.has(n) || found.has(n);
        ctx.globalAlpha = (found.size && !found.has(n)) ? 0.2 : 1;
        ctx.fillStyle = color(n.group);
        ctx.beginPath(); ctx.arc(x, y, radius(n) + (lit ? 2 : 0), 0, 7); ctx.fill();
        if (lit || cam.k > 1.4 || n.deg >= 8) { ctx.fillStyle = '#ececee'; ctx.fillText(n.name, x, y - radius(n) - 6); }
      }
      ctx.globalAlpha = 1;
    }
    function tick() {
      if (heat > 0.05) { step(); step(); fit(); draw(); frame = requestAnimationFrame(tick); } else frame = 0;
    }
    if (still) { while (heat > 0.05) step(); }
    fit(); draw(); tick();

    const openNote = (n) => { close(); if (typeof openViewer === 'function') void openViewer(n.path); };   // eslint-disable-line no-undef
    const at = (e) => {
      const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      return nodes.find((n) => { const [sx, sy] = toScreen(n); return Math.hypot(sx - x, sy - y) <= radius(n) + 5; }) || null;
    };
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3 || drag.moved) {
          drag.moved = touched = true; cam.x -= dx / cam.k; cam.y -= dy / cam.k; drag.x = e.clientX; drag.y = e.clientY;
        }
      } else { hover = at(e); canvas.style.cursor = hover ? 'pointer' : 'grab'; }
      draw();
    });
    canvas.addEventListener('pointerup', (e) => { const n = drag && !drag.moved ? at(e) : null; drag = null; if (n) openNote(n); });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); touched = true; cam.k = Math.max(0.1, Math.min(6, cam.k * (e.deltaY < 0 ? 1.15 : 0.87))); draw(); }, { passive: false });
    search.addEventListener('input', draw);
    search.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();   // closing moves the focus to the opening button, which this Enter would press again
      const n = matches()[0];
      if (n) openNote(n);
    });
    const onResize = () => { fit(); draw(); };
    window.addEventListener('resize', onResize);
    stopView = () => { cancelAnimationFrame(frame); heat = 0; window.removeEventListener('resize', onResize); };
    search.focus();
    box.dataset.nodes = String(nodes.length);
  }
})();
