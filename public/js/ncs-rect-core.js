/* NCS rectangular engine, unchanged from NCS App shared/rect-core.js */
// NCS rectangular (splitter) attenuators: selection, performance, weight and cost-plus price.
// Shared by the customer configurator, the CPQ and the CPQ Worker. Exposes window.NCSRect.
// Data: window.NCS_RECT (tools/build-rect-data.ps1, from SILENCER 5.12 + BILL OF MATERIALS). The public data has no
// cost tables; cost/price functions are only usable with the internal data (CPQ / Worker).
(function () {
  const MODULES = [250, 275, 300, 325, 350, 375, 400];
  const LENGTHS = [600, 900, 1200, 1500, 1800, 2100, 2400, 2700, 3000, 3300, 3600];
  const SERIES = {
    NCS: { name: 'Square-edged splitters', short: 'Square', prefix: { fibre: 'NCS', polyester: 'NSP', melinex: 'NSM' } },
    NCT: { name: 'Tapered splitters (lower pressure drop)', short: 'Tapered', prefix: { fibre: 'NCT', polyester: 'NTP', melinex: 'NTM' } },
  };
  const INFILLS = { fibre: 'Fibreglass', polyester: 'Polyester', melinex: 'Fibreglass in Melinex' };
  // casing material; the BILL OF MATERIALS tables are galvanised only, so the others are costed by hand / on request
  const MATERIALS = { galv: 'Galvanised steel', ss304: 'Stainless steel 304', ss316: 'Stainless steel 316', al: 'Aluminium' };
  const CONDITIONS = { DD: 'Ducted in / ducted out', PD: 'Free inlet / ducted outlet', DP: 'Ducted inlet / free outlet', PP: 'Free inlet / free outlet' };
  const SPLITTER = 200;            // splitter thickness (mm): module = splitter + airway
  const TAIL = 300;                // tapered tail length shown on NCT splitters (mm)
  const NOSE_CHAMFER = 50;         // (legacy setting, no longer drawn: the nose follows BUILD.nose)
  const LIMITS = { vAir: 40, dp: 1000 };   // beyond these a unit is not priced online: engineering check
  const RHO20 = 348 / (20 + 273);  // air density at 20 °C, as SILENCER
  // Construction as the NCS SolidWorks assembly G:\Manufacturing\Shop Drawings\Rectangular square\Silencer.SLDASM
  // (and its "NCS Type" drawing set). Axial positions a are mm from the INLET end of the casing.
  const BUILD = {
    caseT: 1.15, frameT: 1, perfT: 0.75, r: 1, k: 0.5,       // case 1.15 PGI; splitter frame / nose 1.0 PGI (R1, K 0.5); perf 0.75 PGI
    inset: 40,                                               // splitter (nose front, infill, trays) ends 40 inside each casing end
    leg: 25,                                                 // tray / channel legs and nose lips
    trayFront: 79.15,                                        // trays run from a = 79.15 to L − 40 (length L − 119.15)
    // bull nose (full splitter, plan, s across the 200 splitter): front 114.38 wide at a = 40, facets 35 @ 60° and 25 @ 30°,
    // lips 25 long riveted over the trays (a 79.15 … 104.15); half splitter: 25 return to the wall, 56.19 front, same facets
    nose: { full: [[104.15, -100], [79.15, -100], [57.5, -87.5], [40, -57.1891], [40, 57.1891], [57.5, 87.5], [79.15, 100], [104.15, 100]],
      half: [[65, 49], [40, 49], [40, -7.1891], [57.5, -37.5], [79.15, -50], [104.15, -50]] },
    channelFront: 80.15, channelPitch: 600, channelRearGap: 66,  // vertical channels: behind the nose, then 600 c/c, end channel at L − 66 (25 deep)
    channelW: { full: 196.5, half: 97.25 }, channelShort: 5,      // channel H − 5
    perf: { from: 83.8, short: 128.45, hShort: 7 },               // perf L − 128.45 × H − 7 (from a = 83.8), inside the tray walls
    // Mez flange profile (a into the duct from the casing end, b out from the casing's inside face), 1.0 thick, rails W − 24 / H − 24
    mez: [[31, 0], [30, -1], [27, -1], [26, 0], [0, 0], [0, 30], [9, 30], [9, 26], [5, 26], [5, 12], [14, 3], [25, 3], [27, 5]], mezT: 1, mezCut: 24,
    mezCorner: [[0, 0], [12, 0], [12, 2], [76, 2], [76, 18], [66, 28], [12, 28], [12, 30], [-25, 30], [-30, 25], [-30, -12], [-28, -12], [-28, -66], [-18, -76], [-2, -76], [-2, -12], [0, -12]], mezCornerT: 3,
    angle: { from: 150, size: 50, t: 5, gap: 3 },                 // optional structural flange: 50x50x5 angle frame, 150 from each end
  };
  // vertical channels of a splitter (front, 600 c/c stiffeners, end channel): axial start of each 25-deep channel;
  // count as the NCS drawing table (600: 2, 900–1200: 3, 1500–1800: 4, 2100–2400: 5, 2700–3000: 6, 3300–3600: 7)
  // sections: optional splitter section lengths (channel to channel, from the front channel), e.g. [1200, 1200] –
  // the last section is what remains to the end channel; sections that would reach the end channel are dropped
  function channels(L, tail = 0, sections = null) {
    if (Array.isArray(sections) && sections.length) {
      const end = L - BUILD.channelRearGap - tail, out = [BUILD.channelFront];
      let a = BUILD.channelFront;
      for (const s of sections) { a += s; if (a + BUILD.leg > end - 50) break; out.push(a); }
      return out.concat([end]);
    }
    const n = 2 + Math.max(0, Math.ceil((L - 600) / 600)), out = [BUILD.channelFront];
    for (let i = 1; i <= n - 2; i++) out.push(BUILD.channelFront + i * BUILD.channelPitch);
    const end = L - BUILD.channelRearGap - tail;
    if (tail) return out.filter(a => a + BUILD.leg < end - 5).concat([end]);
    return out.concat([end]);
  }

  const ceil300 = (v) => Math.ceil(v / 300) * 300;
  const idx = (arr, v) => arr.findIndex(x => x >= v);
  const r2 = (v) => Math.round(v * 100) / 100;
  const D = () => window.NCS_RECT;

  const defaultInput = () => ({ product: 'rect', series: 'NCS', infill: 'polyester', module: 300, W: 600, H: 600, L: 1200, flow: 0, cond: 'DD', material: 'galv', finish: 'galv', colour: '' });

  // Clamp/clean a configuration (also used to sanitise public requests).
  function normalise(i) {
    const n = (v, d) => (Number.isFinite(+v) && +v > 0 ? +v : d);
    const d = defaultInput();
    const L = LENGTHS.includes(+i.L) ? +i.L : LENGTHS[Math.max(0, idx(LENGTHS, n(i.L, d.L)))] || 3600;
    return {
      product: 'rect',
      series: SERIES[i.series] ? i.series : d.series,
      infill: INFILLS[i.infill] ? i.infill : d.infill,
      module: MODULES.includes(+i.module) ? +i.module : d.module,
      W: Math.round(Math.min(9600, Math.max(150, n(i.W, d.W)))), H: Math.round(Math.min(4800, Math.max(150, n(i.H, d.H)))), L,
      flow: Math.max(0, Math.min(200000, +i.flow || 0)), cond: CONDITIONS[i.cond] ? i.cond : 'DD',
      material: MATERIALS[i.material] ? i.material : 'galv',
      finish: i.finish === 'powder' ? 'powder' : 'galv', colour: String(i.colour || '').slice(0, 40),
    };
  }

  const code = (c) => `${SERIES[c.series].prefix[c.infill]}-${c.module}-${c.L / 100}`;

  function interpRow(table, heights, H, li) {
    const lo = Math.max(heights[0], Math.floor(H / 300) * 300), hi = Math.max(heights[0], ceil300(H));
    const a = table[Math.max(0, heights.indexOf(Math.min(lo, heights[heights.length - 1])))][li];
    const b = table[Math.max(0, heights.indexOf(Math.min(hi, heights[heights.length - 1])))][li];
    return hi === lo ? a : a + (H - lo) / (hi - lo) * (b - a);
  }

  // Splitter layout across the width: a half splitter (SPLITTER/2) fixed to each side wall, full splitters between,
  // n equal airways. n = splitter-equivalents (2 halves + n-1 fulls). Positions in mm from the left wall.
  function layout(W, n) {
    const half = SPLITTER / 2, airway = (W - n * SPLITTER) / n;
    const pieces = [{ z: half / 2, t: half, half: 'L' }];
    // full splitter i (1..n-1): past the left half, i airways and i-1 full splitters
    for (let i = 1; i < n; i++) pieces.push({ z: half + i * airway + (i - 1) * SPLITTER + SPLITTER / 2, t: SPLITTER, half: null });
    pieces.push({ z: W - half / 2, t: half, half: 'R' });
    return { airway, full: n - 1, halves: 2, pieces };
  }

  // Every unit that is wide enough (MIN_W and up) has at least one full (mid) splitter between the two wall halves:
  // W must hold 2 modules. A narrower duct can't take one, so it is built with just the two wall halves (one airway),
  // down to MIN_W_HALVES (two 100 mm halves + the narrowest 50 mm airway).
  const MIN_W = 2 * MODULES[0];
  const MIN_W_HALVES = MODULES[0];
  const fits = (W, module) => (W >= MIN_W ? Math.floor(W / module) >= 2 : W >= MIN_W_HALVES && Math.floor(W / module) >= 1);

  // Engineering: splitter layout, insertion loss, pressure drop, regenerated noise, weight.
  function design(input) {
    const c = normalise(input), data = D(), S = data.series[c.series];
    const errors = [], warn = [], onRequest = [];
    // NCS rule: every unit has at least one full (mid) splitter. An airway too wide for this width is never built with
    // just the two wall halves – it is changed to the widest airway that keeps a mid splitter (quotes, jobs, works orders).
    if (!fits(c.W, c.module)) {
      const ok = MODULES.filter(m => fits(c.W, m));
      if (ok.length) { warn.push(`The ${c.module - SPLITTER} mm airway leaves no room for a mid splitter at ${c.W} wide – changed to ${ok[ok.length - 1] - SPLITTER} mm so the unit keeps its mid splitter.`); c.module = ok[ok.length - 1]; }
    }
    const n = Math.max(1, Math.floor(c.W / c.module));          // splitters (one per module)
    // The splitters are spaced evenly across the real width, so the real airway can be wider than the one chosen.
    // Performance is taken for the airway that is actually built: the tested module at or just above it (a wider
    // airway = less attenuation, so the figures are never better than the unit).
    const airway = (c.W - n * SPLITTER) / n, realModule = SPLITTER + airway, ratio = airway / realModule;
    const perfModule = MODULES.find(m => m >= realModule - 0.5) || MODULES[MODULES.length - 1];
    const Weff = c.W;
    if (realModule > MODULES[MODULES.length - 1] + 0.5) onRequest.push(`airways of ${Math.round(airway)} mm are wider than the tested range (${MODULES[MODULES.length - 1] - SPLITTER} mm)`);
    else if (perfModule !== c.module) warn.push(`At ${c.W} wide the ${n} splitter${n > 1 ? 's are' : ' is'} spaced evenly, giving ${Math.round(airway)} mm airways (not ${c.module - SPLITTER} mm) – performance shown is for the ${perfModule - SPLITTER} mm airway unit.`);
    if (!fits(c.W, c.module)) errors.push(c.W < MIN_W_HALVES ? `Width ${c.W} is too narrow – minimum ${MIN_W_HALVES} mm (two ${SPLITTER / 2} mm half splitters and a ${MODULES[0] - SPLITTER} mm airway).`
      : `The ${c.module - SPLITTER} mm airway leaves no room for a mid splitter at ${c.W} wide – choose an airway of ${Math.floor(c.W / 2) - SPLITTER} mm or less.`);
    else if (c.W < MIN_W) warn.push(`At ${c.W} wide there is no room for a mid splitter (needs ${MIN_W} mm) – built with the two ${SPLITTER / 2} mm wall halves only, one ${Math.round(c.W - SPLITTER)} mm airway.`);
    if (c.H > data.maxH) onRequest.push(`height over ${data.maxH} mm (built in sections)`);
    if (ceil300(c.W + c.H) > data.maxWH) onRequest.push(`W + H over ${data.maxWH} mm (built in sections)`);
    const row = S.rows.find(r => r.module === perfModule && r.length === c.L);
    if (!row) errors.push(`No performance data for ${c.series} ${perfModule} × ${c.L}.`);
    const il = row ? row.il[c.infill] : [0, 0, 0, 0, 0, 0, 0, 0];
    // SILENCER leaves some rows blank (tapered + polyester at 600 / 900 mm): read as zeros, but it means "not published"
    if (row && !il.some(v => v > 0)) warn.push(`No published insertion loss for ${INFILLS[c.infill].toLowerCase()} ${SERIES[c.series].short.toLowerCase()} splitters at ${c.L} mm long – NCS will confirm the performance, or choose another infill or a longer unit.`);

    let vFace = 0, vAir = 0, dp = null, regen = null;
    if (c.flow > 0) {
      vFace = c.flow / 1000 / (Weff / 1000 * c.H / 1000);
      vAir = vFace / ratio;
      const a = S.aero, [b, d] = a.bd[c.cond];
      const zeta = a.a * (c.infill === 'polyester' ? a.polyMult : 1) * Math.pow(airway, a.g) * c.L / 1000 + b * Math.pow(ratio, d);
      dp = RHO20 / 2 * vFace * vFace * zeta;
      const N = 72 * Math.log10(vAir) - 32, O = 10 * Math.log10(n) + 10 * Math.log10(c.H / 1000) + 10;
      const band = N < 45 ? 0 : N < 56 ? 1 : N < 61 ? 2 : N < 66 ? 3 : 4;
      regen = a.regen[band].map(off => Math.max(0, Math.round(off + N + O)));
      if (vAir > 30 && c.infill !== 'melinex') warn.push(`Airway velocity ${vAir.toFixed(1)} m/s is over 30 m/s – use Melinex-sealed infill or a larger module.`);
      if (vAir > LIMITS.vAir || dp > LIMITS.dp) onRequest.push(`the airflow is beyond the catalogue range (airway velocity ${vAir.toFixed(0)} m/s, pressure drop ${Math.round(dp)} Pa) – NCS engineering will check it`);
      if (dp > 250) warn.push(`High pressure drop (${Math.round(dp)} Pa) – consider a larger module or the tapered series.`);
    }

    // Weight (SILENCER method): 1.2 mm casing, flanges (+ structural angle on large units), splitters by height × length
    const w = data.weights, li = w.lengths.indexOf(c.L);
    const perim = 2 * (c.W + c.H) / 1000;
    const wh = ceil300(c.W + c.H), ai = w.angleWH.indexOf(Math.min(wh, 4800));
    const angle = wh > 4800 ? 1 : (ai >= 0 ? w.angle[ai][li] : 0);
    const caseKg = perim * c.L / 1000 * 1.2 * 7.8;
    const flangeKg = (perim * 0.78 + 1 + angle * (perim * 3.77 + 0.75)) * 2;
    const splKg = interpRow(c.series === 'NCT' ? w.tapered : w.square, w.heights, Math.min(c.H, 2400), li) * n;
    const weight = Math.round(caseKg + flangeKg + splKg);

    return { c, code: code({ ...c, module: perfModule }), perfModule, n, airway, ratio, Weff, il, vFace, vAir, dp, regen, weight, angle: !!angle, errors, warn, onRequest, tail: c.series === 'NCT' ? TAIL : 0, layout: layout(c.W, n) };
  }

  // Cost from the BILL OF MATERIALS tables (labour at the recovery rate + materials, margin 0).
  function cost(g, cpq) {
    const rc = D().cost;
    if (!rc) throw new Error('Rectangular cost data is not loaded.');
    const c = g.c, items = [], missing = [];
    const li = LENGTHS.indexOf(c.L), ci = idx(rc.caseWH, ceil300(c.W + c.H)), hi = idx(rc.splitterH, ceil300(c.H));
    if (ci < 0 || hi < 0) missing.push('sectioned unit (over table size)');
    else {
      items.push({ code: 'RECT CASE', desc: `Casing ${c.W} x ${c.H} x ${c.L}L, 1.15 galv, duct flanges${g.angle ? ', structural angle' : ''}`, unit: 'ea', qty: 1, cost: rc.case[ci][li], ext: rc.case[ci][li] });
      const s = rc.splitters[`${c.series}.${c.infill}`][hi][li];
      items.push({ code: `${SERIES[c.series].prefix[c.infill]} SPLITTER`, desc: `${SERIES[c.series].short} splitter, ${INFILLS[c.infill]}, ${rc.splitterH[hi]}H x ${c.L}L`, unit: 'ea', qty: g.n, cost: s, ext: g.n * s });
    }
    if (c.material !== 'galv') missing.push(`${MATERIALS[c.material]} construction (BOM tables are galvanised – add the extra by hand)`);
    if (c.finish === 'powder') {
      const pc = cpq.costs && cpq.costs.POWDERCOAT;
      const area = 2 * (c.W + c.H) / 1000 * c.L / 1000;
      if (pc) items.push({ code: 'POWDERCOAT', desc: `Powder coat ${c.colour || '(colour TBC)'} – external`, unit: 'm2', qty: area, cost: pc.cost, ext: area * pc.cost });
      else missing.push('powder coat');
    }
    const total = items.reduce((s, i) => s + i.ext, 0);
    return { items, missing, cost: r2(total), basis: `BILL OF MATERIALS (labour at $${rc.labourRate}/h recovery + materials)` };
  }

  // cpq: { costs, markupRect }
  function price(g, cpq, extraCost = 0) {
    const k = cost(g, cpq);
    const total = k.cost + (+extraCost || 0);
    const markup = cpq.markupRect;
    return { ...k, extraCost: +extraCost || 0, cost: r2(total), markup, list: r2(total * (1 + markup)) };
  }

  // Website price for one configured unit (same cost-plus list price as the CPQ).
  function publicPrice(cfg, cpq) {
    const g = design(cfg);
    let p = null, onRequest = [...g.onRequest];
    if (!onRequest.length && !g.errors.length) {
      p = price(g, cpq);
      onRequest = onRequest.concat(p.missing);
    }
    if (g.errors.length) onRequest.push('engineering check');
    return { model: g.code, price: onRequest.length ? null : p.list, confirm: [], onRequest };
  }

  function describe(g) {
    const c = g.c;
    return `${g.code} (${c.W} x ${c.H} x ${c.L}L) rectangular attenuator, ${splitterText(g)}, ` +
      `${g.n} x ${Math.round(g.layout.airway)} mm airways, ${INFILLS[c.infill].toLowerCase()}, ${c.material === 'galv' ? '1.15 galv' : MATERIALS[c.material].replace('Stainless steel', 'stainless steel').replace('Aluminium', 'aluminium')} casing${c.finish === 'powder' ? `, powder coat ${c.colour || 'TBC'}` : ''}, duct flanges both ends.`;
  }
  // e.g. "1 x full 200 mm + 2 x half 100 mm square splitters"
  const splitterText = (g) => `${g.layout.full ? `${g.layout.full} x full ${SPLITTER} mm + ` : ''}2 x half ${SPLITTER / 2} mm ${SERIES[g.c.series].short.toLowerCase()} splitters`;

  // 3D viewer spec (shared/viewer3d.js, kind 'rect').
  function viewerSpec(g, opts = {}) {
    const c = g.c;
    return { kind: 'rect', width: c.W, height: c.H, length: c.L, splitters: g.n, module: c.module, splitter: SPLITTER, tapered: c.series === 'NCT', tail: g.tail,
      pieces: g.layout.pieces, airway: Math.round(g.layout.airway), build: BUILD, channels: g.chans || channels(c.L, g.tail), structural: !!g.angle,
      infill: c.infill === 'polyester' ? 'polyester' : 'fibreglass', melinex: c.infill === 'melinex',
      finish: { type: c.finish, colour: opts.colour || '#4a5560' }, material: c.material === 'galv' ? 'galv' : 'stainless' };
  }

  // Check a design against a client specification (e.g. an equipment schedule): spec = { dp, len, il: [8], regen: [8] },
  // blanks null. Returns the shortfalls, each { kind, band?, need, got, text } – an empty list means it complies.
  // Pressure loss and regenerated noise need the airflow; without it they are reported as kind 'noflow'.
  const BAND_HZ = ['63', '125', '250', '500', '1k', '2k', '4k', '8k'];
  function check(g, spec) {
    const out = [], s = spec || {};
    (s.il || []).forEach((need, i) => { if (need != null && g.il[i] < need) out.push({ kind: 'il', band: i, need, got: g.il[i],
      text: `Insertion loss at ${BAND_HZ[i]} Hz is ${g.il[i]} dB – ${need - g.il[i]} dB short of the ${need} dB minimum, so about ${need - g.il[i]} dB more noise gets through at that band.` }); });
    if (s.len && g.c.L > s.len) out.push({ kind: 'len', need: s.len, got: g.c.L,
      text: `Length is ${g.c.L} mm – ${g.c.L - s.len} mm longer than the ${s.len} mm available, so it will not fit the space.` });
    const wantsRegen = (s.regen || []).some(v => v != null);
    if ((s.dp || wantsRegen) && g.dp == null) out.push({ kind: 'noflow', text: 'Enter the airflow to check the pressure loss and regenerated noise limits.' });
    if (s.dp && g.dp != null && g.dp > s.dp) out.push({ kind: 'dp', need: s.dp, got: g.dp,
      text: `Pressure loss is ${g.dp.toFixed(g.dp - s.dp < 1 ? 1 : 0)} Pa, over the ${s.dp} Pa maximum – the fan has to overcome ${g.dp - s.dp < 1 ? 'slightly' : `${Math.round(g.dp - s.dp)} Pa`} more than allowed (less airflow or more fan energy).` });
    if (g.regen) (s.regen || []).forEach((max, i) => { if (max != null && g.regen[i] > max) out.push({ kind: 'regen', band: i, need: max, got: g.regen[i],
      text: `Regenerated sound power at ${BAND_HZ[i]} Hz is ${g.regen[i]} dB, ${g.regen[i] - max} dB over the ${max} dB maximum – the air rushing through the airways makes more noise than allowed downstream.` }); });
    return out;
  }

  // Selection helper: every module × length that meets a duty (pressure limit, required insertion loss, regenerated noise limit).
  function select({ W, H, flow, cond = 'DD', series = 'NCS', infill = 'polyester', maxDp = 0, needIl = null, maxRegen = null, maxLen = null }) {
    const out = [], spec = { dp: maxDp || null, il: needIl, regen: maxRegen, len: maxLen || null };
    for (const module of MODULES) for (const L of LENGTHS) {
      const g = design({ series, infill, module, W, H, L, flow, cond });
      if (g.errors.length) continue;
      if (check(g, spec).some(f => f.kind !== 'noflow')) continue;
      if (out.some(o => o.code === g.code && o.c.L === g.c.L)) continue;   // different airway choices that build the same unit
      out.push(g);
    }
    return out.sort((a, b) => a.c.L - b.c.L || (a.dp || 0) - (b.dp || 0));
  }

  // "1200, 1200" -> [1200, 1200] (section lengths over 100 mm); blank -> null (stiffeners at 600)
  const parseSections = (s) => { const v = String(s || '').split(/[\s,;+x]+/i).map(Number).filter(n => Number.isFinite(n) && n >= 100); return v.length ? v : null; };
  window.NCSRect = { LIMITS, MODULES, LENGTHS, SERIES, INFILLS, MATERIALS, CONDITIONS, SPLITTER, NOSE_CHAMFER, BUILD, MIN_W, MIN_W_HALVES, fits, channels, parseSections, defaultInput, normalise, code, layout, splitterText, design, cost, price, publicPrice, describe, viewerSpec, check, select };
})();

