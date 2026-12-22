/* EnvMonitor Auditor v1.0 — exact decimal engine, rule packs, audit engine. 100% offline, no dependencies. */
(function (root) {
'use strict';

/* ===================== Exact decimal arithmetic (string / BigInt, never IEEE floats) ===================== */
var SUBS = {'０':'0','１':'1','２':'2','３':'3','４':'4','５':'5','６':'6','７':'7','８':'8','９':'9','．':'.','－':'-','＋':'+','，':','};
function normalizeNumericText(s) {
  s = String(s == null ? '' : s).trim();
  s = s.replace(/[０-９．－＋，]/g, function (c) { return SUBS[c]; });
  s = s.replace(/−/g, '-');
  return s;
}
var NUM_RE = /^([+-]?)(\d+(?:\.\d*)?|\.\d+)(?:[eE]([+-]?\d+))?$/;

function parseDec(input) {
  var s = normalizeNumericText(input).replace(/,/g, '');
  var m = NUM_RE.exec(s);
  if (!m) return null;
  var neg = m[1] === '-';
  var mant = m[2];
  var exp = m[3] ? parseInt(m[3], 10) : 0;
  if (Math.abs(exp) > 60) return null;
  var ip = mant, fp = '';
  var dot = mant.indexOf('.');
  if (dot >= 0) { ip = mant.slice(0, dot); fp = mant.slice(dot + 1); }
  var digits = (ip + fp).replace(/^0+(?=\d)/, '');
  var scale = fp.length - exp;
  if (scale < 0) { digits = digits + '0'.repeat(-scale); scale = 0; }
  digits = digits.replace(/^0+(?=\d)/, '');
  var written = { decimals: Math.max(0, fp.length - exp), sig: countSig(ip, fp) };
  return { neg: neg && /[1-9]/.test(digits), digits: BigInt(digits || '0'), scale: scale, raw: s, written: written };
}
function countSig(ip, fp) {
  var all = (ip + fp).replace(/^0+/, '');
  if (!fp) all = all.replace(/0+$/, '') || all;
  return all.length || 1;
}
function decToString(d) {
  var s = d.digits.toString();
  var scale = d.scale;
  if (scale > 0) {
    if (s.length <= scale) s = '0'.repeat(scale - s.length + 1) + s;
    s = s.slice(0, s.length - scale) + '.' + s.slice(s.length - scale);
  }
  if (d.neg && d.digits !== 0n) s = '-' + s;
  return s;
}
function align(a, b) {
  var sc = Math.max(a.scale, b.scale);
  return [a.digits * 10n ** BigInt(sc - a.scale) * (a.neg ? -1n : 1n), b.digits * 10n ** BigInt(sc - b.scale) * (b.neg ? -1n : 1n)];
}
function cmpDec(a, b) { var p = align(a, b); return p[0] < p[1] ? -1 : p[0] > p[1] ? 1 : 0; }
function padDecimals(t, places) {
  if (places <= 0) return t;
  var neg = t[0] === '-'; if (neg) t = t.slice(1);
  var dot = t.indexOf('.');
  if (dot < 0) { t += '.'; dot = t.length - 1; }
  var have = t.length - dot - 1;
  if (have < places) t += '0'.repeat(places - have);
  return (neg ? '-' : '') + t;
}
/* Round to a given number of decimal places. mode: gb8170 | halfup | trunc | ceil.
   places may be negative (round to tens, hundreds...). Works on the absolute value (GB/T 8170 2.5). */
function roundToPlaces(d, places, mode) {
  var drop = d.scale - places;
  if (drop <= 0) {
    var t0 = decToString(d);
    if (places >= 0) t0 = padDecimals(t0, places);
    return { text: t0, dec: d, tie: false };
  }
  var p10 = 10n ** BigInt(drop);
  var kept = d.digits / p10;
  var rem = d.digits % p10;
  var firstDigit = Number(rem / 10n ** BigInt(drop - 1));
  var restNonZero = rem % 10n ** BigInt(drop - 1) !== 0n;
  var tie = rem !== 0n && firstDigit === 5 && !restNonZero;
  var up = false;
  if (rem !== 0n) {
    if (mode === 'trunc') up = false;
    else if (mode === 'ceil') up = true;
    else if (mode === 'halfup') up = firstDigit >= 5;
    else {
      if (firstDigit < 5) up = false;
      else if (firstDigit > 5) up = true;
      else if (restNonZero) up = true;
      else up = (kept % 2n) === 1n;
    }
  }
  if (up) kept += 1n;
  var out;
  if (places >= 0) out = { neg: d.neg, digits: kept, scale: places };
  else out = { neg: d.neg, digits: kept * 10n ** BigInt(-places), scale: 0 };
  var text = decToString(out);
  if (places > 0) text = padDecimals(text, places);
  if (places < 0 && kept === 0n) text = '0';
  return { text: text, dec: out, tie: tie };
}
function msdPow(d) {
  if (d.digits === 0n) return 0;
  return d.digits.toString().length - 1 - d.scale;
}
function roundSig(d, sig, mode) {
  if (d.digits === 0n) return { text: '0', dec: d, tie: false };
  var places = sig - 1 - msdPow(d);
  var r = roundToPlaces(d, places, mode);
  var places2 = sig - 1 - msdPow(r.dec);
  if (places2 !== places && r.dec.digits !== 0n) r = roundToPlaces(d, places2, mode);
  return r;
}
/* Correlation coefficient rule (HJ 630-2011 5.6.2.4): 只舍不入，保留到小数点后第一个非9数字；小数点后多于4个9最多保留4位 */
function roundCorrelation(input) {
  var d = parseDec(input);
  if (!d) return null;
  var s = d.digits.toString();
  if (d.scale > 0 && s.length <= d.scale) s = '0'.repeat(d.scale - s.length + 1) + s;
  var frac = d.scale > 0 ? s.slice(s.length - d.scale) : '';
  var k = 0;
  while (k < frac.length && frac[k] === '9') k++;
  var keep;
  if (k >= 4) keep = 4;
  else if (k >= frac.length) keep = Math.max(frac.length, 1);
  else keep = k + 1;
  return roundToPlaces(d, keep, 'trunc').text;
}
function sigOfRoundedText(t) {
  t = t.replace('-', '');
  var parts = t.split('.');
  var all = (parts[0] + (parts[1] || '')).replace(/^0+/, '');
  return all.length || 1;
}
function roundValue(input, opts) {
  var d = (typeof input === 'object' && input && input.digits !== undefined) ? input : parseDec(input);
  if (!d) return null;
  var mode = opts.mode || 'gb8170';
  if (opts.precision === 'sig') return roundSig(d, opts.sig || 3, mode);
  if (opts.precision === 'mdl') {
    var dlDec = opts.mdlAlignDecimals == null ? 2 : opts.mdlAlignDecimals;
    var maxSig = opts.maxSig || 3;
    var r1 = roundToPlaces(d, dlDec, mode);
    var sigCount = sigOfRoundedText(r1.text);
    if (r1.dec.digits !== 0n && sigCount > maxSig) {
      var r2 = roundSig(d, maxSig, mode);
      r2.limitedBySig = true;
      return r2;
    }
    r1.limitedBySig = false;
    return r1;
  }
  return roundToPlaces(d, opts.places == null ? 2 : opts.places, mode);
}

/* ===================== Rule packs (verified against official texts) ===================== */
function surf(name, aliases, unit, kind, arr, lake, clause, note) {
  var it = { name: name, aliases: aliases, unit: unit, type: kind === 'min' ? 'grades-min' : kind === 'range' ? 'range' : 'grades', limits: kind === 'range' ? arr : (lake ? { river: arr, lake: lake } : { river: arr }), clause: clause };
  if (note) it.note = note;
  return it;
}
var C3838 = 'GB 3838-2002 表1';
var PACK_3838 = {
  id: 'gb3838-2002', name: '地表水环境质量标准（GB 3838-2002）', region: '中国 · 国家标准',
  citation: 'GB 3838-2002《地表水环境质量标准》表1 地表水环境质量标准基本项目标准限值（生态环境部官网发布文本核对）',
  kind: 'surface', medium: 'water', defaultNdFormat: 'L', defaultNdStatMode: 'half', grades: ['I', 'II', 'III', 'IV', 'V'],
  items: [
    surf('pH', ['pH值', 'PH', 'ph', '酸碱度'], '无量纲', 'range', [6, 9], null, C3838 + ' 序号2', 'Ⅰ～Ⅴ类均为 6～9'),
    surf('溶解氧', ['DO', '溶解氧(DO)'], 'mg/L', 'min', ['7.5', '6', '5', '3', '2'], null, C3838 + ' 序号3', 'Ⅰ类为饱和率90%（或7.5），本工具按 7.5 mg/L 判定'),
    surf('高锰酸盐指数', ['CODMn', 'COD_Mn', '高锰酸盐指数(CODMn)'], 'mg/L', 'max', ['2', '4', '6', '10', '15'], null, C3838 + ' 序号4'),
    surf('化学需氧量', ['COD', 'CODCr', '化学需氧量(COD)'], 'mg/L', 'max', ['15', '15', '20', '30', '40'], null, C3838 + ' 序号5'),
    surf('五日生化需氧量', ['BOD5', 'BOD₅', 'BOD', '五日生化需氧量(BOD5)'], 'mg/L', 'max', ['3', '3', '4', '6', '10'], null, C3838 + ' 序号6'),
    surf('氨氮', ['NH3-N', 'NH₃-N', 'NH4-N', '氨氮(NH3-N)'], 'mg/L', 'max', ['0.15', '0.5', '1.0', '1.5', '2.0'], null, C3838 + ' 序号7'),
    surf('总磷', ['TP', '总磷(以P计)', '总磷(TP)'], 'mg/L', 'max', ['0.02', '0.1', '0.2', '0.3', '0.4'], ['0.01', '0.025', '0.05', '0.1', '0.2'], C3838 + ' 序号8', '湖、库执行括号内限值'),
    surf('总氮', ['TN', '总氮(湖、库，以N计)', '总氮(TN)'], 'mg/L', 'max', ['0.2', '0.5', '1.0', '1.5', '2.0'], null, C3838 + ' 序号9', '标准注明：总氮（湖、库，以N计）；河流断面不参与单因子定类'),
    surf('铜', ['Cu', '总铜'], 'mg/L', 'max', ['0.01', '1.0', '1.0', '1.0', '1.0'], null, C3838 + ' 序号10'),
    surf('锌', ['Zn', '总锌'], 'mg/L', 'max', ['0.05', '1.0', '1.0', '2.0', '2.0'], null, C3838 + ' 序号11'),
    surf('氟化物', ['F', 'F-', '氟化物(以F-计)'], 'mg/L', 'max', ['1.0', '1.0', '1.0', '1.5', '1.5'], null, C3838 + ' 序号12'),
    surf('硒', ['Se'], 'mg/L', 'max', ['0.01', '0.01', '0.01', '0.02', '0.02'], null, C3838 + ' 序号13'),
    surf('砷', ['As', '总砷'], 'mg/L', 'max', ['0.05', '0.05', '0.05', '0.1', '0.1'], null, C3838 + ' 序号14'),
    surf('汞', ['Hg', '总汞'], 'mg/L', 'max', ['0.00005', '0.00005', '0.0001', '0.001', '0.001'], null, C3838 + ' 序号15'),
    surf('镉', ['Cd', '总镉'], 'mg/L', 'max', ['0.001', '0.005', '0.005', '0.005', '0.01'], null, C3838 + ' 序号16'),
    surf('铬(六价)', ['六价铬', 'Cr6+', 'Cr(VI)', 'Cr(Ⅵ)', '铬（六价）'], 'mg/L', 'max', ['0.01', '0.05', '0.05', '0.05', '0.1'], null, C3838 + ' 序号17'),
    surf('铅', ['Pb', '总铅'], 'mg/L', 'max', ['0.01', '0.01', '0.05', '0.05', '0.1'], null, C3838 + ' 序号18'),
    surf('氰化物', ['CN', '总氰化物'], 'mg/L', 'max', ['0.005', '0.05', '0.2', '0.2', '0.2'], null, C3838 + ' 序号19'),
    surf('挥发酚', ['挥发酚类'], 'mg/L', 'max', ['0.002', '0.002', '0.005', '0.01', '0.1'], null, C3838 + ' 序号20'),
    surf('石油类', [], 'mg/L', 'max', ['0.05', '0.05', '0.05', '0.5', '1.0'], null, C3838 + ' 序号21'),
    surf('阴离子表面活性剂', ['LAS', '阴离子表面活性剂(LAS)'], 'mg/L', 'max', ['0.2', '0.2', '0.2', '0.3', '0.3'], null, C3838 + ' 序号22'),
    surf('硫化物', [], 'mg/L', 'max', ['0.05', '0.1', '0.2', '0.5', '1.0'], null, C3838 + ' 序号23'),
    surf('粪大肠菌群', ['粪大肠菌群数'], '个/L', 'max', ['200', '2000', '10000', '20000', '40000'], null, C3838 + ' 序号24')
  ]
};
var C4 = 'GB 8978-1996 表4';
function ww(name, aliases, unit, lim, clause, note, scope) {
  var it = { name: name, aliases: aliases, unit: unit, type: 'max', limits: lim, clause: clause };
  if (note) it.note = note; if (scope) it.scope = scope; return it;
}
var PACK_8978 = {
  id: 'gb8978-1996', name: '污水综合排放标准（GB 8978-1996）', region: '中国 · 国家标准',
  citation: 'GB 8978-1996《污水综合排放标准》表1 第一类污染物、表4 第二类污染物最高允许排放浓度（1998年1月1日后建设的单位）',
  kind: 'wastewater', medium: 'water', defaultNdFormat: 'L', defaultNdStatMode: 'half', grades: ['一级', '二级', '三级'],
  items: [
    { name: 'pH', aliases: ['pH值', 'PH', 'ph'], unit: '无量纲', type: 'range', limits: [6, 9], clause: C4 + ' 序号1' },
    ww('悬浮物', ['SS', '悬浮物(SS)'], 'mg/L', ['70', '150', '400'], C4 + ' 序号3', null, '其他排污单位'),
    ww('五日生化需氧量', ['BOD5', 'BOD₅', 'BOD', '五日生化需氧量(BOD5)'], 'mg/L', ['20', '30', '300'], C4 + ' 序号4', null, '其他排污单位'),
    ww('化学需氧量', ['COD', 'CODCr', '化学需氧量(COD)'], 'mg/L', ['100', '150', '500'], C4 + ' 序号5', null, '其他排污单位'),
    ww('石油类', [], 'mg/L', ['5', '10', '20'], C4 + ' 序号6'),
    ww('动植物油', [], 'mg/L', ['10', '15', '100'], C4 + ' 序号7'),
    ww('挥发酚', [], 'mg/L', ['0.5', '0.5', '2.0'], C4 + ' 序号8'),
    ww('总氰化合物', ['氰化物', '总氰化物', 'CN'], 'mg/L', ['0.5', '0.5', '1.0'], C4 + ' 序号9'),
    ww('硫化物', [], 'mg/L', ['1.0', '1.0', '1.0'], C4 + ' 序号10'),
    ww('氨氮', ['NH3-N', 'NH₃-N', '氨氮(NH3-N)'], 'mg/L', ['15', '25', null], C4 + ' 序号11', '三级标准为“--”（不规定）', '其它排污单位'),
    ww('氟化物', ['F', 'F-'], 'mg/L', ['10', '10', '20'], C4 + ' 序号12', '黄磷工业 10/15/20；低氟地区 10/20/30', '其它排污单位'),
    ww('磷酸盐', ['磷酸盐(以P计)', '磷酸盐（以P计）', 'PO4-P'], 'mg/L', ['0.5', '1.0', null], C4 + ' 序号13', '三级标准为“—”（不规定）'),
    ww('阴离子表面活性剂', ['LAS', '阴离子表面活性剂(LAS)'], 'mg/L', ['5.0', '10', '20'], C4 + ' 序号17'),
    ww('总铜', ['铜', 'Cu'], 'mg/L', ['0.5', '1.0', '2.0'], C4 + ' 序号18'),
    ww('总锌', ['锌', 'Zn'], 'mg/L', ['2.0', '5.0', '5.0'], C4 + ' 序号19'),
    ww('总汞', ['汞', 'Hg'], 'mg/L', ['0.05', '0.05', '0.05'], 'GB 8978-1996 表1 序号1', '第一类污染物，不分级别'),
    ww('总镉', ['镉', 'Cd'], 'mg/L', ['0.1', '0.1', '0.1'], 'GB 8978-1996 表1 序号3', '第一类污染物，不分级别'),
    ww('总铬', ['铬', 'Cr'], 'mg/L', ['1.5', '1.5', '1.5'], 'GB 8978-1996 表1 序号4', '第一类污染物，不分级别'),
    ww('六价铬', ['铬(六价)', 'Cr6+', 'Cr(VI)'], 'mg/L', ['0.5', '0.5', '0.5'], 'GB 8978-1996 表1 序号5', '第一类污染物，不分级别'),
    ww('总砷', ['砷', 'As'], 'mg/L', ['0.5', '0.5', '0.5'], 'GB 8978-1996 表1 序号6', '第一类污染物，不分级别'),
    ww('总铅', ['铅', 'Pb'], 'mg/L', ['1.0', '1.0', '1.0'], 'GB 8978-1996 表1 序号7', '第一类污染物，不分级别')
  ]
};
var DEMO_CLAUSE = '示例值（请按当地标准/许可证修改）';
var PACK_INTL = {
  id: 'custom-intl-epa', name: '国际/地方自定义规则包示例（US EPA / ISO 写法）', region: '国际示例 · 可编辑',
  citation: '示例规则包：仅演示 “<MDL” 未检出写法和多地区扩展能力；限值为演示用占位值，使用前必须按当地现行标准或排污许可证逐项核对修改',
  kind: 'generic', medium: 'water', defaultNdFormat: 'lt', defaultNdStatMode: 'half', grades: ['示例限值'], demo: true,
  items: [
    { name: 'pH', aliases: ['pH值'], unit: '无量纲', type: 'range', limits: [6, 9], clause: DEMO_CLAUSE },
    { name: 'COD', aliases: ['化学需氧量'], unit: 'mg/L', type: 'max', limits: ['120'], clause: DEMO_CLAUSE },
    { name: 'BOD5', aliases: ['五日生化需氧量', 'BOD'], unit: 'mg/L', type: 'max', limits: ['30'], clause: DEMO_CLAUSE },
    { name: 'TSS', aliases: ['悬浮物', 'SS', '总悬浮物'], unit: 'mg/L', type: 'max', limits: ['30'], clause: DEMO_CLAUSE },
    { name: 'NH3-N', aliases: ['氨氮'], unit: 'mg/L', type: 'max', limits: ['5'], clause: DEMO_CLAUSE },
    { name: 'TP', aliases: ['总磷'], unit: 'mg/L', type: 'max', limits: ['0.5'], clause: DEMO_CLAUSE }
  ]
};

/* ---- v1.1 indoor air packs ---- */
var C18883 = 'GB/T 18883-2022 表1';
function air(name, aliases, unit, lim, clause, note, noBg) {
  var it = { name: name, aliases: aliases, unit: unit, type: 'max', limits: lim, clause: clause };
  if (note) it.note = note;
  if (noBg) it.noBackground = true;
  return it;
}
var PACK_18883 = {
  id: 'gb18883-2022', name: '室内空气质量标准（GB/T 18883-2022）', region: '中国 · 国家推荐性标准',
  citation: 'GB/T 18883-2022《室内空气质量标准》表1 室内空气质量指标及要求（2023-02-01 实施，代替 GB/T 18883-2002）',
  purpose: '日常居住/办公室内空气质量评价（封闭 12h，关闭净化器与新风）',
  kind: 'indoor', medium: 'air', defaultNdFormat: 'ND', defaultNdStatMode: 'half', grades: ['限值'], bgSubtractDefault: false,
  items: [
    air('甲醛', ['HCHO', '甲醛(HCHO)'], 'mg/m³', ['0.08'], C18883 + ' 序号7', '1 小时平均'),
    air('苯', ['C6H6'], 'mg/m³', ['0.03'], C18883 + ' 序号8', '1 小时平均'),
    air('甲苯', ['C7H8', '甲基苯'], 'mg/m³', ['0.20'], C18883 + ' 序号9', '1 小时平均'),
    air('二甲苯', ['C8H10'], 'mg/m³', ['0.20'], C18883 + ' 序号10', '1 小时平均'),
    air('TVOC', ['总挥发性有机化合物', '总挥发性有机物'], 'mg/m³', ['0.60'], C18883 + ' 序号11', '8 小时平均'),
    air('氨', ['NH3', '氨(NH3)'], 'mg/m³', ['0.20'], C18883 + ' 序号6', '1 小时平均'),
    air('氡', ['Rn', '222Rn', '氡(222Rn)'], 'Bq/m³', ['300'], C18883 + ' 序号17', '年平均浓度（参考水平），至少采样 3 个月', true),
    air('PM2.5', ['PM₂.₅', '细颗粒物', 'PM2.5(细颗粒物)'], 'mg/m³', ['0.05'], C18883 + ' 序号16', '24 小时平均'),
    air('PM10', ['PM₁₀', '可吸入颗粒物', 'PM10(可吸入颗粒物)'], 'mg/m³', ['0.10'], C18883 + ' 序号15', '24 小时平均'),
    air('二氧化碳', ['CO2', 'CO₂'], '%', ['0.10'], C18883 + ' 序号4', '1 小时平均，体积分数'),
    air('一氧化碳', ['CO'], 'mg/m³', ['10'], C18883 + ' 序号5', '1 小时平均'),
    air('二氧化氮', ['NO2', 'NO₂'], 'mg/m³', ['0.20'], C18883 + ' 序号2', '1 小时平均'),
    air('二氧化硫', ['SO2', 'SO₂'], 'mg/m³', ['0.50'], C18883 + ' 序号3', '1 小时平均'),
    air('臭氧', ['O3', 'O₃'], 'mg/m³', ['0.16'], C18883 + ' 序号1', '1 小时平均'),
    air('三氯乙烯', ['C2HCl3'], 'mg/m³', ['0.006'], C18883 + ' 序号12', '8 小时平均'),
    air('四氯乙烯', ['C2Cl4'], 'mg/m³', ['0.12'], C18883 + ' 序号13', '8 小时平均'),
    air('苯并[a]芘', ['BaP', '苯并(a)芘', '苯并[a]芘(BaP)', '苯并芘'], 'ng/m³', ['1.0'], C18883 + ' 序号14', '24 小时平均，指可吸入颗粒物中的苯并[a]芘'),
    air('细菌总数', ['菌落总数'], 'CFU/m³', ['1500'], C18883 + ' 生物性指标')
  ]
};
var C55016 = 'GB 55016-2021 表5.1.2';
var PACK_55016 = {
  id: 'gb55016-2021', name: '民用建筑工程室内环境污染控制验收（GB 55016-2021）', region: '中国 · 国家强制性工程建设规范',
  citation: 'GB 55016-2021《建筑环境通用规范》表5.1.2 室内空气污染物浓度限量（与 GB 50325-2020 表6.0.4 一致）；第5.1.3条：除氡外，污染物浓度测量值均应为室内测量值扣除室外上风向空气中污染物浓度测量值（本底值）后的测量值，极限值判定采用全数值比较法',
  purpose: '民用建筑工程竣工验收（Ⅰ类 / Ⅱ类民用建筑两档切换）',
  kind: 'indoor', medium: 'air', defaultNdFormat: 'ND', defaultNdStatMode: 'half', grades: ['Ⅰ类', 'Ⅱ类'], bgSubtractDefault: true,
  items: [
    air('氡', ['Rn', '222Rn'], 'Bq/m³', ['150', '150'], C55016, '氡不扣除室外本底（第5.1.3条）', true),
    air('甲醛', ['HCHO'], 'mg/m³', ['0.07', '0.08'], C55016),
    air('氨', ['NH3'], 'mg/m³', ['0.15', '0.20'], C55016),
    air('苯', ['C6H6'], 'mg/m³', ['0.06', '0.09'], C55016),
    air('甲苯', ['C7H8'], 'mg/m³', ['0.15', '0.20'], C55016),
    air('二甲苯', ['C8H10'], 'mg/m³', ['0.20', '0.20'], C55016),
    air('TVOC', ['总挥发性有机化合物', '总挥发性有机物'], 'mg/m³', ['0.45', '0.50'], C55016)
  ]
};
function builtinPacks() { return JSON.parse(JSON.stringify([PACK_3838, PACK_8978, PACK_18883, PACK_55016, PACK_INTL])); }

/* ===================== Rule pack schema validation ===================== */
var ND_FORMATS = ['ND', 'L', 'lt'];
var STAT_MODES = ['half', 'zero'];
var ITEM_TYPES = ['max', 'min', 'range', 'grades', 'grades-min'];
function isLimitVal(v) { return v === null || (typeof v === 'number' && isFinite(v)) || (typeof v === 'string' && parseDec(v) !== null); }
function validatePack(obj) {
  var errs = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, errors: ['根节点必须是 JSON 对象'] };
  var p = (obj.pack && typeof obj.pack === 'object') ? obj.pack : obj;
  ['id', 'name'].forEach(function (k) { if (typeof p[k] !== 'string' || !p[k].trim()) errs.push('缺少字符串字段 "' + k + '"'); });
  if (p.id && !/^[\w\-.]{1,64}$/.test(p.id)) errs.push('"id" 只能包含字母、数字、_ - .，长度 ≤ 64');
  if (!Array.isArray(p.items) || !p.items.length) errs.push('"items" 必须是非空数组');
  if (p.defaultNdFormat && ND_FORMATS.indexOf(p.defaultNdFormat) < 0) errs.push('"defaultNdFormat" 只能是 ND / L / lt');
  if (p.defaultNdStatMode && STAT_MODES.indexOf(p.defaultNdStatMode) < 0) errs.push('"defaultNdStatMode" 只能是 half / zero');
  if (p.kind && ['surface', 'wastewater', 'generic', 'indoor'].indexOf(p.kind) < 0) errs.push('"kind" 只能是 surface / wastewater / generic / indoor');
  if (p.medium && ['water', 'air'].indexOf(p.medium) < 0) errs.push('"medium" 只能是 water / air');
  if (Array.isArray(p.items)) {
    if (p.items.length > 500) errs.push('指标数量超过 500');
    p.items.forEach(function (it, i) {
      var pre = 'items[' + i + '] ';
      if (!it || typeof it !== 'object') { errs.push(pre + '必须是对象'); return; }
      if (typeof it.name !== 'string' || !it.name.trim()) errs.push(pre + '缺少 "name"');
      if (it.aliases !== undefined && !(Array.isArray(it.aliases) && it.aliases.every(function (a) { return typeof a === 'string'; }))) errs.push(pre + '"aliases" 必须是字符串数组');
      if (it.unit !== undefined && typeof it.unit !== 'string') errs.push(pre + '"unit" 必须是字符串');
      var t = it.type || 'max';
      if (ITEM_TYPES.indexOf(t) < 0) { errs.push(pre + '"type" 非法：' + t); return; }
      if (t === 'range') {
        if (!Array.isArray(it.limits) || it.limits.length !== 2 || !it.limits.every(function (v) { return v !== null && isLimitVal(v); })) errs.push(pre + 'range 类型 "limits" 必须是 [下限, 上限]');
      } else if (t === 'grades' || t === 'grades-min') {
        var L = it.limits;
        var arr = Array.isArray(L) ? L : (L && typeof L === 'object' ? L.river : null);
        if (!Array.isArray(arr) || !arr.length || !arr.every(isLimitVal)) errs.push(pre + 'grades 类型 "limits" 必须是数组或 {river:[...], lake:[...]}');
        if (L && !Array.isArray(L) && L.lake !== undefined && !(Array.isArray(L.lake) && L.lake.every(isLimitVal))) errs.push(pre + '"limits.lake" 必须是数组');
      } else {
        if (!(isLimitVal(it.limits) || (Array.isArray(it.limits) && it.limits.length && it.limits.every(isLimitVal)))) errs.push(pre + '"limits" 必须是数值、数值字符串、null 或其数组');
      }
    });
  }
  return { ok: errs.length === 0, errors: errs, pack: p };
}
function parsePackJson(text) {
  var obj;
  try { obj = JSON.parse(text); } catch (e) { return { ok: false, errors: ['JSON 解析失败：' + e.message] }; }
  try { return validatePack(obj); } catch (e) { return { ok: false, errors: ['规则包校验异常：' + e.message] }; }
}

/* ===================== Item / unit matching ===================== */
function normName(s) {
  return String(s == null ? '' : s).normalize('NFKC').toLowerCase().replace(/[\s_\-−–—]/g, '').replace(/[（）()\[\]【】]/g, '');
}
function findItem(pack, name) {
  var n = normName(name);
  if (!n) return null;
  for (var i = 0; i < pack.items.length; i++) {
    var it = pack.items[i];
    if (normName(it.name) === n) return it;
    var al = it.aliases || [];
    for (var j = 0; j < al.length; j++) if (normName(al[j]) === n) return it;
  }
  return null;
}
function normUnit(u) {
  return String(u == null ? '' : u).normalize('NFKC').trim().toLowerCase().replace(/\s+/g, '').replace(/μ|µ/g, 'u')
    .replace(/m\^?3/g, 'm3').replace(/／/g, '/').replace(/°c/g, '℃').replace(/^c$/, '℃');
}
var ILLEGAL_UNITS = { 'ppm': 'mg/L', 'ppb': 'μg/L' };

/* ===================== Value cell parsing ===================== */
function parseValueCell(v) {
  var s = normalizeNumericText(v);
  if (!s) return { kind: 'empty' };
  if (/^(nd|n\.d\.|未检出|未检测出)$/i.test(s)) return { kind: 'nd', ndStyle: 'ND', text: s };
  var m = /^[<＜]\s*(.+)$/.exec(s);
  if (m && parseDec(m[1])) return { kind: 'nd', ndStyle: 'lt', dl: parseDec(m[1]), text: s };
  m = /^(.+?)\s*[lL]$/.exec(s);
  if (m && parseDec(m[1])) return { kind: 'nd', ndStyle: 'L', dl: parseDec(m[1]), text: s };
  var d = parseDec(s);
  if (d) return { kind: 'num', dec: d, text: s };
  return { kind: 'bad', text: s };
}

/* ===================== Table parsing (paste / CSV) ===================== */
function splitDelimited(text, delim) {
  var rows = [], row = [], cur = '', q = false;
  text = text.replace(/\r\n?/g, '\n');
  for (var i = 0; i < text.length; i++) {
    var c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"' && cur === '') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); }).map(function (r) { return r.map(function (c) { return String(c).trim(); }); });
}
function detectDelimiter(text) {
  var lines = text.replace(/\r\n?/g, '\n').split('\n').filter(function (l) { return l.trim(); }).slice(0, 5);
  var tabs = 0, commas = 0, semis = 0;
  lines.forEach(function (l) { tabs += (l.match(/\t/g) || []).length; commas += (l.match(/[,，]/g) || []).length; semis += (l.match(/;/g) || []).length; });
  if (tabs > 0) return '\t';
  if (semis > commas && semis > 0) return ';';
  if (commas > 0) return ',';
  return 'multi';
}
var HEADER_MAP = [
  ['id', /^(样品编号|样品号|编号|样品|sample|sampleid|sampleno|no\.?)$/i],
  ['point', /^(采样点位|点位|断面|监测点|采样点|排污口|排放口|point|site)$/i],
  ['item', /^(监测项目|检测项目|项目|指标|分析项目|污染物|参数|item|parameter|analyte)$/i],
  ['value', /^(测定值|检测值|监测值|结果|测定结果|检测结果|监测结果|浓度|原始值|value|result)$/i],
  ['dl', /^(检出限|方法检出限|检出下限|mdl|dl|lod)$/i],
  ['unit', /^(单位|计量单位|unit|units)$/i],
  ['room', /^(房间|房间\/区域|房间区域|区域|功能区|room|area)$/i],
  ['bg', /^(室外本底值|室外本底|本底值|室外上风向本底值|室外值|室外浓度|background|bg)$/i],
  ['dup', /^(平行样值|平行样|平行样测定值|平行值|duplicate|dup)$/i]
];
function headerKey(h) {
  var n = String(h).normalize('NFKC').replace(/\s+/g, '');
  for (var i = 0; i < HEADER_MAP.length; i++) if (HEADER_MAP[i][1].test(n)) return HEADER_MAP[i][0];
  return null;
}
function parseTable(text) {
  text = String(text || '').replace(/^\uFEFF/, '');
  if (!text.trim()) return { rows: [], delimiter: '', hasHeader: false };
  var delim = detectDelimiter(text);
  var raw = delim === 'multi'
    ? text.replace(/\r\n?/g, '\n').split('\n').filter(function (l) { return l.trim(); }).map(function (l) { return l.trim().split(/\s+/); })
    : splitDelimited(text, delim);
  if (delim === ',') raw = raw.map(function (r) { return r; });
  // full-width comma separated (，) when comma delimiter: splitDelimited only splits ASCII comma; handle
  if (delim === ',') {
    var raw2 = splitDelimited(text.replace(/，/g, ','), ',');
    raw = raw2;
  }
  if (!raw.length) return { rows: [], delimiter: String(delim), hasHeader: false };
  var head = raw[0].map(headerKey);
  var hasHeader = head.filter(Boolean).length >= 2;
  var cols;
  if (hasHeader) { cols = {}; head.forEach(function (k, i) { if (k && cols[k] === undefined) cols[k] = i; }); }
  else {
    var w = Math.max.apply(null, raw.map(function (r) { return r.length; }));
    cols = w >= 6 ? { id: 0, point: 1, item: 2, value: 3, dl: 4, unit: 5 } : w === 5 ? { id: 0, point: 1, item: 2, value: 3, dl: 4 } : w === 4 ? { id: 0, item: 1, value: 2, dl: 3 } : w === 3 ? { id: 0, item: 1, value: 2 } : { item: 0, value: 1 };
  }
  var body = hasHeader ? raw.slice(1) : raw;
  var rows = body.map(function (r, i) {
    var g = function (k) { return cols[k] === undefined ? '' : (r[cols[k]] || ''); };
    return { id: g('id') || String(i + 1), point: g('point'), item: g('item'), value: g('value'), dl: g('dl'), unit: g('unit'), room: g('room'), bg: g('bg'), dup: g('dup') };
  });
  return { rows: rows, delimiter: delim === '\t' ? 'Tab' : delim === 'multi' ? '空格' : delim, hasHeader: hasHeader };
}
function decodeBytes(buf) {
  var u8 = new Uint8Array(buf);
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(u8), encoding: 'UTF-8' }; }
  catch (e) {
    try { return { text: new TextDecoder('gb18030').decode(u8), encoding: 'GBK/GB18030' }; }
    catch (e2) { return { text: new TextDecoder('utf-8').decode(u8), encoding: 'UTF-8(容错)' }; }
  }
}

/* ===================== Limits resolution ===================== */
function gradeIndex(pack, gradeLabel) {
  var g = pack.grades || [];
  var i = g.indexOf(gradeLabel);
  if (i >= 0) return i;
  return pack.kind === 'surface' ? Math.min(2, Math.max(0, g.length - 1)) : 0;
}
function limitArray(item, waterBody) {
  var L = item.limits;
  if (Array.isArray(L)) return L;
  if (L && typeof L === 'object') return (waterBody === 'lake' && Array.isArray(L.lake)) ? L.lake : L.river;
  return [L];
}
function toDec(v) { return v === null || v === undefined ? null : ((typeof v === 'object' && v.digits !== undefined) ? v : parseDec(String(v))); }
function applicableLimit(pack, item, ctx) {
  if (item.type === 'range') return { type: 'range', low: toDec(item.limits[0]), high: toDec(item.limits[1]), label: item.limits[0] + '～' + item.limits[1] };
  if (item.type === 'grades' || item.type === 'grades-min') {
    var arr = limitArray(item, ctx.waterBody);
    var gi = gradeIndex(pack, ctx.targetGrade);
    var v = arr[Math.min(gi, arr.length - 1)];
    return { type: item.type === 'grades-min' ? 'min' : 'max', limit: toDec(v), none: v == null, label: v == null ? '—' : String(v), gradeLabel: (pack.grades || [])[gi] ? (pack.grades[gi] + (pack.kind === 'surface' ? '类' : '')) : '' };
  }
  var L = item.limits;
  var gl = '';
  if (Array.isArray(L)) {
    var idx = (pack.grades && pack.grades.length > 1 && pack.kind !== 'surface') ? gradeIndex(pack, ctx.targetGrade) : 0;
    if (pack.kind === 'surface') idx = 0;
    L = L[Math.min(idx, L.length - 1)];
    if (pack.grades && pack.grades.length > 1 && pack.kind !== 'surface') gl = pack.grades[idx];
  }
  if (L === null || L === undefined) return { type: item.type, none: true, label: '—', gradeLabel: gl };
  return { type: item.type === 'min' ? 'min' : 'max', limit: toDec(L), label: String(L), gradeLabel: gl };
}
function judge(lim, v) {
  if (lim.none) return 'nolimit';
  if (lim.type === 'range') return (cmpDec(v, lim.low) < 0 || cmpDec(v, lim.high) > 0) ? 'fail' : 'pass';
  if (lim.type === 'min') return cmpDec(v, lim.limit) < 0 ? 'fail' : 'pass';
  return cmpDec(v, lim.limit) > 0 ? 'fail' : 'pass';
}
function surfaceClass(pack, item, v, ctx) {
  if (item.type === 'range') return judge({ type: 'range', low: toDec(item.limits[0]), high: toDec(item.limits[1]) }, v) === 'pass' ? 0 : 5;
  if (item.type !== 'grades' && item.type !== 'grades-min') return null;
  var arr = limitArray(item, ctx.waterBody);
  for (var i = 0; i < arr.length; i++) {
    if (arr[i] == null) continue;
    var L = toDec(arr[i]);
    if (item.type === 'grades-min' ? cmpDec(v, L) >= 0 : cmpDec(v, L) <= 0) return i;
  }
  return arr.length;
}
var CLASS_NAMES = ['Ⅰ类', 'Ⅱ类', 'Ⅲ类', 'Ⅳ类', 'Ⅴ类', '劣Ⅴ类'];

function formatNd(style, dl) {
  var d = dl ? decToString(dl) : '';
  if (style === 'L') return d ? d + 'L' : 'ND';
  if (style === 'lt') return d ? '<' + d : 'ND';
  return 'ND';
}
function statValueForNd(mode, dl) {
  if (!dl) return '';
  if (mode === 'zero') return '0';
  var half = { neg: false, digits: dl.digits, scale: dl.scale + 1 };
  // divide by 2 exactly: multiply scale by... dividing by 2 = multiply digits? use: digits/2 if even else append
  if (dl.digits % 2n === 0n) half = { neg: false, digits: dl.digits / 2n, scale: dl.scale };
  else half = { neg: false, digits: dl.digits * 5n, scale: dl.scale + 1 };
  var s = decToString(half);
  return s;
}

/* ===================== Audit engine ===================== */
var ISSUE_TYPES = {
  BELOW_DL: { level: '严重', title: '低于检出限却直接报数值 / 未按未检出规则标记' },
  UNIT: { level: '严重', title: '非法定计量单位或与标准单位不匹配' },
  PRECISION: { level: '警告', title: '同项目不同样品的小数位数/有效位数不统一' },
  BOUNDARY: { level: '警告', title: '修约前/修约后判定结论不一致（临界超标提醒）' },
  INVALID: { level: '严重', title: '负值、空值或非数字格式错误' },
  EXCEED: { level: '超标', title: '超出标准限值' },
  UNKNOWN_ITEM: { level: '提示', title: '项目未在当前规则包中，未作达标判定' },
  ND_DL: { level: '警告', title: '未检出但缺少检出限，或检出限高于标准限值' },
  TIE: { level: '提示', title: '修约边界争议值（拟舍弃部分恰为 5，不同修约规则结果可能不同）' },
  BG: { level: '提示', title: '室外本底扣除说明' },
  BG_CLAMP: { level: '警告', title: '室内值低于室外本底，净值按 0 计' },
  RD: { level: '警告', title: '平行样相对偏差超过允许范围' }
};

var D100 = { neg: false, digits: 100n, scale: 0 };
function mulDec(a, b) { return { neg: a.neg !== b.neg, digits: a.digits * b.digits, scale: a.scale + b.scale }; }
function addDec(a, b) { var p = align(a, b); var sc = Math.max(a.scale, b.scale); var v = p[0] + p[1]; return { neg: v < 0n, digits: v < 0n ? -v : v, scale: sc }; }
function absDec(a) { return { neg: false, digits: a.digits, scale: a.scale }; }
function halfDec(a) { return a.digits % 2n === 0n ? { neg: a.neg, digits: a.digits / 2n, scale: a.scale } : { neg: a.neg, digits: a.digits * 5n, scale: a.scale + 1 }; }
function isRadon(item, name) { var n = normName(item ? item.name : name); return !!((item && item.noBackground) || /^氡/.test(n) || /^(rn|222rn)$/.test(n)); }
function inferRoom(row) {
  var r = String(row.room == null ? '' : row.room).trim();
  if (r) return r;
  var p = String(row.point == null ? '' : row.point).trim();
  if (!p) return String(row.id || '').trim() || '未分组';
  var m = /^(.*?)[\s\-—_－#]*[（(]?点\s*\d+[)）]?$/.exec(p);
  if (m && m[1].trim()) return m[1].trim();
  m = /^(.*?)[\-—_－#]\s*\d+$/.exec(p);
  if (m && m[1].trim()) return m[1].trim();
  return p;
}
function subDec(a, b) { var p = align(a, b); var sc = Math.max(a.scale, b.scale); var v = p[0] - p[1]; return { neg: v < 0n, digits: v < 0n ? -v : v, scale: sc }; }
function divideDec(a, b, places) {
  if (b.digits === 0n) return '—';
  var extra = 12;
  var num = a.digits * 10n ** BigInt(b.scale + places + extra);
  var den = b.digits * 10n ** BigInt(a.scale);
  var q = num / den;
  var d = { neg: a.neg !== b.neg, digits: q, scale: places + extra };
  return roundToPlaces(d, places, 'gb8170').text;
}

function audit(rows, pack, options) {
  var defGrade = (pack.grades || [])[pack.kind === 'surface' ? 2 : 0];
  var opt = Object.assign({ mode: 'gb8170', precision: 'decimals', places: 2, sig: 3, maxSig: 3, ndFormat: pack.defaultNdFormat || 'ND', ndStatMode: pack.defaultNdStatMode || 'half', waterBody: 'river', targetGrade: defGrade, bgSubtract: !!pack.bgSubtractDefault, rdThreshold: 20 }, options || {});
  var isAir = pack.medium === 'air';
  var results = [], issues = [];
  function addIssue(type, rowNo, row, detail, advice) {
    var t = ISSUE_TYPES[type];
    issues.push({ type: type, level: t.level, title: t.title, rowNo: rowNo, id: row ? row.id : '', point: row ? row.point : '', item: row ? row.item : '', detail: detail, advice: advice });
  }
  var byItem = {};
  rows.forEach(function (row, idx) {
    var rowNo = idx + 1;
    var res = { rowNo: rowNo, id: row.id, point: row.point, item: row.item, value: row.value, dl: row.dl, unit: row.unit, stdName: '', limitLabel: '—', rounded: '', reported: '', judgeRaw: '', judgeRounded: '', multiple: '', cls: '', clsIdx: null, status: 'ok', flags: [], statValue: '', room: inferRoom(row), bg: row.bg == null ? '' : row.bg, dup: row.dup == null ? '' : row.dup, net: '', bgNote: '', rd: '', evalDec: null, evalText: '' };
    results.push(res);
    var item = findItem(pack, row.item);
    if (item) res.stdName = item.name;
    var pv = parseValueCell(row.value);
    var dlStr = String(row.dl == null ? '' : row.dl).trim();
    var dlDec = dlStr ? parseDec(dlStr) : null;
    if (dlStr && !dlDec) { addIssue('INVALID', rowNo, row, '检出限“' + dlStr + '”不是有效数字', '请核对检出限填写'); res.flags.push('INVALID'); }
    if (pv.kind === 'empty') { addIssue('INVALID', rowNo, row, '测定值为空', '补齐测定值，或按未检出规则填写 ND / 检出限+L'); res.status = 'bad'; res.flags.push('INVALID'); res.judgeRaw = '无法判定'; return; }
    if (pv.kind === 'bad') { addIssue('INVALID', rowNo, row, '测定值“' + row.value + '”无法识别为数字或未检出标记', '请改为数字，或 ND、0.05L、<0.05 形式'); res.status = 'bad'; res.flags.push('INVALID'); res.judgeRaw = '无法判定'; return; }
    if (pv.kind === 'num' && pv.dec.neg) { addIssue('INVALID', rowNo, row, '测定值为负值 ' + pv.dec.raw, '浓度类结果不应为负，请回溯原始记录核查计算或录入错误'); res.status = 'bad'; res.flags.push('INVALID'); res.rounded = '—'; res.judgeRaw = '无法判定'; return; }
    if (dlDec && dlDec.neg) { addIssue('INVALID', rowNo, row, '检出限为负值', '请核对检出限'); res.flags.push('INVALID'); }

    var u = normUnit(row.unit);
    var unitBad = false;
    if (ILLEGAL_UNITS[u]) {
      if (isAir) addIssue('UNIT', rowNo, row, '单位“' + row.unit + '”为非法定计量单位', '空气中污染物浓度应使用法定计量单位' + (item && item.unit ? ' ' + item.unit : ' mg/m³、μg/m³') + ' 报出；ppm、ppb 不是法定计量单位，换算需依据温度、压力和摩尔质量并注明换算条件');
      else addIssue('UNIT', rowNo, row, '单位“' + row.unit + '”为非法定计量单位', '改为法定计量单位 ' + ILLEGAL_UNITS[u] + ' 等（ppm、ppb 不是法定计量单位；水溶液中 ppm≈mg/L、ppb≈μg/L）');
      res.flags.push('UNIT'); unitBad = true;
    } else if (item && item.unit && u && normUnit(item.unit) !== u) {
      var su = normUnit(item.unit);
      var hint = '';
      if (isAir) {
        if (/\/l$/.test(u)) hint = '；“' + row.unit + '”是水质（液体）单位，空气浓度应按体积计，请核对是否填错单位';
        else if ((u === 'ug/m3' && su === 'mg/m3') || (u === 'mg/m3' && su === 'ug/m3') || (u === 'ug/m3' && su === 'ng/m3') || (u === 'ng/m3' && su === 'ug/m3') || (u === 'mg/m3' && su === 'ng/m3') || (u === 'ng/m3' && su === 'mg/m3')) hint = '；请按数量级换算统一后再判定';
      } else hint = ((u === 'ug/l' && su === 'mg/l') || (u === 'mg/l' && su === 'ug/l')) ? '；μg/L 与 mg/L 相差 1000 倍，请换算统一后再判定' : '';
      addIssue('UNIT', rowNo, row, '单位“' + row.unit + '”与标准单位“' + item.unit + '”不一致', '换算为标准单位 ' + item.unit + hint);
      res.flags.push('UNIT'); unitBad = true;
    }

    var isNd = pv.kind === 'nd';
    var effDl = dlDec || (isNd && pv.dl ? pv.dl : null);
    var evalDec = (!isNd) ? pv.dec : null;
    var bgStr = String(row.bg == null ? '' : row.bg).trim();
    if (opt.bgSubtract && bgStr) {
      var bp = parseValueCell(bgStr);
      if (isRadon(item, row.item)) {
        res.bgNote = '氡不扣室外本底';
        addIssue('BG', rowNo, row, '氡不扣室外本底：氡按室内实测值 ' + pv.text + ' 直接判定', 'GB 55016-2021 第5.1.3条：除氡外，污染物浓度测量值均应为室内测量值扣除室外上风向本底值后的测量值');
      } else if (bp.kind === 'bad' || bp.kind === 'empty' || (bp.kind === 'num' && bp.dec.neg)) {
        addIssue('INVALID', rowNo, row, '室外本底值“' + bgStr + '”不是有效的非负数值', '请核对室外上风向本底值'); res.flags.push('INVALID');
      } else if (!isNd) {
        var bgVal = bp.kind === 'nd' ? (bp.dl || null) : bp.dec;
        if (bp.kind === 'nd' && !bgVal) { res.bgNote = '室外本底未检出且无检出限，未扣除'; }
        else {
          var net = subDec(pv.dec, bgVal);
          if (net.neg) {
            addIssue('BG_CLAMP', rowNo, row, '室内原值 ' + pv.dec.raw + ' 低于室外本底值 ' + decToString(bgVal) + '，净值按 0 计', '请复核室内/室外采样与分析记录；净值 = max(0, 室内原值 − 室外本底值)');
            res.flags.push('BG_CLAMP');
            net = { neg: false, digits: 0n, scale: 0 };
          }
          evalDec = net;
          res.net = decToString(net);
          res.bgNote = '净值 ' + res.net + ' = ' + pv.dec.raw + ' − ' + decToString(bgVal) + (bp.kind === 'nd' ? '（室外未检出，按检出限计）' : '');
        }
      }
    }
    res.evalText = evalDec ? decToString(evalDec) : '';
    res.bgApplied = !!(evalDec && pv.dec && evalDec !== pv.dec);
    if (!isNd) {
      var ropts = { mode: opt.mode, precision: opt.precision, places: opt.places, sig: opt.sig, maxSig: opt.maxSig };
      if (opt.precision === 'mdl') ropts.mdlAlignDecimals = effDl ? effDl.written.decimals : (pv.dec.written ? pv.dec.written.decimals : 2);
      if (!effDl) ropts.maxSig = 99;
      var rr = roundValue(evalDec, ropts);
      res.rounded = rr.text;
      if (rr.tie) {
        var altMode = opt.mode === 'halfup' ? 'gb8170' : 'halfup';
        var alt = roundValue(evalDec, Object.assign({}, ropts, { mode: altMode }));
        addIssue('TIE', rowNo, row, (res.bgApplied ? '净值 ' : '原始值 ') + decToString(evalDec) + ' 处于修约边界，当前规则修约为 ' + rr.text + (alt.text !== rr.text ? '；若按' + (altMode === 'halfup' ? '传统四舍五入' : 'GB/T 8170 五成双') + '则为 ' + alt.text : '（两种规则结果相同）'), '统一采用 GB/T 8170-2008 “四舍六入五成双”，并从原始值一次修约到位（第3章：不允许连续修约）');
        res.flags.push('TIE');
      }
      if (effDl && !effDl.neg && cmpDec(pv.dec, effDl) < 0) {
        addIssue('BELOW_DL', rowNo, row, '测定值 ' + pv.dec.raw + ' 低于检出限 ' + decToString(effDl) + '，却直接报出数值', '按未检出规则改报为 ' + formatNd(opt.ndFormat, effDl) + (opt.ndFormat === 'ND' ? '（HJ 630-2011 5.6.5.3）' : opt.ndFormat === 'L' ? '（HJ 91.1-2019 9.6.2 / HJ 164-2020 9.3.4）' : ''));
        res.flags.push('BELOW_DL'); res.isBelowDl = true;
      }
      var key = item ? item.name : normName(row.item);
      (byItem[key] = byItem[key] || []).push({ rowNo: rowNo, row: row, decimals: pv.dec.written.decimals, sig: pv.dec.written.sig });
    } else {
      res.isNd = true;
      res.rounded = formatNd(opt.ndFormat, effDl);
      res.statValue = statValueForNd(opt.ndStatMode, effDl);
      if (!effDl) { addIssue('ND_DL', rowNo, row, '报 ND（未检出）但未填检出限：HJ 630-2011 要求未检出结果同时给出方法检出限；缺少检出限时无法按 1/2 检出限参与统计，也无法判断检出限是否低于标准限值', '未检出结果应注明“ND”表示未检出，同时给出方法检出限值（HJ 630-2011 5.6.5.3）'); res.flags.push('ND_DL'); }
    }
    res.reported = res.rounded;

    if (!item) { addIssue('UNKNOWN_ITEM', rowNo, row, '项目“' + row.item + '”未在规则包“' + pack.name + '”中', '在规则包管理器中添加该指标及限值，或检查项目名称写法'); res.judgeRaw = '未判定'; return; }
    if (pack.kind === 'surface' && item.name === '总氮' && opt.waterBody !== 'lake') { res.judgeRaw = '河流不评价'; res.limitLabel = '仅湖、库'; return; }

    var lim = applicableLimit(pack, item, opt);
    res.limitLabel = lim.label + (lim.gradeLabel ? '（' + lim.gradeLabel + '）' : '');
    if (unitBad) { res.judgeRaw = '单位异常'; return; }
    if (lim.none) { res.judgeRaw = '无限值'; res.judgeRounded = '无限值'; return; }

    if (isNd) {
      if (!effDl) { res.judgeRaw = '未判定'; return; }
      if (lim.type === 'min') { res.judgeRaw = '未判定'; return; }
      var bound = lim.type === 'range' ? lim.high : lim.limit;
      if (cmpDec(effDl, bound) > 0) { addIssue('ND_DL', rowNo, row, '未检出，但检出限 ' + decToString(effDl) + ' 高于标准限值 ' + res.limitLabel, '检出限高于限值时无法证明达标，应选用检出限更低的方法'); res.judgeRaw = '无法判定'; res.flags.push('ND_DL'); }
      else res.judgeRaw = '达标';
      res.judgeRounded = res.judgeRaw;
      if (pack.kind === 'surface' && res.judgeRaw === '达标') { var ci = surfaceClass(pack, item, effDl, opt); if (ci != null) { res.clsIdx = ci; res.cls = CLASS_NAMES[ci]; } }
      return;
    }
    var jr = judge(lim, evalDec), jn = judge(lim, parseDec(res.rounded));
    res.judgeRaw = jr === 'fail' ? '超标' : '达标';
    res.judgeRounded = jn === 'fail' ? '超标' : '达标';
    if (jr !== jn) {
      addIssue('BOUNDARY', rowNo, row, (res.bgApplied ? '净值 ' + decToString(evalDec) : '原始值 ' + pv.dec.raw) + ' 判定为' + res.judgeRaw + '，修约后 ' + res.rounded + ' 判定为' + res.judgeRounded + '（限值 ' + res.limitLabel + '）', '以修约前的原始值与标准限值比较，不应修约后再与标准值进行比较；结论以原始值为准');
      res.flags.push('BOUNDARY');
    }
    if (jr === 'fail') {
      if (lim.type === 'max') {
        res.multiple = divideDec(subDec(evalDec, lim.limit), lim.limit, 2);
        if (res.multiple === '0.00') res.multiple = divideDec(subDec(evalDec, lim.limit), lim.limit, 4);
        addIssue('EXCEED', rowNo, row, (res.bgApplied ? '净值 ' + decToString(evalDec) + '（室内 ' + pv.dec.raw + ' − 室外本底）' : '原始值 ' + pv.dec.raw) + ' > 限值 ' + res.limitLabel + '，超标 ' + res.multiple + ' 倍', '复核原始记录与计算，超标结果按规定报告并标注');
      } else if (lim.type === 'min') {
        addIssue('EXCEED', rowNo, row, '原始值 ' + pv.dec.raw + ' < 限值 ' + res.limitLabel, '该指标为下限指标（低于限值即不达标），请复核');
      } else {
        addIssue('EXCEED', rowNo, row, '原始值 ' + pv.dec.raw + ' 超出范围 ' + res.limitLabel, '请复核');
      }
      res.flags.push('EXCEED'); res.status = 'fail';
    }
    if (pack.kind === 'surface') { var c2 = surfaceClass(pack, item, pv.dec, opt); if (c2 != null) { res.clsIdx = c2; res.cls = CLASS_NAMES[c2]; } }
    res.evalDec = evalDec;

    var dupStr = String(row.dup == null ? '' : row.dup).trim();
    if (dupStr) {
      var dp = parseValueCell(dupStr);
      if (dp.kind !== 'num' || dp.dec.neg) { addIssue('INVALID', rowNo, row, '平行样值“' + dupStr + '”不是有效的非负数值', '请核对平行样测定值'); res.flags.push('INVALID'); }
      else if (!isNd) {
        var sum = addDec(pv.dec, dp.dec);
        if (sum.digits === 0n) res.rd = '—';
        else {
          var rd = divideDec(mulDec(absDec(subDec(pv.dec, dp.dec)), D100), halfDec(sum), 1);
          res.rd = rd;
          var thr = parseDec(String(opt.rdThreshold == null ? 20 : opt.rdThreshold)) || parseDec('20');
          if (cmpDec(parseDec(rd), thr) > 0) {
            addIssue('RD', rowNo, row, '测定值 ' + pv.dec.raw + ' 与平行样 ' + dp.dec.raw + ' 的相对偏差 RD = ' + rd + '% > ' + decToString(thr) + '%', 'RD = |x1 − x2| ÷ [(x1 + x2) ÷ 2] × 100%（HJ/T 167-2004 4.7.6：测定值之差与平均值比较的相对偏差不得超过 20%）；请核查平行采样与分析过程，必要时复测');
            res.flags.push('RD');
          }
        }
      } else { res.rd = '—'; }
    }
  });

  var summary = buildRoomSummary(results, rows, pack, opt);

  Object.keys(byItem).forEach(function (k) {
    var list = byItem[k];
    if (list.length < 2) return;
    var decs = {};
    list.forEach(function (x) { decs[x.decimals] = 1; });
    if (Object.keys(decs).length > 1) {
      var desc = list.map(function (x) { return '第' + x.rowNo + '行 ' + x.row.value + '（' + x.decimals + ' 位小数）'; }).join('、');
      list.forEach(function (x) { results[x.rowNo - 1].flags.push('PRECISION'); });
      addIssue('PRECISION', list.map(function (x) { return x.rowNo; }).join(','), list[0].row, '项目“' + k + '”各样品原始小数位数不一致：' + desc, '同一项目按相同的小数位数/有效位数记录和报出，并与方法检出限的小数位数匹配');
    }
  });

  var judged = results.filter(function (r) { return r.judgeRaw === '达标' || r.judgeRaw === '超标'; });
  var pass = judged.filter(function (r) { return r.judgeRaw === '达标'; }).length;
  var anomalies = issues.filter(function (i) { return i.level === '严重' || i.level === '警告'; }).length;
  var worst = null;
  if (pack.kind === 'surface') results.forEach(function (r) { if (r.clsIdx != null && (worst == null || r.clsIdx > worst)) worst = r.clsIdx; });
  var order = { '严重': 0, '超标': 1, '警告': 2, '提示': 3 };
  issues.sort(function (a, b) { return order[a.level] - order[b.level]; });
  return {
    results: results, issues: issues, options: opt,
    summary: summary,
    kpi: { total: rows.length, judged: judged.length, pass: pass, passRate: judged.length ? (Math.round(pass * 1000 / judged.length) / 10).toFixed(1) + '%' : '—', exceed: judged.length - pass, anomalies: anomalies, worstClass: worst == null ? '—' : CLASS_NAMES[worst], issueCount: issues.length }
  };
}


/* ===================== v1.1 room / point summary ===================== */
function buildRoomSummary(results, rows, pack, opt) {
  var groups = {}, order = [];
  results.forEach(function (r) {
    var room = r.room || '未分组';
    if (!groups[room]) { groups[room] = []; order.push(room); }
    groups[room].push(r);
  });
  var multi = order.some(function (k) { var pts = {}; groups[k].forEach(function (r) { pts[r.point || r.id] = 1; }); return Object.keys(pts).length >= 2; });
  var hasRoomCol = rows.some(function (r) { return String(r.room || '').trim(); });
  var rooms = order.map(function (room) {
    var list = groups[room];
    var byItem = {}, io = [];
    list.forEach(function (r) {
      var key = r.stdName || r.item;
      if (!byItem[key]) { byItem[key] = []; io.push(key); }
      byItem[key].push(r);
    });
    var items = io.map(function (key) {
      var rs = byItem[key];
      var vals = [], exceed = 0, limit = null, limitLabel = rs[0].limitLabel, unit = rs[0].unit, ndNoDl = 0;
      rs.forEach(function (r) {
        if (r.judgeRaw === '超标') exceed++;
        if (r.isNd) {
          var pv0 = parseValueCell(r.value);
          var dl = parseDec(r.dl) || (pv0.dl || null);
          if (dl) vals.push(opt.ndStatMode === 'zero' ? parseDec('0') : halfDec(dl));
          else ndNoDl++;
        } else if (r.evalDec && r.judgeRaw !== '无法判定' && r.flags.indexOf('INVALID') < 0) vals.push(r.evalDec);
        if (!limit && r.stdName) { var it = findItem(pack, r.item); if (it) { var L = applicableLimit(pack, it, opt); if (!L.none && L.type === 'max') limit = L.limit; limitLabel = r.limitLabel; } }
      });
      var avg = null, avgText = '—', judge = '—', mult = '';
      if (vals.length) {
        var sum = vals.reduce(function (a, b) { return addDec(a, b); }, parseDec('0'));
        var q = sum.digits * 10n ** 12n / BigInt(vals.length);
        avg = { neg: false, digits: q, scale: sum.scale + 12 };
        avgText = roundToPlaces(avg, Math.max(3, Math.min(sum.scale + 1, 6)), 'gb8170').text;
        if (limit) {
          var fail = cmpDec(avg, limit) > 0;
          judge = fail ? '超标' : '达标';
          if (fail) { mult = divideDec(subDec(avg, limit), limit, 2); if (mult === '0.00') mult = divideDec(subDec(avg, limit), limit, 4); }
        }
      }
      if (ndNoDl) { judge = '无法统计'; mult = ''; }
      return { item: key, ndNoDl: ndNoDl, n: rs.length, avg: avgText, limitLabel: limitLabel, unit: unit, judge: judge, multiple: mult, exceed: exceed, rate: (exceed * 100 / rs.length).toFixed(1) + '%', ndCount: rs.filter(function (r) { return r.isNd; }).length };
    });
    var judgedItems = items.filter(function (x) { return x.judge === '达标' || x.judge === '超标'; });
    var pass = judgedItems.length ? judgedItems.every(function (x) { return x.judge === '达标'; }) : null;
    var incomplete = items.some(function (x) { return x.ndNoDl > 0; });
    if (incomplete && pass !== false) pass = null;
    var pts = {}; list.forEach(function (r) { pts[r.point || r.id] = 1; });
    return { room: room, points: Object.keys(pts), n: list.length, items: items, pass: pass, incomplete: incomplete };
  });
  var judgedRooms = rooms.filter(function (r) { return r.pass !== null; });
  var overall = judgedRooms.length ? (judgedRooms.every(function (r) { return r.pass; }) ? 'pass' : 'fail') : null;
  var incompleteRooms = rooms.filter(function (r) { return r.incomplete; }).map(function (r) { return r.room; });
  if (overall === 'pass' && incompleteRooms.length) overall = 'incomplete';
  return { show: multi || hasRoomCol || (pack.kind === 'indoor' && rooms.length > 0), rooms: rooms, overall: overall, failedRooms: judgedRooms.filter(function (r) { return !r.pass; }).map(function (r) { return r.room; }), incompleteRooms: incompleteRooms };
}

/* ===================== Sample datasets ===================== */
var SAMPLES = {
  s1: {
    name: '示例1：地表水断面批量监测（含未检出与超标）', pack: 'gb3838-2002', target: 'III', waterBody: 'river',
    rows: [
      ['DB-01', '上游对照断面', 'pH', '7.42', '', '无量纲'],
      ['DB-01', '上游对照断面', '溶解氧', '7.8', '0.2', 'mg/L'],
      ['DB-01', '上游对照断面', '高锰酸盐指数', '3.6', '0.5', 'mg/L'],
      ['DB-01', '上游对照断面', '化学需氧量', '14', '4', 'mg/L'],
      ['DB-01', '上游对照断面', '氨氮', '0.412', '0.025', 'mg/L'],
      ['DB-01', '上游对照断面', '总磷', '0.08', '0.01', 'mg/L'],
      ['DB-01', '上游对照断面', '石油类', 'ND', '0.01', 'mg/L'],
      ['DB-01', '上游对照断面', '挥发酚', '0.0003L', '0.0003', 'mg/L'],
      ['DB-02', '城区下游断面', 'pH', '7.65', '', '无量纲'],
      ['DB-02', '城区下游断面', '溶解氧', '4.6', '0.2', 'mg/L'],
      ['DB-02', '城区下游断面', '高锰酸盐指数', '6.8', '0.5', 'mg/L'],
      ['DB-02', '城区下游断面', '化学需氧量', '24', '4', 'mg/L'],
      ['DB-02', '城区下游断面', '五日生化需氧量', '4.3', '0.5', 'mg/L'],
      ['DB-02', '城区下游断面', '氨氮', '1.256', '0.025', 'mg/L'],
      ['DB-02', '城区下游断面', '总磷', '0.23', '0.01', 'mg/L'],
      ['DB-02', '城区下游断面', '总氮', '1.84', '0.05', 'mg/L'],
      ['DB-02', '城区下游断面', '汞', 'ND', '0.00004', 'mg/L'],
      ['DB-02', '城区下游断面', '铅', 'ND', '0.01', 'mg/L'],
      ['DB-02', '城区下游断面', '阴离子表面活性剂', '0.05L', '0.05', 'mg/L'],
      ['DB-02', '城区下游断面', '粪大肠菌群', '12000', '', '个/L']
    ]
  },
  s2: {
    name: '示例2：工业废水排放批量核对（GB 8978 一级）', pack: 'gb8978-1996', target: '一级', waterBody: 'river',
    rows: [
      ['FS-01', '总排放口', 'pH', '7.85', '', '无量纲'],
      ['FS-01', '总排放口', '悬浮物', '46', '4', 'mg/L'],
      ['FS-01', '总排放口', '化学需氧量', '86.5', '4', 'mg/L'],
      ['FS-01', '总排放口', '五日生化需氧量', '18.4', '0.5', 'mg/L'],
      ['FS-01', '总排放口', '氨氮', '12.6', '0.025', 'mg/L'],
      ['FS-01', '总排放口', '石油类', '3.42', '0.06', 'mg/L'],
      ['FS-01', '总排放口', '动植物油', '0.06L', '0.06', 'mg/L'],
      ['FS-01', '总排放口', '磷酸盐', '0.62', '0.01', 'mg/L'],
      ['FS-01', '总排放口', '挥发酚', 'ND', '0.01', 'mg/L'],
      ['FS-02', '车间排放口', '总汞', '0.00004L', '0.00004', 'mg/L'],
      ['FS-02', '车间排放口', '总镉', 'ND', '0.005', 'mg/L'],
      ['FS-02', '车间排放口', '六价铬', '0.128', '0.004', 'mg/L'],
      ['FS-02', '车间排放口', '总铅', '0.42', '0.01', 'mg/L'],
      ['FS-01', '总排放口', '氟化物', '11.8', '0.05', 'mg/L'],
      ['FS-01', '总排放口', '阴离子表面活性剂', '5.04', '0.05', 'mg/L'],
      ['FS-01', '总排放口', '硫化物', '0.42', '0.005', 'mg/L']
    ]
  },
  s3: {
    name: '示例3：报出前自查演示（故意埋入 6 类高频审核雷点）', pack: 'gb3838-2002', target: 'III', waterBody: 'river',
    rows: [
      ['SH-01', '桥下断面', '化学需氧量', '18.5', '4', 'ppm'],
      ['SH-01', '桥下断面', '汞', '0.00002', '0.00004', 'mg/L'],
      ['SH-01', '桥下断面', '氨氮', '0.5', '0.025', 'mg/L'],
      ['SH-02', '桥下断面', '氨氮', '0.456', '0.025', 'mg/L'],
      ['SH-02', '桥下断面', '总磷', '0.2004', '0.01', 'mg/L'],
      ['SH-02', '桥下断面', '高锰酸盐指数', '-1.2', '0.5', 'mg/L'],
      ['SH-01', '桥下断面', '锌', '45', '0.05', 'μg/L'],
      ['SH-02', '桥下断面', '锌', '0.06', '0.05', 'mg/L'],
      ['SH-01', '桥下断面', '五日生化需氧量', '3.25', '0.5', 'mg/L'],
      ['SH-02', '桥下断面', '溶解氧', '5.2', '0.2', 'mg/L'],
      ['SH-01', '桥下断面', 'pH', '7.3', '', '无量纲'],
      ['SH-02', '桥下断面', '石油类', 'ND', '0.01', 'mg/L']
    ]
  },
  s4: {
    name: '示例4：新房民用建筑竣工验收（GB 55016 Ⅰ类，含多点位房间、室外本底值、平行样与超标点）', pack: 'gb55016-2021', target: 'Ⅰ类', waterBody: 'river',
    header: ['样品编号', '点位', '房间', '项目', '测定值', '检出限', '单位', '室外本底值', '平行样值'],
    rows: [
      ['XF-01', '主卧-点1', '主卧', '甲醛', '0.092', '0.005', 'mg/m³', '0.018', '0.088'],
      ['XF-02', '主卧-点2', '主卧', '甲醛', '0.081', '0.005', 'mg/m³', '0.016', ''],
      ['XF-03', '次卧-点1', '次卧', '甲醛', '0.104', '0.005', 'mg/m³', '0.015', '0.070'],
      ['XF-04', '客厅-点1', '客厅', '甲醛', '0.066', '0.005', 'mg/m³', '0.012', '0.064'],
      ['XF-05', '客厅-点2', '客厅', '甲醛', '0.058', '0.005', 'mg/m³', '0.012', ''],
      ['XF-01', '主卧-点1', '主卧', '苯', '0.021', '0.005', 'mg/m³', '0.004', ''],
      ['XF-03', '次卧-点1', '次卧', '苯', 'ND', '0.005', 'mg/m³', 'ND', ''],
      ['XF-04', '客厅-点1', '客厅', '苯', '0.012', '0.005', 'mg/m³', '0.003', ''],
      ['XF-01', '主卧-点1', '主卧', '甲苯', '0.082', '0.005', 'mg/m³', '0.020', '0.079'],
      ['XF-04', '客厅-点1', '客厅', '甲苯', '0.051', '0.005', 'mg/m³', '0.010', ''],
      ['XF-01', '主卧-点1', '主卧', '二甲苯', '0.064', '0.005', 'mg/m³', '0.011', ''],
      ['XF-01', '主卧-点1', '主卧', 'TVOC', '0.52', '0.01', 'mg/m³', '0.10', ''],
      ['XF-03', '次卧-点1', '次卧', 'TVOC', '0.61', '0.01', 'mg/m³', '0.09', '0.58'],
      ['XF-04', '客厅-点1', '客厅', 'TVOC', '0.39', '0.01', 'mg/m³', '0.08', ''],
      ['XF-01', '主卧-点1', '主卧', '氨', '0.112', '0.01', 'mg/m³', '0.030', ''],
      ['XF-04', '客厅-点1', '客厅', '氨', '0.024', '0.01', 'mg/m³', '0.041', ''],
      ['XF-01', '主卧-点1', '主卧', '氡', '118', '5', 'Bq/m³', '42', ''],
      ['XF-03', '次卧-点1', '次卧', '氡', '162', '5', 'Bq/m³', '38', ''],
      ['XF-04', '客厅-点1', '客厅', '氡', '96', '5', 'ppm', '35', '']
    ]
  }
};
function sampleRows(key) { return SAMPLES[key].rows.map(function (r) { return SAMPLES[key].header ? { id: r[0], point: r[1], room: r[2], item: r[3], value: r[4], dl: r[5], unit: r[6], bg: r[7], dup: r[8] } : { id: r[0], point: r[1], item: r[2], value: r[3], dl: r[4], unit: r[5], room: '', bg: '', dup: '' }; }); }


/* ===================== v1.2 automatic rule-pack detection ===================== */
var AIR_SIGNALS = ['甲醛', '苯', '甲苯', '二甲苯', 'TVOC', '总挥发性有机化合物', '总挥发性有机物', '氡', 'PM2.5', 'PM10', 'PM₂.₅', 'PM₁₀', '三氯乙烯', '四氯乙烯', '苯并[a]芘', '细菌总数'];
var AIR_UNITS = ['mg/m3', 'ug/m3', 'bq/m3', 'ng/m3', 'cfu/m3'];
var SURFACE_ITEMS = ['溶解氧', 'DO', '高锰酸盐指数', 'CODMn', '总氮', 'TN', '粪大肠菌群'];
var SURFACE_NAMES = ['断面', '河', '湖', '库', '地表水'];
var WW_ITEMS = ['悬浮物', 'SS', 'TSS', '动植物油', '磷酸盐', '总铬'];
var WW_NAMES = ['排放口', '排污', '废水', '污水', '排口', '总排'];
var ACCEPT_NAMES = ['主卧', '次卧', '客厅', '验收', 'Ⅰ类', 'Ⅱ类', 'I类', 'II类', '竣工', '儿童房', '书房', '卧室', '厨房'];

function detectBestRulePack(rows, packs, meta) {
  meta = meta || {};
  rows = Array.isArray(rows) ? rows : [];
  packs = Array.isArray(packs) ? packs : [];
  var items = [], seen = {};
  rows.forEach(function (r) { var n = normName(r && r.item); if (n && !seen[n]) { seen[n] = true; items.push(String(r.item)); } });
  var total = items.length;
  if (!total || !packs.length) return null;
  var nameText = rows.map(function (r) { return [r.id, r.point, r.room].join(' '); }).join(' ') + ' ' + (meta.text || '');
  var nameN = nameText.normalize('NFKC');
  var units = rows.map(function (r) { return normUnit(r.unit); });
  var hasBg = rows.some(function (r) { return String(r.bg == null ? '' : r.bg).trim() !== ''; });

  function itemIn(list, it) { var n = normName(it); return list.some(function (x) { return normName(x) === n; }); }
  var airItems = items.filter(function (it) { return itemIn(AIR_SIGNALS, it); });
  var airUnit = units.some(function (u) { return AIR_UNITS.indexOf(u) >= 0; });
  var surfItems = items.filter(function (it) { return itemIn(SURFACE_ITEMS, it); });
  var wwItems = items.filter(function (it) { return itemIn(WW_ITEMS, it); });
  var surfNames = SURFACE_NAMES.filter(function (s) { return nameN.indexOf(s) >= 0; });
  var wwNames = WW_NAMES.filter(function (s) { return nameN.indexOf(s) >= 0; });
  var acceptNames = ACCEPT_NAMES.filter(function (s) { return nameN.indexOf(s.normalize('NFKC')) >= 0; });
  var waterUnit = units.some(function (u) { return /\/l$/.test(u); });

  var scores = packs.map(function (p) {
    var matched = items.filter(function (it) { return !!findItem(p, it); });
    return { pack: p, id: p.id, matched: matched.length, total: total, ratio: matched.length / total, bonus: 0, reasons: [] };
  });
  function byId(id) { return scores.find(function (s) { return s.id === id; }); }
  var isAir = (airItems.length > 0 || airUnit) && !waterUnit;
  var domain = null;
  if (isAir) {
    domain = 'air';
    var accept = hasBg || acceptNames.length > 0;
    var pref = byId(accept ? 'gb55016-2021' : 'gb18883-2022');
    var other = byId(accept ? 'gb18883-2022' : 'gb55016-2021');
    if (pref) pref.bonus += 3;
    if (other) other.bonus += 1;
    var why = [];
    if (airItems.length) why.push('室内空气指标 ' + airItems.join('、'));
    if (airUnit) why.push('空气单位 mg/m³、Bq/m³ 等');
    scores.forEach(function (s) { if (s.pack.medium === 'air' || s.id === 'gb18883-2022' || s.id === 'gb55016-2021') s.reasons = s.reasons.concat(why); });
    if (pref) {
      if (hasBg) pref.reasons.push('检测到室外本底列');
      if (acceptNames.length) pref.reasons.push('点位/房间含“' + acceptNames.join('、') + '”');
      if (!accept) pref.reasons.push('无室外本底列与验收/房间信号');
    }
  } else {
    var surfScore = surfItems.length * 2 + surfNames.length * 2;
    var wwScore = wwItems.length * 2 + wwNames.length * 2;
    var s38 = byId('gb3838-2002'), s97 = byId('gb8978-1996');
    if (surfScore > wwScore) {
      domain = 'surface';
      if (s38) { s38.bonus += 3; if (surfItems.length) s38.reasons.push('地表水特征指标 ' + surfItems.join('、')); if (surfNames.length) s38.reasons.push('点位含“' + surfNames.join('、') + '”'); }
    } else if (wwScore > surfScore) {
      domain = 'wastewater';
      if (s97) { s97.bonus += 3; if (wwItems.length) s97.reasons.push('废水特征指标 ' + wwItems.join('、')); if (wwNames.length) s97.reasons.push('点位含“' + wwNames.join('、') + '”'); }
    } else if (surfScore > 0) {
      domain = 'water-tie';
    }
  }
  scores.forEach(function (s) { s.score = s.ratio * 10 + s.bonus; });
  var builtins = scores.filter(function (s) { return s.pack.builtin !== false; });
  var customs = scores.filter(function (s) { return s.pack.builtin === false; });
  var bestBuiltinMatch = builtins.reduce(function (m, s) { return Math.max(m, s.matched); }, 0);
  var bestCustom = customs.slice().sort(function (a, b) { return b.matched - a.matched || b.score - a.score; })[0];
  var chosen = null;
  if (bestCustom && bestCustom.matched > bestBuiltinMatch) {
    chosen = bestCustom; chosen.reasons.push('自定义规则包命中指标数高于内置规则包');
  } else {
    var pool = scores.filter(function (s) { return s.matched > 0; });
    if (!pool.length) return { packId: null, scores: scores, domain: domain, reason: '未命中任何规则包指标' };
    pool.sort(function (a, b) { return b.score - a.score || b.matched - a.matched || (a.pack.builtin === false) - (b.pack.builtin === false); });
    chosen = pool[0];
    if (!domain && meta.currentPackId) {
      var cur = pool.find(function (s) { return s.id === meta.currentPackId; });
      if (cur && cur.score === chosen.score) chosen = cur;
    }
  }
  return { packId: chosen.id, pack: chosen.pack, matched: chosen.matched, total: total, domain: domain, hasBg: hasBg,
    reasons: chosen.reasons, enableBg: chosen.id === 'gb55016-2021' && hasBg, scores: scores.map(function (s) { return { id: s.id, matched: s.matched, score: s.score }; }) };
}
root.EnvAudit = {
  version: '1.2',
  parseDec: parseDec, decToString: decToString, cmpDec: cmpDec, roundToPlaces: roundToPlaces, roundSig: roundSig, roundValue: roundValue,
  roundCorrelation: roundCorrelation, builtinPacks: builtinPacks, validatePack: validatePack, parsePackJson: parsePackJson,
  parseTable: parseTable, decodeBytes: decodeBytes, inferRoom: inferRoom, parseValueCell: parseValueCell, findItem: findItem, audit: audit,
  SAMPLES: SAMPLES, detectBestRulePack: detectBestRulePack, sampleRows: sampleRows, ISSUE_TYPES: ISSUE_TYPES, formatNd: formatNd, CLASS_NAMES: CLASS_NAMES
};
})(typeof window !== 'undefined' ? window : globalThis);
