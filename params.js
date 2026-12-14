// NIMatrix Web - parameter table, mirroring NIMatrixAudioProcessor::createLayout()
// (same IDs, ranges, skews and defaults as the plugin), plus two web-only entries:
// 'quality' (oversampling) and 'inGain'. The C++ wrapper indexes parameters in
// THIS order - tools/gen_params.js generates web/params_gen.h from this file.
(function (root) {
  const P = [];
  function add(id, label, min, max, def, o) {
    o = o || {};
    P.push({ id, label, min, max, def, type: o.type || 'knob', choices: o.choices || null,
             skew: o.skew || 1, unit: o.unit || '', group: o.group || '', short: o.short || label, fmt: o.fmt || '' });
  }
  const knob = (id, label, min, max, def, o) => add(id, label, min, max, def, o);
  const tog = (id, label, def, o) => add(id, label, 0, 1, def, Object.assign({ type: 'toggle' }, o));
  const ch = (id, label, choices, def, o) => add(id, label, 0, choices.length - 1, def, Object.assign({ type: 'choice', choices }, o));

  const NODE_NAMES = ['Node 1', 'Node 2', 'Node 3', 'Node 4'];
  const LAWS = ['Matrix', 'Crossfader', 'VCA', 'OTA', '4-Quadrant'];
  const STAGES = ['Clean', 'Soft Clip', 'Op-Amp', 'Diode', 'FET', 'Transistor', 'Tube', 'Transformer'];
  const TAPERS = ['Linear', 'Const Power', 'Reinforce', 'Notch'];
  const FX = ['1 Flanger', '2 Chorus', '3 Delay-M', '4 Delay-PP', '5 RV Plate', '6 RV PPlate', '7 RV Room', '8 RV Hall',
              '9 RV Spring', '10 VocD', '11 RV+DelM', '12 RV+DelPP', '13 RV+Chorus', '14 RV+Flange', '15 RV+VocD', '16 Rotary'];
  const SOURCES = ['---', 'Main Out L', 'Main Out R', 'Ctrl Rm L', 'Ctrl Rm R', 'Aux Send 1', '2-Track Out L', '2-Track Out R',
                   'Node 1 Out', 'Node 2 Out', 'Node 3 Out', 'Node 4 Out', 'FX Out L', 'FX Out R'];
  const DESTS = ['---', 'Ch 1', 'Ch 2', 'Ch 3', 'Ch 4', 'Ch 5', 'Ch 6', 'Ch 7', 'Ch 8',
                 'Ch 9|10 L', 'Ch 9|10 R', 'Ch 11|12 L', 'Ch 11|12 R', '2-Track In L', '2-Track In R',
                 'Node 1 In', 'Node 2 In', 'Node 3 In', 'Node 4 In', 'FX In L', 'FX In R'];

  // ---- the matrix: cell (from -> to) and its delay
  for (let f = 0; f < 4; f++) for (let t = 0; t < 4; t++)
    knob(`c${f}_${t}`, `M ${f + 1} to ${t + 1}`, -1.5, 1.5, 0, { group: 'cells', short: `${f + 1}>${t + 1}` });
  for (let f = 0; f < 4; f++) for (let t = 0; t < 4; t++)
    knob(`dl${f}_${t}`, `D ${f + 1} to ${t + 1}`, 0, 1000, 0, { group: 'delays', short: `${f + 1}>${t + 1}`, unit: 'ms', skew: 0.22 });

  // ---- per node
  for (let i = 0; i < 4; i++) {
    const g = 'node' + (i + 1), N = `Node ${i + 1} `;
    ch(`n${i}_stage`, N + 'Stage', STAGES, 1, { group: g, short: 'STAGE' });
    knob(`n${i}_drive`, N + 'Drive', 0.1, 24, 1.4, { group: g, short: 'DRIVE', skew: 0.4, fmt: 'x' });
    knob(`n${i}_trim`, N + 'Trim', 0, 1, 0.9, { group: g, short: 'TRIM' });
    knob(`n${i}_sag`, N + 'Sag', 0, 1, 0, { group: g, short: 'SAG' });
    knob(`n${i}_ext`, N + 'Ext In', 0, 2, 0, { group: g, short: 'EXT IN' });
    knob(`n${i}_tap`, N + 'Out', 0, 1, i < 2 ? 1 : 0, { group: g, short: 'OUT' });
    knob(`n${i}_pan`, N + 'Pan', -1, 1, i % 2 === 0 ? -0.6 : 0.6, { group: g, short: 'PAN', fmt: 'pan' });
    ch(`n${i}_law`, N + 'Input Law', LAWS, 0, { group: g, short: 'LAW' });
    ch(`n${i}_xfa`, N + 'XF A', NODE_NAMES, i, { group: g, short: 'XF A' });
    ch(`n${i}_xfb`, N + 'XF B', NODE_NAMES, (i + 1) % 4, { group: g, short: 'XF B' });
    knob(`n${i}_xfp`, N + 'XF Position', 0, 1, 0.5, { group: g, short: 'FADER' });
    knob(`n${i}_xfd`, N + 'XF Depth', 0, 2, 1, { group: g, short: 'DEPTH' });
    ch(`n${i}_xft`, N + 'XF Taper', TAPERS, 0, { group: g, short: 'TAPER' });
    tog(`n${i}_xfi`, N + 'XF Invert B', 0, { group: g, short: 'INV B' });
    ch(`n${i}_cvs`, N + 'CV Signal', NODE_NAMES, (i + 3) % 4, { group: g, short: 'SIGNAL' });
    ch(`n${i}_cvn`, N + 'CV Control', NODE_NAMES, (i + 2) % 4, { group: g, short: 'CONTROL' });
    ch(`n${i}_cvm`, N + 'CV Mode', ['Envelope', 'Direct (ring mod)'], 0, { group: g, short: 'CV MODE' });
    ch(`n${i}_cvl`, N + 'VCA Law', ['Linear', 'Exponential'], 0, { group: g, short: 'VCA LAW' });
    knob(`n${i}_cvd`, N + 'CV Depth', -2, 2, 1, { group: g, short: 'CV DEPTH' });
    knob(`n${i}_cvo`, N + 'CV Offset', 0, 1.5, 1.1, { group: g, short: 'OFFSET' });
    knob(`n${i}_cvp`, N + 'CV Speed', 0, 1, 0.25, { group: g, short: 'SPEED' });
    knob(`n${i}_cvk`, N + 'OTA Drive', 0.1, 12, 2, { group: g, short: 'OTA DRV', skew: 0.5, fmt: 'x' });
    knob(`n${i}_cvb`, N + '4Q Bandwidth', 100, 20000, 4000, { group: g, short: 'BW', unit: 'Hz', skew: 0.3 });
    knob(`n${i}_xsat`, N + 'Core Size', 0.05, 1, 0.35, { group: g, short: 'CORE' });
    knob(`n${i}_xhys`, N + 'Hysteresis', 0, 1, 0.4, { group: g, short: 'HYST' });
  }

  // ---- board: mono channels 1-8
  for (let i = 0; i < 8; i++) {
    const g = 'ch' + (i + 1), N = `Ch ${i + 1} `;
    knob(`b${i}_gain`, N + 'Gain', 0, 60, 20, { group: g, short: 'GAIN', unit: 'dB' });
    tog(`b${i}_hpf`, N + 'HPF 75', 0, { group: g, short: 'HPF 75' });
    knob(`b${i}_hi`, N + 'HI', -15, 15, 0, { group: g, short: 'HI', unit: 'dB' });
    knob(`b${i}_mid`, N + 'MID', -15, 15, 0, { group: g, short: 'MID', unit: 'dB' });
    knob(`b${i}_lo`, N + 'LO', -15, 15, 0, { group: g, short: 'LO', unit: 'dB' });
    knob(`b${i}_aux1`, N + 'Aux 1', 0, 1, 0, { group: g, short: 'AUX 1', fmt: 'ten' });
    knob(`b${i}_aux2`, N + 'FX', 0, 1, 0, { group: g, short: 'FX', fmt: 'ten' });
    knob(`b${i}_pan`, N + 'Pan', -1, 1, 0, { group: g, short: 'PAN', fmt: 'pan' });
    knob(`b${i}_level`, N + 'Level', 0, 1, 0, { group: g, short: 'LEVEL', fmt: 'ten' });
  }
  for (let i = 0; i < 2; i++) {
    const t = i === 0 ? '9|10' : '11|12', g = 'st' + i, N = `Ch ${t} `;
    tog(`s${i}_pad`, N + '-10dB', 0, { group: g, short: '-10 dB' });
    knob(`s${i}_aux1`, N + 'Aux 1', 0, 1, 0, { group: g, short: 'AUX 1', fmt: 'ten' });
    knob(`s${i}_aux2`, N + 'FX', 0, 1, 0, { group: g, short: 'FX', fmt: 'ten' });
    knob(`s${i}_pan`, N + 'Bal', -1, 1, 0, { group: g, short: 'BAL', fmt: 'pan' });
    knob(`s${i}_level`, N + 'Level', 0, 1, 0, { group: g, short: 'LEVEL', fmt: 'ten' });
  }
  // ---- patch cables
  for (let i = 0; i < 12; i++) {
    const g = 'patch', N = `Cable ${i + 1} `;
    ch(`k${i}_src`, N + 'From', SOURCES, 0, { group: g, short: 'FROM' });
    ch(`k${i}_dst`, N + 'To', DESTS, 0, { group: g, short: 'TO' });
    knob(`k${i}_ctrim`, N + 'Trim', 0, 1.5, 1, { group: g, short: 'TRIM' });
    tog(`k${i}_inv`, N + 'Invert', 0, { group: g, short: 'INV' });
  }
  // ---- board master + FX
  knob('mainMix', 'Main Mix', 0, 1, 0.7, { group: 'master', short: 'MAIN MIX', fmt: 'ten' });
  knob('ctrlRm', 'Ctrl Rm | Phones', 0, 1, 0.7, { group: 'master', short: 'CTRL RM', fmt: 'ten' });
  knob('auxToCtrlRm', 'Aux to Ctrl Rm', 0, 1, 0, { group: 'master', short: 'AUX>CR', fmt: 'ten' });
  tog('aux1Pre', 'Aux 1 Pre', 0, { group: 'master', short: 'AUX 1 PRE' });
  tog('twoTrackToMix', '2-Track To Mix', 0, { group: 'master', short: '2-TRK>MIX' });
  ch('mainsHz', 'Mains', ['50 Hz', '60 Hz'], 1, { group: 'master', short: 'MAINS' });
  ch('fxPreset', 'FX Preset', FX, 4, { group: 'fx', short: 'PRESET' });
  knob('fxVariable', 'FX Variable', 0, 1, 0.5, { group: 'fx', short: 'VARIABLE' });
  knob('fxTapMs', 'FX Tap', 10, 1500, 375, { group: 'fx', short: 'TAP', unit: 'ms' });
  knob('fxLevel', 'FX Level', 0, 1, 0, { group: 'fx', short: 'FX LEVEL', fmt: 'ten' });
  knob('fxReturn', 'FX Return', 0, 1, 0, { group: 'fx', short: 'RETURN', fmt: 'ten' });
  // ---- master
  knob('matrixMix', 'Board / Matrix', 0, 1, 0.35, { group: 'global', short: 'BRD/MTX', fmt: 'mix' });
  ch('safetyMode', 'Safety', ['Tame', 'Free', 'Reckless'], 1, { group: 'mxmaster', short: 'SAFETY' });
  knob('rhoTarget', 'Rho Target', 0.5, 2, 1.15, { group: 'mxmaster', short: 'TARGET' });
  knob('noise', 'Noise Floor', 0, 1, 1, { group: 'mxmaster', short: 'NOISE' });
  knob('ceiling', 'Ceiling', -24, 0, -3, { group: 'global', short: 'CEILING', unit: 'dB' });
  knob('outTrim', 'Output', 0, 1, 0.8, { group: 'global', short: 'OUTPUT' });
  // ---- web only
  ch('quality', 'Oversampling', ['1x', '2x', '4x', '8x'], 2, { group: 'web', short: 'OS' });
  knob('inGain', 'Input Gain', -20, 30, 0, { group: 'web', short: 'IN GAIN', unit: 'dB' });

  const NIMX = { PARAMS: P, LAWS, STAGES, TAPERS, FX, SOURCES, DESTS, NODE_NAMES };
  NIMX.index = {}; P.forEach((p, i) => { NIMX.index[p.id] = i; });
  NIMX.defaults = () => { const o = {}; P.forEach(p => { o[p.id] = p.def; }); return o; };
  root.NIMX = NIMX;
  if (typeof module !== 'undefined' && module.exports) module.exports = NIMX;
})(typeof globalThis !== 'undefined' ? globalThis : this);
