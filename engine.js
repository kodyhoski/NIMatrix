// NIMatrix Web - AudioWorklet host for nimatrix.wasm (the plugin's own DSP,
// compiled to WebAssembly). Also loads in Node for the offline tests.
'use strict';

const BLOCK = 128;

class NIMXWasm {
  constructor(wasmBytes, rate, params) {
    const mod = wasmBytes instanceof WebAssembly.Module ? wasmBytes : new WebAssembly.Module(wasmBytes);
    const stub = () => 0;
    this.inst = new WebAssembly.Instance(mod, { wasi_snapshot_preview1: { fd_close: stub, fd_seek: stub, fd_write: stub, proc_exit: stub } });
    const x = this.x = this.inst.exports;
    if (x._initialize) x._initialize();
    this.rate = rate;
    this.params = params;
    this.idx = {}; params.forEach((p, i) => { this.idx[p.id] = i; });
    this.count = x.nimx_param_count();
    if (this.count !== params.length) throw new Error('parameter table mismatch: wasm ' + this.count + ' vs js ' + params.length);
    this.os = 0;
    this.bind();
    params.forEach((p, i) => { this.pv[i] = p.def; });
    this.setQuality(this.pv[this.idx.quality] | 0);
    this.inGain = 1;
  }
  bind() { // views must be re-made if memory grows
    const x = this.x, buf = x.memory.buffer;
    this.mem = buf;
    this.pv = new Float32Array(buf, x.nimx_param_ptr(), this.count);
    this.inL = new Float32Array(buf, x.nimx_in_ptr(), BLOCK); this.inR = new Float32Array(buf, x.nimx_in_ptr() + BLOCK * 4, BLOCK);
    this.outL = new Float32Array(buf, x.nimx_out_ptr(), BLOCK); this.outR = new Float32Array(buf, x.nimx_out_ptr() + BLOCK * 4, BLOCK);
    this.meters = new Float32Array(buf, x.nimx_meter_ptr(), 16);
  }
  check() { if (this.x.memory.buffer !== this.mem) this.bind(); }
  setQuality(q) {
    const os = [1, 2, 4, 8][q | 0] || 8;
    if (os === this.os) return;
    this.os = os; this.x.nimx_init(this.rate, os); this.check();
  }
  set(id, v) {
    const i = this.idx[id]; if (i === undefined) return;
    this.check(); this.pv[i] = v;
    if (id === 'quality') this.setQuality(v);
    else if (id === 'inGain') this.inGain = Math.pow(10, v / 20);
    else this.x.nimx_params_changed();
  }
  setMany(o) { for (const k in o) this.set(k, o[k]); }
  excite() { this.x.nimx_excite(); }
  panic() { this.x.nimx_panic(); }
  // inL/inR may be null; outL/outR length n <= 128
  process(inL, inR, outL, outR, n) {
    this.check();
    const g = this.inGain;
    for (let i = 0; i < n; i++) { this.inL[i] = inL ? inL[i] * g : 0; this.inR[i] = inR ? inR[i] * g : (inL ? inL[i] * g : 0); }
    this.x.nimx_process(n);
    this.check();
    outL.set(this.outL.subarray(0, n)); outR.set(this.outR.subarray(0, n));
  }
}

if (typeof registerProcessor === 'function') {
  class NIMXProcessor extends AudioWorkletProcessor {
    constructor(opts) {
      super();
      const o = opts.processorOptions || {};
      this.ok = false;
      try {
        this.e = new NIMXWasm(o.wasm, sampleRate, o.params);
        if (o.values) this.e.setMany(o.values);
        this.ok = true;
      } catch (err) { this.port.postMessage({ type: 'error', message: String(err && err.message || err) }); }
      this.rec = false; this.recBufL = new Float32Array(16384); this.recBufR = new Float32Array(16384); this.recN = 0;
      this.meterCount = 0; this.cpuAcc = 0; this.cpuBlocks = 0; this.peakO = 0; this.peakI = 0;
      this.file = null; this.filePos = 0; this.filePlay = false; this.mic = 1;
      this.tmpL = new Float32Array(BLOCK); this.tmpR = new Float32Array(BLOCK);
      this.now = (typeof performance !== 'undefined' && performance.now) ? () => performance.now() : () => Date.now();
      this.port.onmessage = (ev) => {
        const m = ev.data; if (!this.ok) return;
        switch (m.type) {
          case 'set': this.e.set(m.id, m.v); break;
          case 'setMany': this.e.setMany(m.values); break;
          case 'excite': this.e.excite(); break;
          case 'panic': this.e.panic(); break;
          case 'rec': if (m.on) { this.rec = true; this.recN = 0; } else { this.flushRec(); this.rec = false; this.port.postMessage({ type: 'recDone' }); } break;
          case 'file': this.file = m.data; this.filePos = 0; break;
          case 'filePlay': this.filePlay = !!m.on; if (m.restart) this.filePos = 0; break;
          case 'mic': this.mic = m.on ? 1 : 0; break;
        }
      };
    }
    flushRec() {
      if (this.recN === 0) return;
      const l = this.recBufL.slice(0, this.recN), r = this.recBufR.slice(0, this.recN);
      this.port.postMessage({ type: 'rec', l, r }, [l.buffer, r.buffer]);
      this.recN = 0;
    }
    process(inputs, outputs) {
      const out = outputs[0], oL = out[0], oR = out[1] || out[0], n = oL.length;
      if (!this.ok) { oL.fill(0); oR.fill(0); return true; }
      const t0 = this.now();
      // input: mic (if on) + looping file
      const inp = inputs[0] || [], il = inp[0], ir = inp[1] || inp[0];
      const L = this.tmpL, R = this.tmpR;
      let pkI = 0;
      for (let i = 0; i < n; i++) {
        let l = il ? il[i] * this.mic : 0, r = ir ? ir[i] * this.mic : 0;
        if (this.file && this.filePlay) {
          const fl = this.file[0], fr = this.file[1] || fl;
          l += fl[this.filePos]; r += fr[this.filePos];
          if (++this.filePos >= fl.length) this.filePos = 0;
        }
        L[i] = l; R[i] = r;
        const a = Math.max(Math.abs(l), Math.abs(r)); if (a > pkI) pkI = a;
      }
      this.e.process(L, R, oL, oR, n);
      let pkO = 0; for (let i = 0; i < n; i++) { const a = Math.max(Math.abs(oL[i]), Math.abs(oR[i])); if (a > pkO) pkO = a; }
      this.peakO = Math.max(this.peakO, pkO); this.peakI = Math.max(this.peakI, pkI * this.e.inGain);
      if (this.rec) {
        if (this.recN + n > this.recBufL.length) this.flushRec();
        this.recBufL.set(oL, this.recN); this.recBufR.set(oR, this.recN); this.recN += n;
      }
      this.cpuAcc += this.now() - t0; this.cpuBlocks++;
      if (++this.meterCount >= 16) {
        const m = this.e.meters;
        const budget = this.cpuBlocks * n / sampleRate * 1000;
        this.port.postMessage({ type: 'meters', rho: m[0], approx: m[1] > 0.5, delay: m[2] > 0.5, gain: m[3],
          node: [m[4], m[5], m[6], m[7]], duck: [m[8] > 0.5, m[9] > 0.5, m[10] > 0.5, m[11] > 0.5],
          out: this.peakO, inp: this.peakI, cpu: this.cpuAcc / budget, N: this.e.os });
        this.peakO = 0; this.peakI = 0; this.meterCount = 0;
        if (this.cpuBlocks > 200) { this.cpuAcc *= 0.5; this.cpuBlocks *= 0.5; }
      }
      return true;
    }
  }
  registerProcessor('nimx', NIMXProcessor);
}
if (typeof module !== 'undefined' && module.exports) module.exports = { NIMXWasm };
