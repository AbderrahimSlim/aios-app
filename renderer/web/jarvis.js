/* Jarvis panel (host mode): an orb, a transcript, a text box and a microphone.

   Engines (decided by the host, src/jarvis/voice.ts):
   - gradium: the mic streams 24 kHz PCM to the host, which recognises it; replies come back as PCM.
   - browser: this page's Web Speech API recognises and speaks; the host only exchanges text.
   Anti-echo (on by default): while Jarvis speaks, the mic is not sent, so its own voice is never heard
   as the operator. With a headset, turn it off to interrupt Jarvis by speaking (barge-in). */
(function () {
  'use strict';
  const ipc = window.__aiosIpc;
  if (!ipc || !window.glassShell || !window.glassShell.hostMode) return;

  const el = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) { if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); }
    for (const k of kids) e.append(k);
    return e;
  };

  /* The assistant's display name, from the host (jarvis.json "name"); the code itself keeps "jarvis". */
  const NAME = (window.__AIOS_HOST__ && typeof window.__AIOS_HOST__.assistant === 'string' && window.__AIOS_HOST__.assistant) || 'Jarvis';
  let state = { stt: 'browser', tts: 'browser', language: 'fr' };
  let current = null;              // the jarvis bubble being written
  const tools = new Map();
  let antiEcho = localStorage.getItem('jarvis.antiEcho') !== '0';
  let speaking = false;

  // ── UI ──────────────────────────────────────────────────────────────────────────────────────
  const orb = el('button', { id: 'jarvis-orb', title: `${NAME} (Alt+J)`, 'aria-label': NAME });
  /* The button's glyph: a voice wave. */
  orb.innerHTML = '<svg viewBox="0 0 24 24" width="50%" height="50%" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4"/></svg>';
  const log = el('div', { id: 'jarvis-log', 'aria-live': 'polite' });
  const input = el('textarea', { id: 'jarvis-input', placeholder: `Parle ou écris à ${NAME}…`, rows: '1' });
  const mic = el('button', { id: 'jarvis-mic', title: 'Micro' }, '🎙');
  const stopBtn = el('button', { title: 'Stop' }, '■');
  const stateEl = el('span', { class: 'jv-state' }, '');
  const machineSel = el('select', { 'aria-label': 'Machine de cet appareil' });
  const echoBox = el('input', { type: 'checkbox' });
  echoBox.checked = antiEcho;
  echoBox.addEventListener('change', () => { antiEcho = echoBox.checked; localStorage.setItem('jarvis.antiEcho', antiEcho ? '1' : '0'); });
  const panel = el('div', { id: 'jarvis-panel', role: 'dialog', 'aria-label': NAME },
    el('header', {}, NAME, stateEl, el('button', { title: 'Nouvelle conversation', onclick: () => { if (confirm(`Nouvelle conversation avec ${NAME} ?`)) void ipc.invoke('jarvis:reset'); } }, '↺')),
    log,
    el('div', { class: 'jv-opts' }, el('label', {}, echoBox, ' anti-écho'), el('label', { title: 'Les actions sur un PC (volume, applications…) visent cette machine' }, 'cet appareil : ', machineSel)),
    el('footer', {}, input, mic, stopBtn));
  const link = el('link', { rel: 'stylesheet', href: '/web/jarvis.css' });
  document.head.append(link);
  /* Phone app (/m): the panel fills its tab and stays open; the orb sits on top of the conversation
     and toggles the microphone instead of the panel. */
  const mobileHost = document.getElementById('m-jarvis');
  if (mobileHost) {
    panel.classList.add('open');
    panel.insertBefore(el('div', { class: 'jv-orbwrap' }, orb), log);
    orb.setAttribute('aria-label', `Parler à ${NAME}`);
    mobileHost.append(panel);
  } else {
    document.body.append(orb, panel);
    movable();
  }

  /* The orb can be dragged anywhere on the page; its place is kept on this device and the panel follows it. */
  function movable() {
    const SIZE = 52, EDGE = 8;
    const clamp = (v, max) => Math.max(EDGE, Math.min(max - EDGE, v));
    let spot = null, drag = null, dragged = false;
    try { spot = JSON.parse(localStorage.getItem('jarvis.orbSpot')); } catch { /* a damaged value: default corner */ }
    function place() {
      if (!spot) return;   // never moved: jarvis.css keeps it bottom left
      const vw = window.innerWidth, vh = window.innerHeight;
      const x = clamp(spot.x, vw - SIZE), y = clamp(spot.y, vh - SIZE);
      orb.style.left = x + 'px'; orb.style.top = y + 'px'; orb.style.bottom = 'auto';
      const above = y > vh / 2, width = Math.min(420, vw - 32);
      panel.style.left = Math.max(16, Math.min(vw - width - 16, x)) + 'px';
      panel.style.top = above ? 'auto' : y + SIZE + 12 + 'px';
      panel.style.bottom = above ? vh - y + 12 + 'px' : 'auto';
      panel.style.maxHeight = Math.min(560, (above ? y : vh - y - SIZE) - 24) + 'px';
    }
    orb.style.touchAction = 'none';
    orb.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const r = orb.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, x: e.clientX, y: e.clientY, moved: false };
      dragged = false;
      orb.setPointerCapture(e.pointerId);
    });
    orb.addEventListener('pointermove', (e) => {
      if (!drag || (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6)) return;
      drag.moved = true;
      spot = { x: e.clientX - drag.dx, y: e.clientY - drag.dy };
      place();
    });
    const drop = () => {
      if (drag && drag.moved) { dragged = true; localStorage.setItem('jarvis.orbSpot', JSON.stringify(spot)); setTimeout(() => { dragged = false; }, 0); }
      drag = null;
    };
    orb.addEventListener('pointerup', drop);
    orb.addEventListener('pointercancel', drop);
    /* The click that ends a drag must not also open the panel: caught before the handler below. */
    orb.addEventListener('click', (e) => { if (dragged) { dragged = false; e.stopImmediatePropagation(); } });
    window.addEventListener('resize', place);
    place();
  }

  const setOrb = (s) => { orb.className = s || ''; };
  const scroll = () => { log.scrollTop = log.scrollHeight; };
  const add = (cls, text) => { const b = el('div', { class: 'jv-msg ' + cls }, text); log.append(b); scroll(); return b; };
  let partial = null;
  const showPartial = (t) => { if (!partial) partial = add('jv-partial', ''); partial.textContent = t; scroll(); };
  const clearPartial = () => { if (partial) { partial.remove(); partial = null; } };

  orb.addEventListener('click', () => {
    if (mobileHost) { mic.click(); return; }
    panel.classList.toggle('open'); if (panel.classList.contains('open')) input.focus();
  });
  document.addEventListener('keydown', (e) => { if (e.altKey && (e.key === 'j' || e.key === 'J')) { e.preventDefault(); orb.click(); } });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); const t = input.value.trim(); if (t) { input.value = ''; void ipc.invoke('jarvis:say', t); } }
  });
  stopBtn.addEventListener('click', () => { stopAudio(); void ipc.invoke('jarvis:interrupt'); });

  /* A host without Jarvis (or a dropped socket) must not become an unhandled page error. */
  const setMachine = (m) => { ipc.invoke('jarvis:setMachine', m).catch(() => {}); };

  /* Which PC this page runs on: node actions (volume, apps…) go to it when the operator speaks from here. */
  async function refreshMachines() {
    let list = [];
    try { list = await ipc.invoke('jarvis:nodes'); } catch { list = []; }
    const saved = localStorage.getItem('jarvis.machine') || '';
    machineSel.textContent = '';
    machineSel.append(el('option', { value: '' }, '— aucun PC —'));
    const names = new Set(list.map((n) => n.machine));
    if (saved) names.add(saved);
    for (const m of names) { const o = el('option', { value: m }, m + (list.some((n) => n.machine === m) ? '' : ' (hors ligne)')); if (m === saved) o.selected = true; machineSel.append(o); }
    setMachine(saved);
  }
  machineSel.addEventListener('change', () => { localStorage.setItem('jarvis.machine', machineSel.value); setMachine(machineSel.value); });
  void refreshMachines();

  // ── audio out ───────────────────────────────────────────────────────────────────────────────
  let playCtx = null, nextAt = 0;
  const sources = new Set();
  function playPcm(b64, rate) {
    if (!playCtx) playCtx = new AudioContext();
    const bin = atob(b64);
    const n = bin.length >> 1;
    const buf = playCtx.createBuffer(1, n, rate || 24000);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < n; i++) { let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); if (v >= 0x8000) v -= 0x10000; ch[i] = v / 0x8000; }
    const src = playCtx.createBufferSource();
    src.buffer = buf; src.connect(playCtx.destination);
    const at = Math.max(playCtx.currentTime + 0.03, nextAt);
    src.start(at); nextAt = at + buf.duration;
    sources.add(src);
    speaking = true; setOrb('speaking');
    src.onended = () => { sources.delete(src); if (!sources.size) { speaking = false; setOrb(''); } };
  }
  function speakText(text, lang) {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'fr' ? 'fr-FR' : lang;
    const v = speechSynthesis.getVoices().find((x) => x.lang && x.lang.startsWith(u.lang.slice(0, 2)));
    if (v) u.voice = v;
    u.onstart = () => { speaking = true; setOrb('speaking'); };
    u.onend = () => { if (!speechSynthesis.speaking) { speaking = false; setOrb(''); } };
    speechSynthesis.speak(u);
  }
  function stopAudio() {
    for (const s of sources) { try { s.stop(); } catch { /* ended */ } }
    sources.clear(); nextAt = 0;
    try { speechSynthesis.cancel(); } catch { /* none */ }
    speaking = false; setOrb('');
  }

  // ── audio in ────────────────────────────────────────────────────────────────────────────────
  let micOn = false, micCtx = null, micStream = null, recog = null;
  function b64(buf) { const u8 = new Uint8Array(buf); let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
  async function startMic() {
    if (state.stt === 'gradium') {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
      micCtx = new AudioContext({ sampleRate: 24000 });
      await micCtx.audioWorklet.addModule('/web/jarvis-worklet.js');
      const node = new AudioWorkletNode(micCtx, 'jarvis-mic');
      node.port.onmessage = (e) => { if (!(antiEcho && speaking)) ipc.send('jarvis:mic', b64(e.data)); };
      micCtx.createMediaStreamSource(micStream).connect(node);
      ipc.send('jarvis:micStart');
    } else {
      const R = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!R) { add('jv-error', 'Ce navigateur ne sait pas reconnaître la voix : utilise Edge ou Chrome, ou configure Gradium sur l’hôte.'); return; }
      recog = new R();
      recog.lang = state.language === 'fr' ? 'fr-FR' : state.language;
      recog.continuous = true; recog.interimResults = true;
      recog.onresult = (ev) => {
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          if (antiEcho && speaking) continue;
          if (!antiEcho && speaking) { stopAudio(); void ipc.invoke('jarvis:interrupt'); }
          if (r.isFinal) { clearPartial(); const t = r[0].transcript.trim(); if (t) void ipc.invoke('jarvis:say', t); }
          else showPartial(r[0].transcript);
        }
      };
      recog.onend = () => { if (micOn) { try { recog.start(); } catch { /* restarting */ } } };
      recog.onerror = (e) => { if (e.error === 'not-allowed') { add('jv-error', 'Micro refusé : il faut https (tailscale serve) ou localhost.'); stopMic(); } };
      recog.start();
    }
    micOn = true; mic.classList.add('on'); setOrb('listening');
  }
  function stopMic() {
    micOn = false; mic.classList.remove('on');
    if (micStream) { micStream.getTracks().forEach((t) => t.stop()); micStream = null; }
    if (micCtx) { void micCtx.close(); micCtx = null; ipc.send('jarvis:micStop'); }
    if (recog) { try { recog.stop(); } catch { /* stopped */ } recog = null; }
    clearPartial(); if (!speaking) setOrb('');
  }
  mic.addEventListener('click', () => { if (micOn) stopMic(); else startMic().catch((e) => add('jv-error', 'Micro : ' + e.message)); });

  // ── events from the host ────────────────────────────────────────────────────────────────────
  ipc.on('jarvis:audio', (_e, m) => playPcm(m.b64, m.rate));
  ipc.on('jarvis:speak', (_e, m) => speakText(m.text, m.lang));
  ipc.on('jarvis:clearAudio', () => stopAudio());
  ipc.on('jarvis:event', (_e, ev) => {
    switch (ev.type) {
      case 'user': clearPartial(); add('jv-user', ev.text); current = null; break;
      case 'partial': showPartial(ev.text); break;
      case 'listening': setOrb('listening'); break;
      case 'turn_start': current = null; setOrb('thinking'); break;
      case 'delta': if (!current) current = add('jv-jarvis', ''); current.textContent += ev.text; scroll(); break;
      case 'tool': { const t = el('div', { class: 'jv-tool run' }, ev.text); tools.set(ev.id, t); log.append(t); scroll(); current = null; break; }
      case 'tool_done': { const t = tools.get(ev.id); if (t) t.className = 'jv-tool ' + (ev.ok ? 'done' : 'failed'); break; }
      case 'turn_done': if (ev.error) add('jv-error', ev.error); current = null; if (!speaking) setOrb(micOn ? 'listening' : ''); break;
      case 'status': stateEl.textContent = { starting: 'démarrage…', ready: '', busy: 'réfléchit…', stopped: '' }[ev.state] || ''; break;
      case 'interrupted': stopAudio(); add('jv-tool', 'interrompu'); break;
      case 'reset': log.textContent = ''; current = null; break;
      case 'error': add('jv-error', ev.text); break;
      case 'nodes': void refreshMachines(); break;
    }
  });

  /* "While you were away": what the host did since this device last looked. */
  const lastSeen = Number(localStorage.getItem('jarvis.lastSeen') || 0);
  const markSeen = () => localStorage.setItem('jarvis.lastSeen', String(Date.now()));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') markSeen(); });
  window.addEventListener('beforeunload', markSeen);
  setInterval(() => { if (document.visibilityState === 'visible') markSeen(); }, 60_000);

  /* No Jarvis on this host: say so in the panel and take the controls away. */
  function setUnavailable() {
    stopMic();
    for (const c of [input, mic, stopBtn, machineSel, echoBox, panel.querySelector('header button')]) c.disabled = true;
    input.placeholder = `${NAME} indisponible`;
    orb.title = `${NAME} indisponible sur cet hôte`;
    orb.style.opacity = '.4';
    add('jv-error jv-unavailable', `${NAME} n’est pas disponible sur cet hôte (désactivé ou non démarré). Redémarre l’hôte avec ${NAME} activé, puis recharge la page.`);
  }

  /* The host dropped what the old socket held: the recognition stream and this page's machine. */
  ipc.on('host:reconnected', () => {
    if (input.disabled) return;
    setMachine(localStorage.getItem('jarvis.machine') || '');
    if (micOn && micCtx) ipc.send('jarvis:micStart');
  });

  ipc.invoke('jarvis:state', lastSeen && Date.now() - lastSeen > 30 * 60_000 ? lastSeen : 0).then((s) => {
    state = s;
    for (const h of s.history || []) add(h.role === 'user' ? 'jv-user' : h.role === 'jarvis' ? 'jv-jarvis' : h.role === 'tool' ? 'jv-tool done' : 'jv-error', h.text);
    stateEl.textContent = `voix : ${s.stt === 'gradium' ? 'Gradium' : 'navigateur'}`;
    const away = s.away || [];
    if (away.length) {
      const routines = away.filter((a) => a.kind === 'routine').length, facts = away.filter((a) => a.kind === 'memory').length;
      const lines = away.slice(-8).map((a) => `• ${new Date(a.at).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' })} — ${a.text}`).join('\n');
      add('jv-jarvis', `Pendant ton absence :\n${lines}`);
      orb.classList.add('listening'); setTimeout(() => orb.classList.remove('listening'), 4000);
      const said = `Pendant ton absence : ${routines} événement${routines > 1 ? 's' : ''} de routine et ${facts} mise${facts > 1 ? 's' : ''} à jour de la mémoire.`;
      if (s.tts === 'browser' && localStorage.getItem('jarvis.speakAway') !== '0') { try { speakText(said, s.language); } catch { /* autoplay */ } }
    }
    markSeen();
  }).catch((e) => { if (String(e && e.message).includes('No handler registered')) setUnavailable(); });
})();
