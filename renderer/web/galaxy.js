/* HOST MODE (browser) — the vault as a galaxy: one dot per note, one line per [[wikilink]], one colour per
   folder, drawn as a nebula. Drag to pan, wheel or
   pinch to zoom. Read only: a click opens the note in the cockpit. Data: host:galaxy (src/host/galaxy.ts). */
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
    box.style.cssText = 'position:fixed;inset:0;z-index:2147482500;background:#05060f;color:#ececee;font:13px system-ui,sans-serif;display:flex;flex-direction:column';
    box.innerHTML = '<div style="display:flex;gap:10px;align-items:center;padding:8px 12px;border-bottom:1px solid #1c2140">'
      + '<strong>Galaxie du coffre</strong><span id="aios-galaxy-count" style="color:#93939c"></span>'
      + '<input id="aios-galaxy-search" type="search" placeholder="Chercher une note… (Entrée l’ouvre)" aria-label="Chercher une note" style="flex:1;min-width:0;max-width:420px;margin-left:auto;padding:6px 10px;border-radius:8px;border:1px solid #3d3d45;background:#121215;color:inherit">'
      + '<button id="aios-galaxy-close" type="button" style="padding:6px 14px;border-radius:8px;border:1px solid #3d3d45;background:#1a1a1f;color:inherit;cursor:pointer">Fermer</button></div>'
      + '<div style="flex:1;min-height:0;position:relative"><canvas style="position:absolute;inset:0;width:100%;height:100%;cursor:grab;touch-action:none;background:radial-gradient(ellipse at 45% 45%,#171b3d 0%,#0b0d22 45%,#05060f 100%)"></canvas>'
      + '<ul id="aios-galaxy-legend" style="position:absolute;left:10px;bottom:10px;margin:0;padding:8px 10px;list-style:none;background:#0e1224cc;border-radius:12px;max-height:45%;overflow:auto"></ul></div>';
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
    /* One pre-drawn halo per folder colour: a gradient per note per frame would be slow. */
    const halos = new Map(groups.map((g) => {
      const c = document.createElement('canvas'), x = c.getContext('2d'), col = color(g);
      c.width = c.height = 64;
      const glow = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      glow.addColorStop(0, col + 'aa'); glow.addColorStop(0.3, col + '44'); glow.addColorStop(1, col + '00');
      x.fillStyle = glow; x.fillRect(0, 0, 64, 64);
      return [g, c];
    }));
    /* Fixed starfield, in screen fractions. */
    const stars = Array.from({ length: 220 }, (_, i) => [(i * 0.6180339887) % 1, (i * 0.7548776662) % 1, i % 11 === 0 ? 1.6 : 0.8]);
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
      ctx.fillStyle = 'rgba(200,210,255,.35)';
      for (const [sx, sy, r] of stars) ctx.fillRect(sx * w, sy * h, r, r);
      const at = new Map(nodes.map((n) => [n, toScreen(n)]));
      const alpha = (n) => (found.size && !found.has(n) ? 0.2 : 1);
      ctx.globalCompositeOperation = 'lighter';   // overlapping light adds up, as in a nebula
      for (const [a, b] of links) {
        const hot = a === hover || b === hover, [ax, ay] = at.get(a), [bx, by] = at.get(b);
        const blend = ctx.createLinearGradient(ax, ay, bx, by);
        blend.addColorStop(0, color(a.group)); blend.addColorStop(1, color(b.group));
        ctx.strokeStyle = blend; ctx.globalAlpha = hot ? 0.9 : 0.1;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      }
      for (const n of nodes) {
        const [x, y] = at.get(n), g = radius(n) * (n === hover || near.has(n) || found.has(n) ? 7 : 4.5);
        ctx.globalAlpha = alpha(n);
        ctx.drawImage(halos.get(n.group), x - g, y - g, g * 2, g * 2);
      }
      ctx.globalCompositeOperation = 'source-over';
      for (const n of nodes) {
        const [x, y] = at.get(n), lit = n === hover || near.has(n) || found.has(n);
        ctx.globalAlpha = alpha(n);
        ctx.fillStyle = color(n.group);
        ctx.beginPath(); ctx.arc(x, y, radius(n) + (lit ? 2 : 0), 0, 7); ctx.fill();
      }
      /* Names: the hovered one first, then lit ones, then the most linked; a name that would cover another is left out. */
      ctx.font = '12px system-ui,sans-serif';
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(4,6,14,.85)';
      const rank = (n) => (n === hover ? 3 : found.has(n) ? 2 : near.has(n) ? 1 : 0);
      const named = nodes.filter((n) => rank(n) || (!found.size && (cam.k > 1.4 || n.deg >= 8))).sort((a, b) => rank(b) - rank(a) || b.deg - a.deg);
      const taken = [];
      for (const n of named) {
        const [x, y] = at.get(n), base = y - radius(n) - 6, half = ctx.measureText(n.name).width / 2 + 3;
        const l = x - half, r = x + half, t = base - 11, u = base + 4;
        if (taken.some(([l2, t2, r2, u2]) => l < r2 && r > l2 && t < u2 && u > t2)) continue;
        taken.push([l, t, r, u]);
        ctx.globalAlpha = 1;
        ctx.strokeText(n.name, x, base);
        ctx.fillStyle = '#e8ecff';
        ctx.fillText(n.name, x, base);
      }
      ctx.globalAlpha = 1;
      box.dataset.labels = String(taken.length);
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
    /* One pointer drags (or taps); two pinch: the point between the fingers stays under them. */
    const fingers = new Map();
    let drag = null, pinch = null;
    const zoom = (factor, clientX, clientY) => {
      const r = canvas.getBoundingClientRect(), x = clientX - r.left - r.width / 2, y = clientY - r.top - r.height / 2;
      const k = Math.max(0.1, Math.min(6, cam.k * factor));
      cam.x += x / cam.k - x / k; cam.y += y / cam.k - y / k; cam.k = k;
      touched = true;
      box.dataset.zoom = String(k);
    };
    const spread = () => {
      const [p, q] = [...fingers.values()];
      return { d: Math.hypot(p.x - q.x, p.y - q.y) || 1, x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    };
    canvas.addEventListener('pointerdown', (e) => {
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 1) drag = { x: e.clientX, y: e.clientY, moved: false };
      else { drag = null; pinch = fingers.size === 2 ? spread() : null; hover = null; }
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && fingers.size === 2) {
        const now = spread();
        cam.x -= (now.x - pinch.x) / cam.k; cam.y -= (now.y - pinch.y) / cam.k;
        zoom(now.d / pinch.d, now.x, now.y);
        pinch = now;
      } else if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3 || drag.moved) {
          drag.moved = touched = true; cam.x -= dx / cam.k; cam.y -= dy / cam.k; drag.x = e.clientX; drag.y = e.clientY;
        }
      } else if (!fingers.size) { hover = at(e); canvas.style.cursor = hover ? 'pointer' : 'grab'; }
      draw();
    });
    const lift = (e) => {
      const n = e.type === 'pointerup' && drag && !drag.moved ? at(e) : null;
      fingers.delete(e.pointerId);
      drag = null;
      pinch = fingers.size === 2 ? spread() : null;
      /* The finger left after a pinch goes on dragging, and its lift is not a tap. */
      if (fingers.size === 1) drag = { ...[...fingers.values()][0], moved: true };
      if (n) openNote(n);
    };
    canvas.addEventListener('pointerup', lift);
    canvas.addEventListener('pointercancel', lift);
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.15 : 0.87, e.clientX, e.clientY); draw(); }, { passive: false });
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
