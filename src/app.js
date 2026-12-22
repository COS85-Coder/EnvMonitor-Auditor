(function () {
'use strict';
var E = window.EnvAudit;
var $ = function (id) { return document.getElementById(id); };
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
var LS_KEY = 'envmonitor-auditor-packs-v1';
var LS_SET = 'envmonitor-auditor-settings-v1';

var state = { packs: [], custom: {}, rows: [], packId: 'gb3838-2002', last: null, editPackId: null, sampleKey: null, autoMatch: null };

function loadStore() {
  try { var s = JSON.parse(localStorage.getItem(LS_KEY) || '{}'); if (s && typeof s === 'object') state.custom = s; } catch (e) { state.custom = {}; }
}
function saveStore() { try { localStorage.setItem(LS_KEY, JSON.stringify(state.custom)); } catch (e) { toast('本机存储不可用，修改仅在本次打开有效'); } }
function rebuildPacks() {
  var b = E.builtinPacks();
  var list = b.map(function (p) { if (state.custom[p.id]) { var c = JSON.parse(JSON.stringify(state.custom[p.id])); c.builtin = true; c.modified = true; return c; } p.builtin = true; return p; });
  Object.keys(state.custom).forEach(function (id) { if (!b.some(function (p) { return p.id === id; })) { var c = JSON.parse(JSON.stringify(state.custom[id])); c.builtin = false; list.push(c); } });
  state.packs = list;
}
function getPack(id) { return state.packs.find(function (p) { return p.id === id; }) || state.packs[0]; }

var toastTimer;
function toast(msg) { var t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200); }

/* ---------- tabs ---------- */
document.querySelectorAll('nav.tabs button').forEach(function (b) {
  b.addEventListener('click', function () {
    document.querySelectorAll('nav.tabs button').forEach(function (x) { x.setAttribute('aria-selected', x === b ? 'true' : 'false'); });
    document.querySelectorAll('.panel').forEach(function (p) { p.classList.remove('active'); });
    $('panel-' + b.dataset.tab).classList.add('active');
    if (b.dataset.tab === 'packs') renderPackManager();
  });
});

/* ---------- settings ---------- */
function fillPackSelect() {
  var sel = $('packSel'); var cur = state.packId;
  sel.innerHTML = state.packs.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + (p.modified ? '（已修改）' : '') + '</option>'; }).join('');
  if (state.packs.some(function (p) { return p.id === cur; })) sel.value = cur; else state.packId = state.packs[0].id;
}
function fillGradeSelect(keep) {
  var p = getPack(state.packId); var sel = $('gradeSel'); var prev = keep ? sel.value : null;
  var g = p.grades && p.grades.length ? p.grades : ['默认'];
  sel.innerHTML = g.map(function (x) { return '<option value="' + esc(x) + '">' + esc(p.kind === 'surface' ? x + ' 类' : x) + '</option>'; }).join('');
  $('gradeLabel').textContent = p.kind === 'surface' ? '目标水质类别' : p.kind === 'wastewater' ? '排放标准级别' : (p.kind === 'indoor' && g.length > 1) ? '民用建筑类别' : '限值级别';
  $('gradeWrap').style.display = g.length > 1 ? '' : 'none';
  $('wbWrap').style.display = p.kind === 'surface' ? '' : 'none';
  if (prev && g.indexOf(prev) >= 0) sel.value = prev; else sel.value = p.kind === 'surface' ? (g[2] || g[0]) : g[0];
  $('citeBox').textContent = (p.purpose ? '用途：' + p.purpose + '　|　' : '') + '依据：' + (p.citation || p.name) + (p.region ? '　|　' + p.region : '');
  $('bgChk').checked = !!p.bgSubtractDefault;
  $('ndSel').value = p.defaultNdFormat || 'ND';
  $('statSel').value = p.defaultNdStatMode || 'half';
}
function updatePrecVisibility() {
  var v = $('precSel').value;
  $('placesWrap').style.display = v === 'decimals' ? '' : 'none';
  $('sigWrap').style.display = v === 'sig' ? '' : 'none';
}
function currentOptions() {
  var prec = $('precSel').value;
  var o = { mode: $('modeSel').value, precision: prec, places: parseInt($('placesIn').value, 10) || 0, sig: parseInt($('sigIn').value, 10) || 3, maxSig: 3, ndFormat: $('ndSel').value, ndStatMode: $('statSel').value, waterBody: $('wbSel').value, targetGrade: $('gradeSel').value, bgSubtract: $('bgChk').checked, rdThreshold: parseFloat($('rdIn').value) };
  if (prec === 'keep') { o.precision = 'decimals'; o.keepOriginal = true; }
  return o;
}

/* ---------- input table ---------- */
function renderInput() {
  var tb = $('inputTable').querySelector('tbody');
  if (!state.rows.length) { tb.innerHTML = '<tr><td colspan="11" class="empty">暂无数据：可粘贴 Excel 内容、导入 CSV，或点击上方示例</td></tr>'; return; }
  tb.innerHTML = state.rows.map(function (r, i) {
    var f = function (k, cls) { return '<td class="' + (cls || '') + '"><input data-i="' + i + '" data-k="' + k + '" value="' + esc(r[k]) + '" aria-label="' + k + '"></td>'; };
    return '<tr><td class="n muted">' + (i + 1) + '</td>' + f('id') + f('point') + f('room') + f('item') + f('value', 'n') + f('dl', 'n') + f('unit') + f('bg', 'n') + f('dup', 'n') + '<td><button class="btn sm danger" data-del="' + i + '" title="删除此行">×</button></td></tr>';
  }).join('');
}
$('inputTable').addEventListener('input', function (e) {
  var t = e.target; if (!t.dataset || t.dataset.i === undefined) return;
  state.rows[+t.dataset.i][t.dataset.k] = t.value; compute();
});
$('inputTable').addEventListener('click', function (e) {
  var b = e.target.closest('[data-del]'); if (!b) return;
  state.rows.splice(+b.dataset.del, 1); renderInput(); compute();
});
function setAutoHint(html) {
  var el = $('autoHint'); if (!el) return;
  el.innerHTML = html || ''; el.hidden = !html;
}
function autoMatchOnImport() {
  state.autoMatch = null;
  var chk = $('autoMatchChk');
  if (chk && !chk.checked) { setAutoHint(''); return; }
  if (!state.rows.length) { setAutoHint(''); return; }
  var det = E.detectBestRulePack(state.rows, state.packs, { currentPackId: state.packId });
  if (!det || !det.packId) { setAutoHint(''); return; }
  var p = getPack(det.packId);
  var changed = state.packId !== det.packId;
  state.packId = det.packId; fillPackSelect(); fillGradeSelect(false);
  if (det.packId === 'gb55016-2021') $('bgChk').checked = true;
  state.autoMatch = det;
  var why = ['命中 ' + det.matched + '/' + det.total + ' 项'].concat(det.reasons || []);
  if (det.packId === 'gb55016-2021') why.push('已开启室外本底扣除');
  setAutoHint('已自动匹配为「' + esc(p.name) + '」（' + esc(why.join('、')) + '；可在上方随时手动切换）');
  if (changed) toast('已自动匹配规则包：' + p.name);
}
function loadText(text, source, autoMatch) {
  var p = E.parseTable(text);
  state.rows = p.rows;
  if (autoMatch) autoMatchOnImport(); else { state.autoMatch = null; setAutoHint(''); }
  $('parseInfo').textContent = source + '：识别到 ' + p.rows.length + ' 行，分隔符 ' + p.delimiter + (p.hasHeader ? '，已识别表头' : '，按列顺序读取');
  renderInput(); compute();
}
$('parseBtn').addEventListener('click', function () { state.sampleKey = null; loadText($('pasteArea').value, '粘贴内容', true); });
$('csvFile').addEventListener('change', function (e) {
  var f = e.target.files[0]; if (!f) return;
  var rd = new FileReader();
  rd.onload = function () { var d = E.decodeBytes(rd.result); state.sampleKey = null; loadText(d.text, 'CSV 文件（' + d.encoding + '）', true); };
  rd.onerror = function () { toast('文件读取失败'); };
  rd.readAsArrayBuffer(f); e.target.value = '';
});
$('addRowBtn').addEventListener('click', function () { state.rows.push({ id: '', point: '', room: '', item: '', value: '', dl: '', unit: '', bg: '', dup: '' }); renderInput(); compute(); var ins = $('inputTable').querySelectorAll('tbody input[data-k=item]'); if (ins.length) ins[ins.length - 1].focus(); });
$('clearBtn').addEventListener('click', function () { state.rows = []; state.sampleKey = null; $('pasteArea').value = ''; $('parseInfo').textContent = ''; setAutoHint(''); renderInput(); compute(); });
document.querySelectorAll('[data-sample]').forEach(function (b) {
  b.addEventListener('click', function () { loadSample(b.dataset.sample); });
});
function loadSample(key) {
  var s = E.SAMPLES[key];
  state.sampleKey = key;
  state.packId = s.pack; fillPackSelect(); fillGradeSelect(false);
  $('gradeSel').value = s.target; $('wbSel').value = s.waterBody;
  state.rows = E.sampleRows(key);
  $('parseInfo').textContent = s.name + '：' + state.rows.length + ' 行';
  setAutoHint('');
  renderInput(); compute();
}

/* ---------- compute & render ---------- */
function compute() {
  if (!state.rows.length) { $('resultArea').hidden = true; state.last = null; return; }
  var pack = getPack(state.packId);
  var opt = currentOptions();
  var rows = state.rows;
  var out;
  if (opt.keepOriginal) {
    // per-row: keep written decimals
    out = E.audit(rows, pack, Object.assign({}, opt, { precision: 'decimals', places: 0 }));
    rows.forEach(function (r, i) {
      var pv = E.parseValueCell(r.value);
      if (pv.kind === 'num' && !pv.dec.neg) {
        var res = out.results[i];
        res.rounded = E.roundValue(pv.dec, { mode: 'trunc', precision: 'decimals', places: pv.dec.written.decimals }).text;
        res.reported = res.rounded;
        if (res.judgeRaw === '达标' || res.judgeRaw === '超标') res.judgeRounded = res.judgeRaw;
      }
    });
    out.issues = out.issues.filter(function (x) { return x.type !== 'TIE' && x.type !== 'BOUNDARY'; });
    out.results.forEach(function (r) { r.flags = r.flags.filter(function (f) { return f !== 'TIE' && f !== 'BOUNDARY'; }); });
    out.kpi.anomalies = out.issues.filter(function (i) { return i.level === '严重' || i.level === '警告'; }).length;
  } else out = E.audit(rows, pack, opt);
  state.last = { out: out, pack: pack };
  renderResults(out, pack);
}
function judgeTag(j) {
  if (j === '达标') return '<span class="tag pass">达标</span>';
  if (j === '超标') return '<span class="tag fail">超标</span>';
  return '<span class="tag na">' + esc(j || '—') + '</span>';
}
var FLAG_LABEL = { BELOW_DL: '低于检出限', UNIT: '单位', PRECISION: '位数不一', BOUNDARY: '修约边界', INVALID: '数据错误', EXCEED: '超标', UNKNOWN_ITEM: '未收录', ND_DL: '检出限', TIE: '修约争议', BG: '氡不扣本底', BG_CLAMP: '本底高于室内', RD: '平行样偏差' };
function renderResults(out, pack) {
  $('resultArea').hidden = false;
  var k = out.kpi;
  var kp = [
    ['总记录数', k.total, ''],
    ['达标率', k.passRate, 'ok'],
    ['超标项', k.exceed, k.exceed ? 'bad' : 'ok'],
    ['自查异常数', k.anomalies, k.anomalies ? 'warn' : 'ok']
  ];
  if (pack.kind === 'surface') kp.push(['地表水综合类别', k.worstClass, k.worstClass === '劣Ⅴ类' ? 'bad' : 'teal']);
  else kp.push(['自查问题总数', k.issueCount, 'teal']);
  $('kpis').innerHTML = kp.map(function (x) { return '<div class="kpi ' + x[2] + '"><div class="k">' + x[0] + '</div><div class="v">' + esc(x[1]) + '</div></div>'; }).join('');
  $('kpis').style.gridTemplateColumns = '';

  var cnt = { '严重': 0, '超标': 0, '警告': 0, '提示': 0 };
  out.issues.forEach(function (i) { cnt[i.level]++; });
  $('issueSummary').textContent = out.issues.length ? '严重 ' + cnt['严重'] + ' · 超标 ' + cnt['超标'] + ' · 警告 ' + cnt['警告'] + ' · 提示 ' + cnt['提示'] : '';
  $('issues').innerHTML = out.issues.length ? out.issues.map(function (i) {
    return '<div class="issue lv-' + i.level + '" data-type="' + i.type + '"><div><span class="tag ' + i.level + '">' + i.level + '</span></div><div class="loc">第 ' + esc(i.rowNo) + ' 行' + (i.id ? '<br>' + esc(i.id) : '') + '</div><div class="body"><div class="t">' + esc(i.title) + (i.item ? ' <span class="muted">· ' + esc(i.item) + '</span>' : '') + '</div><div class="d">' + esc(i.detail) + '</div><div class="a"><b>处理建议：</b>' + esc(i.advice) + '</div></div></div>';
  }).join('') : '<div class="empty">未发现自查问题</div>';

  var surface = pack.kind === 'surface';
  document.querySelectorAll('.clsCol').forEach(function (x) { x.style.display = surface ? '' : 'none'; });
  var showAir = pack.medium === 'air' || out.results.some(function (r, i) { var src = state.rows[i] || {}; return String(r.bg || '').trim() || String(r.dup || '').trim() || String(src.room || '').trim(); });
  document.querySelectorAll('.airCol').forEach(function (x) { x.style.display = showAir ? '' : 'none'; });
  renderRoomSummary(out, pack);
  $('resultTable').querySelector('tbody').innerHTML = out.results.map(function (r) {
    var cls = r.flags.indexOf('EXCEED') >= 0 || r.flags.indexOf('INVALID') >= 0 ? 'hl-fail' : (r.flags.some(function (f) { return f === 'UNIT' || f === 'BELOW_DL' || f === 'BOUNDARY' || f === 'PRECISION' || f === 'ND_DL'; }) ? 'hl-warn' : '');
    var flags = r.flags.filter(function (f, i, a) { return a.indexOf(f) === i; }).map(function (f) { var lv = E.ISSUE_TYPES[f].level; return '<span class="tag ' + lv + '">' + esc(FLAG_LABEL[f] || f) + '</span>'; }).join(' ');
    var reported = r.isNd ? '<span class="tag nd">' + esc(r.rounded) + '</span>' : esc(r.rounded);
    return '<tr class="' + cls + '"><td class="n">' + r.rowNo + '</td><td>' + esc(r.id) + '</td><td>' + esc(r.point) + '</td>' + (showAir ? '<td>' + esc(r.room) + '</td>' : '') + '<td>' + esc(r.item) + '</td>' + '<td class="n">' + esc(r.value) + '</td>' + (showAir ? '<td class="n">' + esc(r.bg) + '</td><td class="n" title="' + esc(r.bgNote) + '">' + esc(r.bgApplied ? r.net : (r.bgNote === '氡不扣室外本底' ? '不扣' : '')) + '</td>' : '') + '<td class="n">' + esc(r.dl) + '</td><td>' + esc(r.unit) + '</td><td class="n">' + reported + '</td><td class="n">' + esc(r.limitLabel) + '</td><td>' + judgeTag(r.judgeRaw) + (r.judgeRounded && r.judgeRounded !== r.judgeRaw && (r.judgeRaw === '达标' || r.judgeRaw === '超标') ? ' <span class="muted">修约后' + esc(r.judgeRounded) + '</span>' : '') + '</td><td class="n">' + esc(r.multiple) + '</td>' + (surface ? '<td>' + esc(r.cls || '—') + '</td>' : '') + '<td class="n">' + esc(r.isNd ? r.statValue : '') + '</td>' + (showAir ? '<td class="n">' + esc(r.dup) + '</td><td class="n">' + (r.rd && r.rd !== '—' ? esc(r.rd) + '%' : esc(r.rd)) + '</td>' : '') + '<td>' + flags + '</td></tr>';
  }).join('');
  $('resultSummary').textContent = pack.name + (pack.kind === 'surface' ? ' · 目标 ' + out.options.targetGrade + ' 类 · ' + (out.options.waterBody === 'lake' ? '湖、库' : '河流') : pack.kind === 'wastewater' ? ' · ' + out.options.targetGrade + '标准' : pack.kind === 'indoor' && pack.grades && pack.grades.length > 1 ? ' · ' + out.options.targetGrade + '民用建筑' : '');
  if (out.options.bgSubtract) $('resultSummary').textContent += ' · 已扣除室外本底（氡除外）';
  $('printHead').textContent = '自查报告 · ' + pack.name + ' · ' + today();
}


/* ---------- v1.1 room summary ---------- */
function renderRoomSummary(out, pack) {
  var sm = out.summary; var card = $('roomCard');
  if (!sm || !sm.show) { card.hidden = true; return; }
  card.hidden = false;
  var indoor = pack.kind === 'indoor';
  var ob = $('overallBox');
  if (sm.overall === 'pass') ob.innerHTML = '<div class="overall pass"><b>' + (indoor ? '整套房综合结论：合格' : '整批综合结论：合格') + '</b>　所有' + (indoor ? '房间' : '分组') + '各项目平均值均符合限值。</div>';
  else if (sm.overall === 'fail') ob.innerHTML = '<div class="overall fail"><b>' + (indoor ? '整套房综合结论：不合格' : '整批综合结论：不合格') + '</b>　' + esc(sm.failedRooms.join('、')) + ' 不合格，' + (indoor ? '需加倍抽样复检' : '请复核相关点位') + '。</div>';
  else if (sm.overall === 'incomplete') ob.innerHTML = '<div class="overall fail"><b>' + (indoor ? '整套房综合结论：无法判定' : '整批综合结论：无法判定') + '</b>　' + esc((sm.incompleteRooms || []).join('、')) + ' 有未检出点未填检出限，无法按 1/2 检出限统计平均值，请补齐检出限后重新判定。</div>';
  else ob.innerHTML = '';
  $('roomSummaryNote').textContent = sm.rooms.length + ' 个' + (indoor ? '房间/区域' : '分组');
  $('roomSummary').innerHTML = '<div class="room-grid">' + sm.rooms.map(function (rm) {
    var st = rm.pass === null ? '<span class="tag na">' + (rm.incomplete ? '无法判定' : '未判定') + '</span>' : rm.pass ? '<span class="tag pass">合格</span>' : '<span class="tag fail">不合格</span>';
    return '<div class="room' + (rm.pass === false ? ' bad' : '') + '"><div class="room-h"><b>' + esc(rm.room) + '</b><span class="muted">' + esc(rm.points.join('、')) + '</span>' + st + '</div>' +
      '<div class="scroll"><table class="room-t"><thead><tr><th>项目</th><th class="n">点数</th><th class="n">平均值</th><th class="n">限值</th><th>判定</th><th class="n">超标倍数</th><th class="n">超标点</th><th class="n">超标率</th></tr></thead><tbody>' +
      rm.items.map(function (x) { return '<tr' + (x.judge === '超标' ? ' class="hl-fail"' : '') + '><td>' + esc(x.item) + '</td><td class="n">' + x.n + (x.ndCount ? '<span class="muted">（ND ' + x.ndCount + '）</span>' : '') + '</td><td class="n">' + esc(x.avg) + (x.ndNoDl ? '<span class="muted" title="有未检出点未填检出限，平均值仅按其余点计算">*</span>' : '') + '</td><td class="n">' + esc(x.limitLabel) + '</td><td>' + judgeTag(x.judge) + (x.ndNoDl ? '<div class="muted">' + x.ndNoDl + ' 个 ND 未填检出限</div>' : '') + '</td><td class="n">' + esc(x.multiple) + '</td><td class="n">' + x.exceed + '/' + x.n + '</td><td class="n">' + esc(x.rate) + '</td></tr>'; }).join('') +
      '</tbody></table></div></div>';
  }).join('') + '</div>';
}

/* ---------- export ---------- */
function resultMatrix() {
  var L = state.last; var surface = L.pack.kind === 'surface';
  var air = L.pack.medium === 'air' || L.out.results.some(function (r) { return String(r.bg || '').trim() || String(r.dup || '').trim(); });
  var head = ['序号', '样品编号', '点位'].concat(air ? ['房间'] : []).concat(['项目', '原始测定值']).concat(air ? ['室外本底值', '净值（扣本底）'] : []).concat(['检出限', '单位', '修约/报出值', '标准限值', '判定（按原始值）', '超标倍数']);
  if (surface) head.push('单因子类别');
  head.push('未检出统计值');
  if (air) head.push('平行样值', '平行样相对偏差RD(%)');
  head.push('自查标记');
  var body = L.out.results.map(function (r) {
    var row = [r.rowNo, r.id, r.point].concat(air ? [r.room] : []).concat([r.item, r.value]).concat(air ? [r.bg, r.bgApplied ? r.net : (r.bgNote === '氡不扣室外本底' ? '氡不扣室外本底' : '')] : []).concat([r.dl, r.unit, r.rounded, r.limitLabel, r.judgeRaw, r.multiple]);
    if (surface) row.push(r.cls || '');
    row.push(r.isNd ? r.statValue : '');
    if (air) row.push(r.dup, r.rd);
    row.push(r.flags.filter(function (f, i, a) { return a.indexOf(f) === i; }).map(function (f) { return '[' + E.ISSUE_TYPES[f].level + ']' + FLAG_LABEL[f]; }).join('；'));
    return row;
  });
  return { head: head, body: body };
}
function today() { var d = new Date(); return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0'); }
function download(name, content, mime) {
  var blob = new Blob([content], { type: mime });
  var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
function csvCell(v) { v = String(v == null ? '' : v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
$('csvBtn').addEventListener('click', function () {
  if (!state.last) return;
  var m = resultMatrix();
  var lines = [m.head].concat(m.body).map(function (r) { return r.map(csvCell).join(','); });
  var iss = state.last.out.issues;
  if (iss.length) { lines.push(''); lines.push(['自查问题清单'].map(csvCell).join(',')); lines.push(['级别', '行号', '样品编号', '问题类型', '说明', '处理建议'].join(',')); iss.forEach(function (i) { lines.push([i.level, i.rowNo, i.id, i.title, i.detail, i.advice].map(csvCell).join(',')); }); }
  var std = (state.last.pack.id || 'standard').replace(/[^\w\-.]/g, '_');
  var name = std + '_报告自查结果_' + today() + '.csv';
  download(name, '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  window.__lastCsvName = name;
  toast('已导出 ' + name);
});
$('copyBtn').addEventListener('click', function () {
  if (!state.last) return;
  var m = resultMatrix();
  var tsv = [m.head].concat(m.body).map(function (r) { return r.map(function (c) { return String(c == null ? '' : c).replace(/[\t\n]/g, ' '); }).join('\t'); }).join('\n');
  var html = '<table border="1" style="border-collapse:collapse"><thead><tr>' + m.head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' + m.body.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
  function fallback() {
    var ta = document.createElement('textarea'); ta.value = tsv; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
    var ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
    ta.remove(); toast(ok ? '已复制规范结果表（TSV）' : '复制失败，请手动选择表格');
  }
  if (navigator.clipboard && window.ClipboardItem && navigator.clipboard.write) {
    navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([tsv], { type: 'text/plain' }) })]).then(function () { toast('已复制规范结果表，可直接粘贴到 Word / Excel'); }, fallback);
  } else if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(tsv).then(function () { toast('已复制规范结果表（TSV）'); }, fallback);
  } else fallback();
});
$('printBtn').addEventListener('click', function () { window.print(); });
function exportPack(p) {
  var c = JSON.parse(JSON.stringify(p)); delete c.builtin; delete c.modified;
  download(p.id + '_规则包.json', JSON.stringify({ format: 'EnvMonitorAuditor-RulePack', version: '1.2', pack: c }, null, 2), 'application/json');
}
$('jsonPackBtn').addEventListener('click', function () { exportPack(getPack(state.packId)); });

/* settings listeners */
$('packSel').addEventListener('change', function () {
  state.packId = this.value; fillGradeSelect(false);
  if (state.autoMatch) { state.autoMatch = null; setAutoHint('<span class="muted">已手动切换为「' + esc(getPack(state.packId).name) + '」，自动识别结果已取消。</span>'); }
  compute();
});
$('autoMatchChk').addEventListener('change', function () { if (!this.checked && state.autoMatch) { state.autoMatch = null; setAutoHint(''); } });
['bgChk', 'rdIn'].forEach(function (id) { $(id).addEventListener('change', function () { compute(); }); $(id).addEventListener('input', function () { compute(); }); });
['gradeSel', 'wbSel', 'modeSel', 'precSel', 'placesIn', 'sigIn', 'ndSel', 'statSel'].forEach(function (id) { $(id).addEventListener('change', function () { updatePrecVisibility(); compute(); }); $(id).addEventListener('input', function () { compute(); }); });

/* ---------- rule pack manager ---------- */
function renderPackManager() {
  if (!state.editPackId || !state.packs.some(function (p) { return p.id === state.editPackId; })) state.editPackId = state.packId;
  $('packList').innerHTML = state.packs.map(function (p) {
    return '<button class="pack-item' + (p.id === state.editPackId ? ' active' : '') + '" data-pid="' + esc(p.id) + '">' + esc(p.name) + '<small>' + esc(p.id) + ' · ' + esc(p.region || '') + (p.builtin ? (p.modified ? ' · 内置（已修改）' : ' · 内置') : ' · 自定义') + '</small></button>';
  }).join('');
  renderPackEditor();
}
$('packList').addEventListener('click', function (e) { var b = e.target.closest('[data-pid]'); if (!b) return; state.editPackId = b.dataset.pid; packMessage('', ''); renderPackManager(); });

var editing = null; // working copy
function limitsText(it) {
  var L = it.limits;
  if (it.type === 'range') return Array.isArray(L) ? L.join(' ~ ') : '';
  if (Array.isArray(L)) return L.map(function (v) { return v == null ? '—' : v; }).join(', ');
  if (L && typeof L === 'object') return (L.river || []).map(function (v) { return v == null ? '—' : v; }).join(', ');
  return L == null ? '—' : String(L);
}
function lakeText(it) { var L = it.limits; return (L && !Array.isArray(L) && typeof L === 'object' && Array.isArray(L.lake)) ? L.lake.map(function (v) { return v == null ? '—' : v; }).join(', ') : ''; }
function renderPackEditor() {
  var p = getPack(state.editPackId);
  editing = JSON.parse(JSON.stringify(p));
  $('packMeta').innerHTML = '<label class="f"><span><b>规则包名称</b></span><input type="text" id="pkName" value="' + esc(p.name) + '"></label>' +
    '<label class="f"><span><b>适用地区</b></span><input type="text" id="pkRegion" value="' + esc(p.region || '') + '"></label>' +
    '<label class="f"><span><b>默认未检出写法</b></span><select id="pkNd"><option value="ND">ND</option><option value="L">检出限+L</option><option value="lt">&lt;MDL</option></select></label>' +
    '<label class="f"><span><b>分级名称</b>（逗号分隔）</span><input type="text" id="pkGrades" value="' + esc((p.grades || []).join(', ')) + '"></label>' +
    '<label class="f" style="grid-column:1/-1"><span><b>依据 / 出处</b></span><input type="text" id="pkCite" value="' + esc(p.citation || '') + '"></label>';
  $('pkNd').value = p.defaultNdFormat || 'ND';
  var thead = '<tr><th>指标名称</th><th>别名（逗号分隔）</th><th>单位</th><th>类型</th><th>限值</th><th>湖库限值</th><th>条款出处</th><th></th></tr>';
  $('packTable').querySelector('thead').innerHTML = thead;
  renderPackItems();
  $('packReadonly').textContent = p.builtin ? '内置规则包：修改后保存为本机覆盖版本，可随时恢复默认' : '自定义规则包';
}
function renderPackItems() {
  $('packTable').querySelector('tbody').innerHTML = editing.items.map(function (it, i) {
    var types = ['max', 'min', 'range', 'grades', 'grades-min'];
    return '<tr><td><input data-i="' + i + '" data-k="name" value="' + esc(it.name) + '"></td>' +
      '<td><input data-i="' + i + '" data-k="aliases" value="' + esc((it.aliases || []).join(', ')) + '"></td>' +
      '<td><input data-i="' + i + '" data-k="unit" value="' + esc(it.unit || '') + '" style="min-width:56px"></td>' +
      '<td><select data-i="' + i + '" data-k="type">' + types.map(function (t) { return '<option' + ((it.type || 'max') === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></td>' +
      '<td><input data-i="' + i + '" data-k="limits" value="' + esc(limitsText(it)) + '" style="min-width:130px" class="num"></td>' +
      '<td><input data-i="' + i + '" data-k="lake" value="' + esc(lakeText(it)) + '" style="min-width:110px" class="num"></td>' +
      '<td><input data-i="' + i + '" data-k="clause" value="' + esc(it.clause || '') + '" style="min-width:140px"></td>' +
      '<td><button class="btn sm danger" data-rm="' + i + '">×</button></td></tr>';
  }).join('');
}
function splitList(s) { return String(s || '').split(/[,，]/).map(function (x) { return x.trim(); }).filter(function (x) { return x !== ''; }); }
function parseLimitToken(t) { t = t.trim(); if (t === '' || t === '—' || t === '-' || t === '--' || t === '－') return null; return t; }
function syncItemsFromDom() {
  $('packTable').querySelectorAll('[data-i]').forEach(function (el) {
    var it = editing.items[+el.dataset.i]; if (!it) return;
    var k = el.dataset.k, v = el.value;
    if (k === 'name') it.name = v.trim();
    else if (k === 'aliases') it.aliases = splitList(v);
    else if (k === 'unit') it.unit = v.trim();
    else if (k === 'clause') it.clause = v.trim();
    else if (k === 'type') it._type = v;
    else if (k === 'limits') it._limits = v;
    else if (k === 'lake') it._lake = v;
  });
  editing.items.forEach(function (it) {
    var t = it._type || it.type || 'max';
    var lt = it._limits !== undefined ? it._limits : limitsText(it);
    var lk = it._lake !== undefined ? it._lake : lakeText(it);
    it.type = t;
    if (t === 'range') { var m = lt.split(/[~～\-—至]/).map(function (x) { return x.trim(); }).filter(Boolean); it.limits = m; }
    else if (t === 'grades' || t === 'grades-min') {
      var river = splitList(lt).map(parseLimitToken);
      var lake = splitList(lk).map(parseLimitToken);
      it.limits = lake.length ? { river: river, lake: lake } : { river: river };
    } else {
      var arr = splitList(lt).map(parseLimitToken);
      it.limits = arr.length > 1 ? arr : (arr.length === 1 ? arr[0] : null);
    }
    delete it._type; delete it._limits; delete it._lake;
  });
}
$('packTable').addEventListener('click', function (e) { var b = e.target.closest('[data-rm]'); if (!b) return; syncItemsFromDom(); editing.items.splice(+b.dataset.rm, 1); renderPackItems(); });
$('addItemBtn').addEventListener('click', function () { syncItemsFromDom(); editing.items.push({ name: '新指标', aliases: [], unit: 'mg/L', type: 'max', limits: [''], clause: '' }); renderPackItems(); });
function packMessage(kind, text) { var m = $('packMsg'); m.className = 'msg' + (kind ? ' ' + kind : ''); m.textContent = text; }
function collectEditing() {
  syncItemsFromDom();
  editing.name = $('pkName').value.trim();
  editing.region = $('pkRegion').value.trim();
  editing.citation = $('pkCite').value.trim();
  editing.defaultNdFormat = $('pkNd').value;
  var g = splitList($('pkGrades').value); if (g.length) editing.grades = g;
  delete editing.builtin; delete editing.modified;
  return editing;
}
$('savePackBtn').addEventListener('click', function () {
  var p = collectEditing();
  var v = E.validatePack(p);
  if (!v.ok) { packMessage('err', '保存失败：' + v.errors.join('；')); return; }
  state.custom[p.id] = JSON.parse(JSON.stringify(p));
  saveStore(); rebuildPacks(); fillPackSelect(); renderPackManager();
  if (state.packId === p.id) { fillGradeSelect(true); compute(); }
  packMessage('ok', '已保存规则包“' + p.name + '”');
});
function uniqueId(base) { var id = base, n = 1; while (state.packs.some(function (p) { return p.id === id; })) { id = base + '-' + (++n); } return id; }
$('cloneBtn').addEventListener('click', function () {
  var src = getPack(state.editPackId);
  var c = JSON.parse(JSON.stringify(src)); delete c.builtin; delete c.modified;
  c.id = uniqueId(src.id + '-custom'); c.name = src.name + ' - 自定义副本（如地方标准 DB）'; c.region = '自定义';
  state.custom[c.id] = c; saveStore(); rebuildPacks(); state.editPackId = c.id; fillPackSelect(); renderPackManager();
  packMessage('ok', '已克隆为“' + c.name + '”，可修改后保存');
});
$('newBtn').addEventListener('click', function () {
  var id = uniqueId('custom-pack');
  var c = { id: id, name: '新建自定义规则包', region: '自定义', citation: '', kind: 'generic', defaultNdFormat: 'ND', defaultNdStatMode: 'half', grades: ['限值'], items: [{ name: 'pH', aliases: [], unit: '无量纲', type: 'range', limits: [6, 9], clause: '' }] };
  state.custom[id] = c; saveStore(); rebuildPacks(); state.editPackId = id; fillPackSelect(); renderPackManager();
});
$('resetPackBtn').addEventListener('click', function () {
  var p = getPack(state.editPackId);
  if (p.builtin) { if (state.custom[p.id]) { delete state.custom[p.id]; packMessage('ok', '已恢复内置默认值'); } else packMessage('ok', '该内置规则包未被修改'); }
  else { delete state.custom[p.id]; if (state.packId === p.id) state.packId = 'gb3838-2002'; state.editPackId = null; packMessage('ok', '已删除自定义规则包'); }
  saveStore(); rebuildPacks(); fillPackSelect(); fillGradeSelect(true); renderPackManager(); compute();
});
$('exportPackBtn').addEventListener('click', function () { exportPack(getPack(state.editPackId)); });
function importPackText(text) {
  var r;
  try { r = E.parsePackJson(text); } catch (e) { r = { ok: false, errors: ['导入失败：' + e.message] }; }
  if (!r.ok) { packMessage('err', '导入失败：' + r.errors.slice(0, 5).join('；')); return false; }
  var p = JSON.parse(JSON.stringify(r.pack));
  if (state.packs.some(function (x) { return x.id === p.id; }) && !state.custom[p.id]) p.id = uniqueId(p.id + '-imported');
  if (E.builtinPacks().some(function (x) { return x.id === p.id; })) { /* overwrite builtin as modified copy */ }
  state.custom[p.id] = p; saveStore(); rebuildPacks(); state.editPackId = p.id; fillPackSelect(); renderPackManager();
  packMessage('ok', '已导入规则包“' + p.name + '”（' + p.items.length + ' 个指标）');
  return true;
}
$('importPackFile').addEventListener('change', function (e) {
  var f = e.target.files[0]; if (!f) return;
  var rd = new FileReader();
  rd.onload = function () { try { importPackText(E.decodeBytes(rd.result).text); } catch (err) { packMessage('err', '导入失败：' + err.message); } };
  rd.onerror = function () { packMessage('err', '文件读取失败'); };
  rd.readAsArrayBuffer(f); e.target.value = '';
});

/* correlation helper */
$('corrBtn').addEventListener('click', function () { var r = E.roundCorrelation($('corrIn').value); $('corrOut').textContent = r == null ? '请输入有效数字' : $('corrIn').value + ' → ' + r; });

/* ---------- init ---------- */
loadStore(); rebuildPacks(); fillPackSelect(); fillGradeSelect(false); updatePrecVisibility(); renderInput();
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && window.__EMA_PWA__) {
  window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  $('pwaBadge').hidden = false;
}
window.EnvAuditApp = { state: state, loadSample: loadSample, loadText: loadText, importPackText: importPackText, compute: compute, getPack: getPack };
})();
