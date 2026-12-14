// NIMatrix Web - UI, audio host, recording, input, presets.
'use strict';
(function () {
const P = NIMX.PARAMS, PI = NIMX.index;
const $ = (s) => document.querySelector(s);
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const DPR = Math.min(window.devicePixelRatio || 1, 3);
const pd = (id) => P[PI[id]];
// imperfections are seeded from a control's identity, never a running RNG, so they stay put
const jitter = (s, salt) => { let h = 2166136261 ^ salt; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; return ((h >>> 0) / 4294967296) * 2 - 1; };

// ------------------------------------------------------------ state
const STORE = 'nimx.state.v2';
const STARTER = { b0_level: 0.7, k0_src: 1, k0_dst: 1, c0_1: 0.95, c1_2: 0.95, c2_3: 0.95, c3_0: 0.95, c0_2: 0.25 };
const S = { values: Object.assign(NIMX.defaults(), STARTER), xyX: 'matrixMix', xyY: 'n0_drive', snapA: null, snapB: null, morph: 0, mutAmt: 0.15, wake: false };
try { const s = JSON.parse(localStorage.getItem(STORE) || 'null'); if (s) { Object.assign(S, s); S.values = Object.assign(NIMX.defaults(), s.values || {}); } } catch (e) {}
let saveT = 0;
const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) {} }, 400); };

const toNorm = (p, v) => { const n = (v - p.min) / (p.max - p.min); return p.skew === 1 ? n : Math.pow(clamp(n, 0, 1), p.skew); };
const fromNorm = (p, n) => p.min + (p.max - p.min) * (p.skew === 1 ? n : Math.pow(clamp(n, 0, 1), 1 / p.skew));
function fmt(p, v) {
  if (p.type === 'choice') return p.choices[v | 0];
  if (p.type === 'toggle') return v > 0.5 ? 'ON' : 'OFF';
  if (p.unit === 'dB') return (v > 0 ? '+' : '') + v.toFixed(1) + ' dB';
  if (p.unit === 'ms') return v < 10 ? v.toFixed(2) + ' ms' : v.toFixed(0) + ' ms';
  if (p.unit === 'Hz') return v >= 1000 ? (v / 1000).toFixed(1) + ' kHz' : v.toFixed(0) + ' Hz';
  if (p.fmt === 'pan') return Math.abs(v) < 0.02 ? 'C' : (v < 0 ? 'L' : 'R') + Math.round(Math.abs(v) * 100);
  if (p.fmt === 'ten') return (v * 10).toFixed(1);
  if (p.fmt === 'x') return 'x' + v.toFixed(2);
  if (p.fmt === 'mix') return Math.round(v * 100) + '% MTX';
  if (p.id === 'outTrim') return v < 0.001 ? '-inf' : (20 * Math.log10(v)).toFixed(1) + ' dB';
  return v.toFixed(2);
}

// ------------------------------------------------------------ audio
let ctx = null, node = null, powered = false, micStream = null, micSrc = null;
const post = (m) => { if (node) node.port.postMessage(m); };
async function startAudio() {
  ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
  const [wasm] = await Promise.all([fetch('nimatrix.wasm').then(r => { if (!r.ok) throw new Error('nimatrix.wasm missing'); return r.arrayBuffer(); }),
    ctx.audioWorklet.addModule('engine.js')]);
  node = new AudioWorkletNode(ctx, 'nimx', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
    channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
    processorOptions: { params: P, values: S.values, wasm } });
  node.port.onmessage = onEngineMsg;
  node.connect(ctx.destination);
  if (ctx.state !== 'running') await ctx.resume();
  powered = true; updatePower();
  if (S.wake) wakeOn();
}
function updatePower() { $('#powerLed').className = 'led' + (powered ? ' on-g' : ''); $('#power').classList.toggle('on', powered); }
$('#startBtn').addEventListener('click', async () => {
  $('#startBtn').textContent = 'Starting...';
  try { await startAudio(); $('#startCover').remove(); setTimeout(excite, 200); }
  catch (e) { $('#startBtn').textContent = 'Power on'; alert('Audio could not start: ' + e.message); }
});
$('#power').addEventListener('click', async () => {
  if (!ctx) return;
  if (powered) { if (recording) { stopRec(); await new Promise(r => setTimeout(r, 200)); } await ctx.suspend(); powered = false; }
  else { await ctx.resume(); powered = true; }
  updatePower();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx && powered && ctx.state !== 'running') ctx.resume(); if (!document.hidden && S.wake) wakeOn(); });

// ------------------------------------------------------------ value plumbing
const views = {};       // id -> [update fns]
const hooks = {};       // id -> [fns]
const bindView = (id, fn) => { (views[id] = views[id] || []).push(fn); fn(); };
const onChange = (id, fn) => { (hooks[id] = hooks[id] || []).push(fn); };
function setValue(id, v, quiet) {
  const p = pd(id); if (!p) return;
  v = clamp(v, p.min, p.max); if (p.type !== 'knob') v = Math.round(v);
  if (S.values[id] === v) return;
  S.values[id] = v;
  post({ type: 'set', id, v });
  (views[id] || []).forEach(f => f());
  (hooks[id] || []).forEach(f => f());
  if (!quiet) save();
}
function setAll(vals) {
  S.values = Object.assign(NIMX.defaults(), vals);
  post({ type: 'setMany', values: S.values });
  Object.keys(views).forEach(id => views[id].forEach(f => f()));
  Object.keys(hooks).forEach(id => hooks[id].forEach(f => f()));
  save();
}
let roT = 0;
function readout(txt) { const r = $('#readout'); r.textContent = txt; r.classList.add('show'); clearTimeout(roT); roT = setTimeout(() => r.classList.remove('show'), 700); }

// ------------------------------------------------------------ knob drawing (Bakelite / Compact)
function drawKnob(cv, size, norm, compact, seedId, lit) {
  const g = cv.getContext('2d');
  g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, size, size);
  const cx = size / 2 + jitter(seedId, 1) * 0.4, cy = size / 2 + (compact ? 0 : 2) + jitter(seedId, 2) * 0.4;
  const R = compact ? size * 0.36 : size * 0.30;
  const a0 = -135 * Math.PI / 180, a1 = 135 * Math.PI / 180;
  const ang = a0 + (a1 - a0) * norm;
  const pt = (a, r) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  if (!compact) { // engraved panel scale: 11 ticks, each a fraction of a degree off true
    for (let i = 0; i <= 10; i++) {
      const a = a0 + (a1 - a0) * i / 10 + jitter(seedId, 10 + i) * 0.012;
      const major = i === 0 || i === 5 || i === 10;
      const [x1, y1] = pt(a, R + 3.5), [x2, y2] = pt(a, R + (major ? 8 : 6.5));
      g.strokeStyle = 'rgba(0,0,0,.9)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x1, y1 + 1); g.lineTo(x2, y2 + 1); g.stroke();
      g.strokeStyle = major ? 'rgba(212,202,178,.75)' : 'rgba(212,202,178,.45)'; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    }
  }
  // scalloped skirt: lobes cut into the SILHOUETTE, rotating with the knob, slightly elliptical
  const lobes = compact ? 14 : 11, ell = 1 + jitter(seedId, 3) * 0.025;
  g.beginPath();
  for (let k = 0; k <= 96; k++) {
    const t = k / 96 * Math.PI * 2;
    const r = R * (1 - 0.055 * Math.pow(0.5 + 0.5 * Math.cos(lobes * (t - ang)), 3));
    const x = cx + r * Math.cos(t) * ell, y = cy + r * Math.sin(t);
    if (k) g.lineTo(x, y); else g.moveTo(x, y);
  }
  g.closePath(); g.fillStyle = '#1a140f'; g.fill(); g.strokeStyle = '#000'; g.lineWidth = 1; g.stroke();
  // worn highlight, clipped to one side of the skirt
  g.strokeStyle = 'rgba(255,236,205,.10)'; g.lineWidth = 1.6; g.beginPath(); g.arc(cx, cy, R * 0.92, Math.PI * 1.05, Math.PI * 1.55); g.stroke();
  // cap, a touch off centre
  const ccx = cx + jitter(seedId, 4) * R * 0.03, ccy = cy + jitter(seedId, 5) * R * 0.03;
  g.fillStyle = '#231c15'; g.beginPath(); g.arc(ccx, ccy, R * 0.70, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(0,0,0,.8)'; g.lineWidth = 1; g.stroke();
  g.strokeStyle = 'rgba(255,236,205,.05)'; g.beginPath(); g.arc(ccx, ccy, R * 0.55, Math.PI * 1.1, Math.PI * 1.6); g.stroke();
  if (!compact) { // grub screw in the skirt, turning with it
    const sa = ang + Math.PI * 0.8, [sx, sy] = pt(sa, R * 0.84);
    g.fillStyle = '#0c0a06'; g.beginPath(); g.arc(sx, sy, 1.6, 0, Math.PI * 2); g.fill();
  }
  // radium pointer: it EMITS, so a wide dim pass under a bright core
  const [px1, py1] = pt(ang, R * 0.18), [px2, py2] = pt(ang, R * 0.96);
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(190,255,140,.20)'; g.lineWidth = 4.5; g.beginPath(); g.moveTo(px1, py1); g.lineTo(px2, py2); g.stroke();
  g.strokeStyle = lit ? '#e6ffc8' : '#c9ff9c'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(px1, py1); g.lineTo(px2, py2); g.stroke();
  if (!compact) { // lit witness dot where the pointer meets the scale
    const [wx, wy] = pt(ang, R + 3.2);
    g.fillStyle = 'rgba(201,255,156,.35)'; g.beginPath(); g.arc(wx, wy, 2.6, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#e6ffc8'; g.beginPath(); g.arc(wx, wy, 1.1, 0, Math.PI * 2); g.fill();
  }
}

// generic knob over a get/set pair; `p` is a param-like {id,label,min,max,def,skew,unit,short}
function knobWidget(p, get, set, size, opts) {
  opts = opts || {};
  const wrap = el('div', 'ctl');
  const cv = el('canvas', 'knob'); cv.width = size * DPR; cv.height = size * DPR; cv.style.width = size + 'px'; cv.style.height = size + 'px';
  const lbl = el('div', 'lbl eng', opts.label || p.short);
  const val = el('div', 'val');
  if (!opts.noLabel) wrap.append(cv, lbl, val); else wrap.append(cv);
  let dragging = false;
  const draw = () => { const v = get(); drawKnob(cv, size, toNorm(p, v), !!opts.compact, p.id, dragging); if (!opts.noLabel) val.textContent = fmt(p, v); };
  let sx = 0, sy = 0, sn = 0, moved = false, lastUp = 0;
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); dragging = true; moved = false; sx = e.clientX; sy = e.clientY; sn = toNorm(p, get()); e.preventDefault(); draw(); });
  cv.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dy = sy - e.clientY, dx = e.clientX - sx;
    if (!moved && Math.abs(dy) + Math.abs(dx) < 3) return;
    moved = true;
    const range = e.pointerType === 'mouse' && e.shiftKey ? 1200 : 240;
    let n = clamp(sn + (dy + dx * 0.5) / range, 0, 1);
    let v = fromNorm(p, n); if (p.type === 'choice') v = Math.round(v);
    set(v); draw(); readout(p.label + '  ' + fmt(p, get()));
  });
  const up = () => {
    if (!dragging) return; dragging = false;
    const now = performance.now();
    if (!moved) { if (now - lastUp < 320) { set(p.def); readout(p.label + '  reset ' + fmt(p, get())); } else readout(p.label + '  ' + fmt(p, get())); lastUp = now; }
    draw();
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  wrap._draw = draw; draw();
  return wrap;
}
const knob = (id, size, opts) => { const p = pd(id); const w = knobWidget(p, () => S.values[id], (v) => setValue(id, v), size || 46, opts);
  bindView(id, w._draw); return w; };
function toggle(id, label, color) {
  const p = pd(id); const b = el('button', 'tog eng'); const led = el('span', 'led');
  b.append(led, document.createTextNode(label || p.short));
  b.addEventListener('click', () => { setValue(id, S.values[id] > 0.5 ? 0 : 1); readout(p.label + '  ' + fmt(p, S.values[id])); });
  bindView(id, () => { led.className = 'led' + (S.values[id] > 0.5 ? ' on-' + (color || 'b') : ''); });
  return b;
}
function select(id, label) {
  const p = pd(id); const w = el('label', 'selctl eng'); if (label !== '') w.append(document.createTextNode(label || p.short));
  const s = el('select');
  p.choices.forEach((c, i) => { const o = el('option', null, c); o.value = i; s.append(o); });
  s.addEventListener('change', () => setValue(id, +s.value));
  bindView(id, () => { s.value = S.values[id] | 0; });
  w.append(s); w._sel = s; return w;
}
function panelDecor(panel, seed) {
  [[4, 4], [null, 4], [4, null], [null, null]].forEach(([l, t], i) => {
    const s = el('span', 'screw'); s.style.setProperty('--r', (jitter(seed, 40 + i) * 80).toFixed(0) + 'deg');
    if (l === null) s.style.right = '4px'; else s.style.left = '4px';
    if (t === null) s.style.bottom = '4px'; else s.style.top = '4px';
    panel.append(s);
  });
  panel.querySelectorAll('.dymo').forEach((d, i) => d.style.setProperty('--r', (jitter(seed, 60 + i) * 1.1).toFixed(2) + 'deg'));
}

// ------------------------------------------------------------ header globals
{
  const g = $('#globals');
  g.append(knob('matrixMix', 44), knob('outTrim', 44), knob('ceiling', 44));
  const m = el('div', 'meters');
  ['IN', 'OUT'].forEach(n => { const c = el('canvas'); c.width = 110 * DPR; c.height = 6 * DPR; c.id = 'm' + n; m.append(el('span', 'eng', n), c); });
  const ex = el('button', 'eng', 'Excite'); ex.style.padding = '10px 6px'; ex.addEventListener('click', excite);
  const col = el('div'); col.style.display = 'flex'; col.style.flexDirection = 'column'; col.style.gap = '6px'; col.append(m, ex);
  g.append(col);
}
function excite() { post({ type: 'excite' }); readout('EXCITE'); }
function panic() { post({ type: 'panic' }); readout('PANIC - states cleared'); }

// ------------------------------------------------------------ tabs
document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('sel', x === b));
  document.querySelectorAll('.page').forEach(pg => pg.classList.toggle('sel', pg.id === 'pg-' + b.dataset.p));
  window.scrollTo(0, 0);
  if (b.dataset.p === 'play') drawXY();
}));

// ------------------------------------------------------------ board
{
  const strips = $('#strips'), nav = $('#stripNav');
  const mk = (title, tape, ref) => { const pnl = el('div', 'panel strip'); const d = el('span', 'dymo' + (tape ? ' ' + tape : ''), title); pnl.append(d);
    const r = el('span', 'refdes', ref); r.style.left = '8px'; r.style.bottom = '2px'; pnl.append(r); panelDecor(pnl, title); strips.append(pnl);
    const nb = el('button', 'eng', title.replace('Ch ', '')); nb.addEventListener('click', () => pnl.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' })); nav.append(nb);
    return pnl; };
  for (let i = 0; i < 8; i++) {
    const pnl = mk('Ch ' + (i + 1), '', 'U' + (11 + i));
    const gr = el('div', 'grid g2');
    gr.append(knob(`b${i}_gain`, 46), toggleWrap(toggle(`b${i}_hpf`, 'HPF 75')), knob(`b${i}_hi`, 46), knob(`b${i}_mid`, 46), knob(`b${i}_lo`, 46),
      knob(`b${i}_aux1`, 46), knob(`b${i}_aux2`, 46), knob(`b${i}_pan`, 46), knob(`b${i}_level`, 46));
    pnl.append(gr);
  }
  for (let i = 0; i < 2; i++) {
    const pnl = mk(i === 0 ? 'Ch 9|10' : 'Ch 11|12', '', 'U' + (20 + i));
    const gr = el('div', 'grid g2');
    gr.append(toggleWrap(toggle(`s${i}_pad`, 'IN -10')), knob(`s${i}_aux1`, 46), knob(`s${i}_aux2`, 46), knob(`s${i}_pan`, 46), knob(`s${i}_level`, 46));
    pnl.append(gr);
  }
  { const pnl = mk('Master', 'red', 'U30'); const gr = el('div', 'grid g2');
    const mains = select('mainsHz'); mains.style.gridColumn = '1 / 3';
    gr.append(knob('mainMix', 46), knob('ctrlRm', 46), knob('auxToCtrlRm', 46), toggleWrap(toggle('aux1Pre', 'AUX 1 PRE')), toggleWrap(toggle('twoTrackToMix', '2T>MIX')), el('div'), mains);
    pnl.append(gr); }
  { const pnl = mk('FX', 'blue', 'U31'); const gr = el('div', 'grid g2');
    const sel = select('fxPreset', ''); sel.style.gridColumn = '1 / 3';
    const tap = el('button', 'eng', 'Tap'); let taps = [];
    tap.addEventListener('click', () => { const t = performance.now(); taps = taps.filter(x => t - x < 2500); taps.push(t);
      if (taps.length > 1) { const d = (taps[taps.length - 1] - taps[0]) / (taps.length - 1); setValue('fxTapMs', clamp(d, 10, 1500)); readout('FX TAP  ' + fmt(pd('fxTapMs'), S.values.fxTapMs)); } });
    gr.append(sel, knob('fxVariable', 46), knob('fxTapMs', 46), knob('fxLevel', 46), knob('fxReturn', 46), toggleWrap(tap));
    pnl.append(gr); }
}
function toggleWrap(b) { const w = el('div', 'ctl'); w.style.justifyContent = 'center'; w.style.minHeight = '64px'; w.append(b); return w; }

// ------------------------------------------------------------ matrix
const nodeLeds = [], nodeMeterCv = [];
{
  const mm = $('#mxMaster'); panelDecor(mm, 'mx');
  const gr = el('div', 'grid g4'); gr.style.alignItems = 'center';
  const ex = el('button', 'eng', 'Excite'); ex.addEventListener('click', excite);
  const w = el('div', 'ctl'); w.append(ex);
  const tgt = knob('rhoTarget', 50);
  gr.append(select('safetyMode'), tgt, knob('noise', 50), w);
  mm.append(gr);
  onChange('safetyMode', () => { tgt.style.opacity = S.values.safetyMode === 0 ? 1 : 0.4; });
  hooks.safetyMode[0]();

  // cell grid: row = node being fed (to), column = node read from (from); plugin id c<from>_<to>
  const cg = $('#cellGrid');
  cg.append(el('div', 'hd'));
  for (let j = 1; j <= 4; j++) cg.append(el('div', 'hd eng', 'FR ' + j));
  const gainK = [], delK = [];
  for (let to = 0; to < 4; to++) {
    cg.append(el('div', 'hd eng', 'TO ' + (to + 1)));
    for (let from = 0; from < 4; from++) {
      const cell = el('div'); cell.style.display = 'flex'; cell.style.justifyContent = 'center';
      const a = knob(`c${from}_${to}`, 52, { compact: true }), b = knob(`dl${from}_${to}`, 52, { compact: true });
      b.classList.add('hidden'); cell.append(a, b); cg.append(cell); gainK.push(a); delK.push(b);
    }
  }
  const setGrid = (d) => { gainK.forEach(k => k.classList.toggle('hidden', d)); delK.forEach(k => k.classList.toggle('hidden', !d));
    $('#gridGain').classList.toggle('sel', !d); $('#gridDelay').classList.toggle('sel', d); };
  $('#gridGain').addEventListener('click', () => setGrid(false));
  $('#gridDelay').addEventListener('click', () => setGrid(true));

  const tabs = $('#nodeTabs'), pnls = $('#nodePanels');
  const showNode = (n) => { tabs.querySelectorAll('button').forEach((b, i) => b.classList.toggle('sel', i === n)); pnls.querySelectorAll('.nodeP').forEach((p, i) => p.classList.toggle('hidden', i !== n)); };
  for (let i = 0; i < 4; i++) {
    const tb = el('button', 'eng'); const led = el('span', 'led'); led.style.marginRight = '4px'; tb.append(led, document.createTextNode('N' + (i + 1)));
    tb.addEventListener('click', () => showNode(i)); tabs.append(tb);
    const np = el('div', 'nodeP'); np.style.paddingTop = '8px';
    const top = el('div', 'grid g2'); top.append(select(`n${i}_law`), select(`n${i}_stage`)); np.append(top);
    const k = el('div', 'grid g4'); k.style.marginTop = '8px';
    const tag = (w, grp) => { w.dataset.show = grp; return w; };
    k.append(knob(`n${i}_drive`, 48), knob(`n${i}_trim`, 48), knob(`n${i}_sag`, 48), knob(`n${i}_ext`, 48), knob(`n${i}_tap`, 48), knob(`n${i}_pan`, 48),
      tag(knob(`n${i}_xsat`, 48), 'xfm'), tag(knob(`n${i}_xhys`, 48), 'xfm'));
    np.append(k);
    const xf = el('div', 'grid g4'); xf.dataset.show = 'xf'; xf.style.marginTop = '8px';
    xf.append(select(`n${i}_xfa`), select(`n${i}_xfb`), select(`n${i}_xft`), toggleWrap(toggle(`n${i}_xfi`, 'INV B', 'a')),
      knob(`n${i}_xfp`, 48), knob(`n${i}_xfd`, 48));
    np.append(xf);
    const cv = el('div', 'grid g4'); cv.dataset.show = 'cv'; cv.style.marginTop = '8px';
    cv.append(select(`n${i}_cvs`), select(`n${i}_cvn`), select(`n${i}_cvm`), tag(select(`n${i}_cvl`), 'vca'),
      knob(`n${i}_cvd`, 48), knob(`n${i}_cvo`, 48), knob(`n${i}_cvp`, 48), tag(knob(`n${i}_cvk`, 48), 'ota'), tag(knob(`n${i}_cvb`, 48), 'fq'));
    np.append(cv);
    const help = el('p', 'note'); np.append(help);
    pnls.append(np);
    const vis = () => {
      const law = S.values[`n${i}_law`] | 0, st = S.values[`n${i}_stage`] | 0;
      const show = { xf: law === 1, cv: law >= 2, vca: law === 2, ota: law === 3, fq: law === 4, xfm: st === 7 };
      np.querySelectorAll('[data-show]').forEach(e => e.classList.toggle('hidden', !show[e.dataset.show]));
      help.textContent = [
        'Matrix: the node sums its row of the cell grid.',
        'Crossfader: one knob blends between nodes A and B. The taper decides whether loop gain is conserved (Linear) or not.',
        'VCA: a clean gain set by the CV. An envelope-driven VCA cannot start itself, so OFFSET alone has to carry it over the edge.',
        'OTA: the control sets gain and drives the signal through a tanh at once, so more gain also means more distortion.',
        '4-Quadrant: a multiplier. OFFSET 0 ring-modulates (feed it the input via EXT IN); above ~0.3 enough carrier survives to self-oscillate.'][law] +
        (st === 7 ? ' Transformer: low frequencies saturate first, because flux is the integral of voltage.' : '') +
        ' EXT IN feeds the mic or file into this node.';
    };
    onChange(`n${i}_law`, vis); onChange(`n${i}_stage`, vis); vis();
    nodeLeds.push(led);
    const nm = el('div', 'nm eng'); const c = el('canvas'); c.width = 100 * DPR; c.height = 6 * DPR; nodeMeterCv.push(c);
    nm.append(el('span', null, 'N' + (i + 1)), c); $('#nodeMeters').append(nm);
  }
  showNode(0);
}

// ------------------------------------------------------------ patchbay
{
  const rows = $('#patchRows');
  const pnl = rows.parentElement; panelDecor(pnl, 'patch');
  for (let k = 0; k < 12; k++) {
    const r = el('div', 'prow');
    r.append(el('span', 'num', String(k + 1).padStart(2, '0')));
    const a = select(`k${k}_src`, ''), b = select(`k${k}_dst`, '');
    const tr = el('canvas', 'trace'); tr.width = 34 * DPR; tr.height = 16 * DPR;
    r.append(a, tr, b, knob(`k${k}_ctrim`, 34, { noLabel: true }), toggle(`k${k}_inv`, 'INV', 'a'));
    rows.append(r);
    const draw = () => {
      const g = tr.getContext('2d'); g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, 34, 16);
      const lit = (S.values[`k${k}_src`] | 0) > 0 && (S.values[`k${k}_dst`] | 0) > 0;
      const y1 = 4 + jitter('tr' + k, 1) * 1.5, y2 = 12 + jitter('tr' + k, 2) * 1.5;
      const path = () => { g.beginPath(); g.moveTo(3, y1); g.lineTo(12, y1); g.lineTo(12 + (y2 - y1), y2); g.lineTo(31, y2); };
      if (lit) { g.strokeStyle = 'rgba(255,170,80,.18)'; g.lineWidth = 5; path(); g.stroke(); }
      // straight runs joined by 45-degree elbows, never a free diagonal
      g.strokeStyle = lit ? '#e0913f' : '#5a3f20'; g.lineWidth = 2; g.lineJoin = 'miter'; path(); g.stroke();
      [[3, y1], [31, y2]].forEach(([x, y]) => { g.fillStyle = lit ? '#e0913f' : '#5a3f20'; g.beginPath(); g.arc(x, y, 2.6, 0, 7); g.fill();
        g.fillStyle = '#0c0a00'; g.beginPath(); g.arc(x, y, 1, 0, 7); g.fill(); });
    };
    onChange(`k${k}_src`, draw); onChange(`k${k}_dst`, draw); draw();
  }
}

// ------------------------------------------------------------ play: XY, morph, mutate
const knobParams = P.filter(p => p.type === 'knob');
{
  const groups = {};
  knobParams.forEach(p => { (groups[p.group] = groups[p.group] || []).push(p); });
  const names = { global: 'Global', mxmaster: 'Matrix', cells: 'Cell gains', delays: 'Cell delays', master: 'Board master', fx: 'FX', patch: 'Cable trims', web: 'Input', st0: 'Ch 9|10', st1: 'Ch 11|12' };
  for (const sel of [$('#xyX'), $('#xyY')]) {
    Object.keys(groups).forEach(g => { const og = document.createElement('optgroup');
      og.label = names[g] || g.replace('ch', 'Channel ').replace('st', 'Ch ').replace('node', 'Node ');
      groups[g].forEach(p => { const o = el('option', null, p.label); o.value = p.id; og.append(o); }); sel.append(og); });
  }
  $('#xyX').value = S.xyX; $('#xyY').value = S.xyY;
  $('#xyX').addEventListener('change', () => { S.xyX = $('#xyX').value; save(); drawXY(); });
  $('#xyY').addEventListener('change', () => { S.xyY = $('#xyY').value; save(); drawXY(); });
  const xy = $('#xy'); let down = false;
  const move = (e) => { const r = xy.getBoundingClientRect(); const nx = clamp((e.clientX - r.left) / r.width, 0, 1), ny = clamp(1 - (e.clientY - r.top) / r.height, 0, 1);
    setValue(S.xyX, fromNorm(pd(S.xyX), nx)); setValue(S.xyY, fromNorm(pd(S.xyY), ny)); drawXY(true);
    readout(pd(S.xyX).short + ' ' + fmt(pd(S.xyX), S.values[S.xyX]) + '  /  ' + pd(S.xyY).short + ' ' + fmt(pd(S.xyY), S.values[S.xyY])); };
  xy.addEventListener('pointerdown', (e) => { xy.setPointerCapture(e.pointerId); down = true; move(e); });
  xy.addEventListener('pointermove', (e) => { if (down) move(e); });
  xy.addEventListener('pointerup', () => { down = false; drawXY(); }); xy.addEventListener('pointercancel', () => { down = false; });
  $('#excite2').addEventListener('click', excite); $('#panic2').addEventListener('click', panic);

  const mp = { id: 'morph', label: 'Morph A > B', short: 'MORPH', min: 0, max: 1, def: 0, skew: 1, type: 'knob', unit: '' };
  const mk = knobWidget(mp, () => S.morph, (v) => { S.morph = v; applyMorph(); save(); }, 84);
  $('#morphKnob').append(mk);
  $('#snapA').addEventListener('click', () => { S.snapA = Object.assign({}, S.values); save(); readout('A stored'); });
  $('#snapB').addEventListener('click', () => { S.snapB = Object.assign({}, S.values); save(); readout('B stored'); });
  const ap = { id: 'mutamt', label: 'Mutate amount', short: 'AMOUNT', min: 0, max: 1, def: 0.15, skew: 1, type: 'knob', unit: '' };
  $('#mutateKnob').append(knobWidget(ap, () => S.mutAmt, (v) => { S.mutAmt = v; save(); }, 64));
  let undoStack = [];
  $('#mutate').addEventListener('click', () => {
    undoStack.push(Object.assign({}, S.values)); if (undoStack.length > 20) undoStack.shift();
    const skip = { outTrim: 1, ceiling: 1, inGain: 1, noise: 1 };
    const nv = Object.assign({}, S.values);
    knobParams.forEach(p => { if (skip[p.id] || p.group === 'patch') return;
      const n = toNorm(p, nv[p.id]) + (Math.random() * 2 - 1) * S.mutAmt * Math.random(); nv[p.id] = fromNorm(p, clamp(n, 0, 1)); });
    setAll(nv); readout('MUTATED ' + Math.round(S.mutAmt * 100) + '%');
  });
  $('#undo').addEventListener('click', () => { const v = undoStack.pop(); if (v) { setAll(v); readout('UNDO'); } else readout('Nothing to undo'); });
}
function applyMorph() {
  if (!S.snapA || !S.snapB) { readout('Store A and B first'); return; }
  const t = S.morph, nv = {};
  P.forEach(p => { const a = S.snapA[p.id], b = S.snapB[p.id]; if (a === undefined || b === undefined) return;
    nv[p.id] = p.type === 'knob' ? fromNorm(p, toNorm(p, a) + (toNorm(p, b) - toNorm(p, a)) * t) : (t < 0.5 ? a : b); });
  Object.keys(nv).forEach(id => setValue(id, nv[id], true)); save();
}
function drawXY(active) {
  const xy = $('#xy'); const w = xy.clientWidth; if (!w) return;
  if (xy.width !== w * DPR) { xy.width = w * DPR; xy.height = w * DPR; }
  const g = xy.getContext('2d'); g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, w, w);
  g.strokeStyle = '#1f1a0e'; g.lineWidth = 1;
  for (let i = 1; i < 8; i++) { const q = Math.round(w * i / 8) + 0.5; g.beginPath(); g.moveTo(q, 0); g.lineTo(q, w); g.moveTo(0, q); g.lineTo(w, q); g.stroke(); }
  const x = toNorm(pd(S.xyX), S.values[S.xyX]) * w, y = (1 - toNorm(pd(S.xyY), S.values[S.xyY])) * w;
  g.strokeStyle = 'rgba(201,255,156,.25)'; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, w); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
  g.fillStyle = 'rgba(201,255,156,.25)'; g.beginPath(); g.arc(x, y, active ? 22 : 14, 0, 7); g.fill();
  g.fillStyle = '#e6ffc8'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill();
  g.fillStyle = '#8a8070'; g.font = '9px JBM'; g.fillText(pd(S.xyX).label.toUpperCase() + ' >', 8, w - 8);
  g.save(); g.translate(14, w - 30); g.rotate(-Math.PI / 2); g.fillText(pd(S.xyY).label.toUpperCase() + ' >', 0, 0); g.restore();
}
window.addEventListener('resize', () => drawXY());

// ------------------------------------------------------------ presets
// Diffs from the plugin's init state (which is silent: nothing patched, all faders down)
const FACTORY = {
  'Starter': STARTER,
  'Init (plugin default, silent)': {},
  'Classic NIM': { matrixMix: 0, b0_level: 0.7, b0_gain: 26, b0_mid: 6, b0_lo: -4, b0_aux1: 0.6, k0_src: 1, k0_dst: 1, k1_src: 5, k1_dst: 2,
    b1_level: 0.65, b1_gain: 18, b1_hi: -8, b1_pan: 0.5, b0_pan: -0.5, b0_aux2: 0.4, fxLevel: 0.6, fxReturn: 0.4, fxPreset: 4 },
  'Ring of Four': { matrixMix: 1, c0_1: 1.05, c1_2: 1.05, c2_3: 1.05, c3_0: 1.05, n2_tap: 0.8, n3_tap: 0.8 },
  'Crossfade Drift': { matrixMix: 1, c0_1: 0.9, c1_2: 0.9, c2_3: 0.9, c3_0: 0.9, n0_law: 1, n1_law: 1, n2_law: 1, n3_law: 1,
    n0_xft: 1, n1_xft: 2, n2_xft: 1, n0_xfp: 0.3, n2_xfp: 0.7, n1_stage: 7, n0_xfa: 3, n1_xfa: 0, n2_xfa: 1, n3_xfa: 2, n2_tap: 0.7, n3_tap: 0.7 },
  'Tape Resonator': { matrixMix: 1, c0_1: 1.1, c1_2: 1.1, c2_3: 1.1, c3_0: 1.1, dl0_1: 2.1, dl1_2: 3.4, dl2_3: 1.3, dl3_0: 5.5, c0_2: 0.3, dl0_2: 8, n0_sag: 0.6, n2_tap: 0.6 },
  'Slow Bloom': { matrixMix: 0.7, b0_level: 0.6, k0_src: 1, k0_dst: 1, c0_1: 1.1, c1_2: 1.1, c2_3: 1.1, c3_0: 1.1, dl0_1: 180, dl1_2: 260, dl2_3: 120, dl3_0: 400,
    fxPreset: 7, fxVariable: 0.8, b0_aux2: 0.5, fxLevel: 0.7, fxReturn: 0.5, k1_src: 12, k1_dst: 16, k1_ctrim: 0.4 },
  'Ring Mod the Room': { matrixMix: 1, c1_3: 1.25, c3_1: 1.25, n1_stage: 1, n3_stage: 3, n2_ext: 1.5, n2_drive: 1, n2_stage: 0,
    n0_law: 4, n0_cvs: 2, n0_cvn: 1, n0_cvm: 1, n0_cvo: 0, n0_cvd: 1.6, n0_stage: 0, n0_tap: 1, n1_tap: 0.15, n2_tap: 0, n3_tap: 0.1, inGain: 6 },
  'Transformer Grind': { matrixMix: 1, c0_1: 1.2, c1_2: 1.2, c2_3: 1.2, c3_0: 1.2, n0_stage: 7, n1_stage: 6, n2_stage: 7, n3_stage: 1,
    n0_xsat: 0.6, n2_xsat: 0.45, n0_xhys: 0.7, n0_sag: 0.5, n2_sag: 0.5, n0_drive: 3, n2_drive: 2.5 },
  'VCA Breather': { matrixMix: 1, c0_1: 1, c1_2: 1, c2_3: 1, c3_0: 1, n0_law: 2, n1_law: 2, n2_law: 3, n0_cvd: -1.6, n1_cvd: 1.6, n0_cvp: 0.2, n1_cvp: 0.35, n2_cvk: 8,
    n0_cvs: 3, n1_cvs: 0, n2_cvs: 1, dl0_1: 30, dl1_2: 45 },
  'Everything Wired': { matrixMix: 0.5, b0_level: 0.7, k0_src: 1, k0_dst: 1, c0_1: 0.95, c1_2: 0.95, c2_3: 0.95, c3_0: 0.95,
    k1_src: 8, k1_dst: 2, b1_level: 0.6, b1_gain: 14, k2_src: 2, k2_dst: 15, k2_ctrim: 0.5, k3_src: 12, k3_dst: 18, k4_src: 9, k4_dst: 19,
    b1_aux2: 0.6, b0_aux2: 0.3, fxLevel: 0.7, fxPreset: 11, fxReturn: 0.5, b1_pan: 0.6 },
};
const UPRE = 'nimx.presets.v2';
const userPresets = () => { try { return JSON.parse(localStorage.getItem(UPRE) || '{}'); } catch (e) { return {}; } };
function fillPresets(sel) {
  const s = $('#presetSel'); s.innerHTML = '';
  const add = (label, names, pre) => { const og = document.createElement('optgroup'); og.label = label;
    names.forEach(n => { const o = el('option', null, n); o.value = pre + n; og.append(o); }); s.append(og); };
  add('Factory', Object.keys(FACTORY), 'f:');
  const u = Object.keys(userPresets()); if (u.length) add('Yours', u, 'u:');
  if (sel) s.value = sel;
}
fillPresets();
$('#presetLoad').addEventListener('click', () => {
  const v = $('#presetSel').value; if (!v) return;
  const isF = v.startsWith('f:');
  const vals = Object.assign(NIMX.defaults(), isF ? FACTORY[v.slice(2)] : userPresets()[v.slice(2)]);
  vals.quality = S.values.quality; vals.outTrim = S.values.outTrim; if (!isF || vals.inGain === 0) vals.inGain = S.values.inGain;
  setAll(vals);
  post({ type: 'panic' }); setTimeout(excite, 60);
  readout('Loaded ' + v.slice(2));
});
$('#presetSave').addEventListener('click', () => {
  const name = (prompt('Preset name') || '').trim().replace(/[^A-Za-z0-9 ._-]/g, ''); if (!name) return;
  const u = userPresets(); u[name] = Object.assign({}, S.values); localStorage.setItem(UPRE, JSON.stringify(u)); fillPresets('u:' + name); readout('Saved ' + name);
});
$('#presetDel').addEventListener('click', () => {
  const v = $('#presetSel').value; if (!v.startsWith('u:')) { readout('Factory presets stay'); return; }
  if (!confirm('Delete ' + v.slice(2) + '?')) return;
  const u = userPresets(); delete u[v.slice(2)]; localStorage.setItem(UPRE, JSON.stringify(u)); fillPresets();
});

// ------------------------------------------------------------ engine / input settings
{
  const ec = $('#engineCtls'); ec.append(select('quality'));
  panelDecor($('#engineCtls').parentElement, 'eng');
  $('#inGainCtl').append(knob('inGain', 56));
  panelDecor($('#inGainCtl').parentElement, 'in');
  panelDecor($('#takes').parentElement, 'takes');
  panelDecor($('#presetSel').closest('.panel'), 'pre');
  document.querySelectorAll('#pg-play .panel, #pg-matrix .panel').forEach((p, i) => panelDecor(p, 'pp' + i));
}
let micOn = false;
$('#micBtn').addEventListener('click', async () => {
  if (!ctx) return;
  if (!micOn) {
    try {
      try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch (e) {}
      micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 } });
      micSrc = ctx.createMediaStreamSource(micStream); micSrc.connect(node); micOn = true; post({ type: 'mic', on: true });
      if (!hasInputCable()) readout('Mic on - turn up EXT IN on a node to hear it'); else readout('Mic on');
    } catch (e) { alert('Mic unavailable: ' + e.message); }
  } else {
    micOn = false; post({ type: 'mic', on: false });
    if (micSrc) micSrc.disconnect(); if (micStream) micStream.getTracks().forEach(t => t.stop()); micSrc = micStream = null;
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
    readout('Mic off');
  }
  $('#micLed').className = 'led' + (micOn ? ' on-b' : '');
});
const hasInputCable = () => [0, 1, 2, 3].some(i => S.values[`n${i}_ext`] > 0.01);
let fileLoaded = false, filePlaying = false;
$('#fileBtn').addEventListener('click', () => $('#fileIn').click());
$('#fileIn').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f || !ctx) return;
  $('#fileName').textContent = 'Decoding ' + f.name + '...';
  try {
    const buf = await ctx.decodeAudioData(await f.arrayBuffer());
    const chans = []; for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) chans.push(buf.getChannelData(c).slice());
    post({ type: 'file', data: chans }); fileLoaded = true;
    $('#fileName').textContent = f.name + '  (' + buf.duration.toFixed(1) + ' s, loops)';
    if (!filePlaying) $('#filePlay').click();
  } catch (err) { $('#fileName').textContent = 'Could not decode that file.'; }
  e.target.value = '';
});
$('#filePlay').addEventListener('click', () => {
  if (!fileLoaded) { readout('Load a file first'); return; }
  filePlaying = !filePlaying; post({ type: 'filePlay', on: filePlaying, restart: filePlaying });
  $('#fileLed').className = 'led' + (filePlaying ? ' on-b' : '');
  if (filePlaying && !hasInputCable()) readout('Playing - turn up EXT IN on a node to hear it');
});
// screen wake lock
let wakeLock = null;
async function wakeOn() { try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch (e) {} }
const wakeLed = () => { $('#wakeLed').className = 'led' + (S.wake ? ' on-g' : ''); };
$('#wakeBtn').addEventListener('click', async () => { S.wake = !S.wake; save(); wakeLed(); if (S.wake) wakeOn(); else if (wakeLock) { wakeLock.release(); wakeLock = null; } });
wakeLed();

// ------------------------------------------------------------ recording (24-bit WAV)
let recording = false, recChunks = [], recFrames = 0, recStart = 0;
const takes = [];
$('#rec').addEventListener('click', () => { if (!ctx || !powered) { readout('Power on first'); return; } recording ? stopRec() : startRec(); });
function startRec() { recChunks = []; recFrames = 0; recStart = performance.now(); recording = true; post({ type: 'rec', on: true }); $('#recLed').className = 'led on-r'; $('#rec').classList.add('on'); }
function stopRec() { post({ type: 'rec', on: false }); recording = false; $('#recLed').className = 'led'; $('#rec').classList.remove('on'); }
function pushRec(l, r) { // float -> interleaved 24-bit little-endian, immediately (keeps memory to 6 bytes per frame)
  const n = l.length, b = new Uint8Array(n * 6);
  for (let i = 0, o = 0; i < n; i++) {
    let s = Math.round(clamp(l[i], -1, 1) * 8388607); b[o++] = s; b[o++] = s >> 8; b[o++] = s >> 16;
    s = Math.round(clamp(r[i], -1, 1) * 8388607); b[o++] = s; b[o++] = s >> 8; b[o++] = s >> 16;
  }
  recChunks.push(b); recFrames += n;
}
function finishRec() {
  const sr = ctx.sampleRate, bytes = recFrames * 6, h = new DataView(new ArrayBuffer(44));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); h.setUint32(4, 36 + bytes, true); w(8, 'WAVE'); w(12, 'fmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 2, true);
  h.setUint32(24, sr, true); h.setUint32(28, sr * 6, true); h.setUint16(32, 6, true); h.setUint16(34, 24, true); w(36, 'data'); h.setUint32(40, bytes, true);
  const blob = new Blob([h, ...recChunks], { type: 'audio/wav' });
  recChunks = [];
  const d = new Date(), z = (x) => String(x).padStart(2, '0');
  const name = `NIMatrix ${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}.wav`;
  takes.unshift({ name, blob, dur: recFrames / sr, url: URL.createObjectURL(blob) });
  renderTakes();
  readout('Take saved - see Setup');
}
let playingAudio = null;
function renderTakes() {
  const t = $('#takes'); t.innerHTML = '';
  if (!takes.length) { t.append(el('p', 'note', 'No recordings yet.')); return; }
  takes.forEach((k, i) => {
    const r = el('div', 'take');
    const nm = el('div', 'nm2', k.name.replace('NIMatrix ', '').replace('.wav', '') + '  ' + fmtTime(k.dur) + '  ' + (k.blob.size / 1048576).toFixed(1) + ' MB');
    const pl = el('button', 'eng', 'Play'), sh = el('button', 'eng', 'Save'), del = el('button', 'eng', 'X');
    pl.addEventListener('click', () => {
      if (playingAudio && playingAudio._i === i) { playingAudio.pause(); playingAudio = null; pl.textContent = 'Play'; return; }
      if (playingAudio) playingAudio.pause();
      playingAudio = new Audio(k.url); playingAudio._i = i; playingAudio.play(); pl.textContent = 'Stop';
      playingAudio.onended = () => { pl.textContent = 'Play'; playingAudio = null; };
    });
    sh.addEventListener('click', async () => {
      const file = new File([k.blob], k.name, { type: 'audio/wav' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
      const a = el('a'); a.href = k.url; a.download = k.name; document.body.append(a); a.click(); a.remove();
    });
    del.addEventListener('click', () => { if (!confirm('Delete this take?')) return; URL.revokeObjectURL(k.url); takes.splice(i, 1); renderTakes(); });
    r.append(nm, pl, sh, del); t.append(r);
  });
  t.append(el('p', 'note', 'Takes live in this tab only. Save each one (Files, AirDrop, Voice Memos) before closing the app.'));
}
const fmtTime = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

// ------------------------------------------------------------ meters
let M = null;
function onEngineMsg(ev) {
  const m = ev.data;
  if (m.type === 'meters') M = m;
  else if (m.type === 'rec') pushRec(m.l, m.r);
  else if (m.type === 'recDone') finishRec();
  else if (m.type === 'error') alert('Engine failed to load: ' + m.message);
}
const rhoCv = $('#rhoCv');
function bar(cv, v, max, color) {
  const w = cv.clientWidth, h = cv.clientHeight; if (!w) return;
  if (cv.width !== w * DPR) { cv.width = w * DPR; cv.height = h * DPR; }
  const g = cv.getContext('2d'); g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, w, h);
  const segs = 16, sw = w / segs;
  for (let i = 0; i < segs; i++) {
    const th = (i + 1) / segs * max; const on = v >= th - max / segs / 2;
    const c = i >= segs - 2 ? '255,75,58' : i >= segs - 5 ? '255,176,46' : color;
    g.fillStyle = `rgba(${c},${on ? 1 : 0.12})`; g.fillRect(i * sw + 0.5, 0, sw - 1.5, h);
  }
}
function drawRho(rho) { // 24-segment LED bargraph, unity at the middle
  const w = rhoCv.clientWidth, h = rhoCv.clientHeight; if (!w) return;
  if (rhoCv.width !== w * DPR) { rhoCv.width = w * DPR; rhoCv.height = h * DPR; }
  const g = rhoCv.getContext('2d'); g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, w, h);
  const segs = 24, sw = w / segs;
  for (let i = 0; i < segs; i++) {
    const th = (i + 1) / 12;
    const c = th <= 0.97 ? '61,255,122' : th <= 1.09 ? '255,176,46' : '255,75,58';
    const on = rho >= th - 1 / 24;
    g.fillStyle = `rgba(${c},${on ? 1 : 0.13})`; g.fillRect(i * sw + 0.5, 3, sw - 2, h - 6);
  }
  g.fillStyle = '#d4cab2'; g.fillRect(Math.round(w / 2) - 0.5, 0, 1, h); // unity marker
}
function frame() {
  if (M) {
    drawRho(Math.min(M.rho, 2.1));
    $('#rhoVal').textContent = M.rho > 9.99 ? '>9.99' : M.rho.toFixed(3);
    $('#rhoVal').style.color = M.rho < 0.97 ? 'var(--led-g)' : M.rho < 1.09 ? 'var(--amber)' : 'var(--red)';
    const flags = [];
    if (M.delay) flags.push('SAFETY BOUND ONLY - delays in the loop'); else if (M.approx) flags.push('APPROX - audio-rate CV in use');
    if (S.values.safetyMode === 0 && M.gain < 0.995) flags.push('TAME x' + M.gain.toFixed(2));
    $('#rhoFlag').textContent = flags.join('  /  ');

    bar($('#mIN'), M.inp, 1, '58,166,255'); bar($('#mOUT'), M.out, 1, '61,255,122');
    M.node.forEach((v, i) => { bar(nodeMeterCv[i], v, 1, '61,255,122');
      nodeLeds[i].className = 'led' + (M.duck[i] ? ' on-a' : v > 0.02 ? ' on-g' : ''); });
    const cpu = M.cpu * 100;
    $('#cpuVal').textContent = cpu.toFixed(0) + '% of the audio deadline at ' + M.N + 'x';
    $('#cpuLed').className = 'led ' + (cpu > 80 ? 'on-r' : cpu > 55 ? 'on-a' : 'on-g');
    M = null;
  }
  if (recording) $('#recTime').textContent = fmtTime((performance.now() - recStart) / 1000);
  else if (!takes.length) $('#recTime').textContent = '--:--';
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
renderTakes();

// ------------------------------------------------------------ offline
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
})();
