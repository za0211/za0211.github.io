// 印刷機ログ（オフセット印刷機向け）— データはブラウザの localStorage に保存します（サーバー送信なし）
const KEY = 'printlog.v1';
const TYPE_LABEL = { job: '印刷作業', maint: 'メンテナンス', trouble: 'トラブル' };
const STATUS_LABEL = { doing: '進行中', done: '完了', hold: '保留・中断' };
const WD = ['日', '月', '火', '水', '木', '金', '土'];
// よく使う項目（タップでメモ欄に追記）
const QUICK = {
  job: ['色合わせ', '見当調整', '濃度調整', '版替え', '刷版リメイク', '色校正立会い'],
  maint: ['ブランケット洗浄', 'ローラー洗浄', '圧胴清掃', '湿し水交換', '湿し水pH・電導度確認', 'インキ壺清掃', 'グリスアップ・給油', 'ブランケット交換', 'ローラー交換・ニップ調整', 'パウダー補充', '給紙・排紙部清掃'],
  trouble: ['見当ズレ', '色ムラ', '地汚れ', '裏移り', 'ダブリ', 'ヒッキー', 'ピンホール', '版飛び', '水負け・乳化', '紙詰まり', '二枚差し', 'シワ・折れ', '機械停止'],
};
const FIELDS = ['date', 'machine', 'operator', 'job', 'colors', 'paper', 'plates', 'planned', 'good', 'makeready', 'wasteSetup', 'waste', 'start', 'end', 'note'];

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => (v === '' || v == null || isNaN(+v) ? 0 : +v);
const fmt = (n) => Math.round(n).toLocaleString('ja-JP');
const pad = (n) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---------- 保存 ----------
let state = load();
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && Array.isArray(s.entries)) return { machines: s.machines || [], entries: s.entries };
  } catch {}
  return { machines: ['1号機'], entries: [] };
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; }
  catch { toast('保存できませんでした（ブラウザの保存領域を確認してください）'); return false; }
}

// ---------- 計算 ----------
function minutes(e) {
  if (!e.start || !e.end) return 0;
  const [sh, sm] = e.start.split(':').map(Number);
  const [eh, em] = e.end.split(':').map(Number);
  let m = eh * 60 + em - (sh * 60 + sm);
  if (m < 0) m += 24 * 60; // 日をまたぐ夜勤
  return m;
}
const hm = (m) => (m ? `${Math.floor(m / 60)}時間${pad(m % 60)}分` : '—');
const wasteRate = (good, waste) => (good + waste ? (waste / (good + waste)) * 100 : 0);
const wasteOf = (e) => num(e.waste) + num(e.wasteSetup);
// 本刷り速度（枚/時）＝ 良品＋本刷りヤレ ÷（稼働時間 − 段取り時間）
function speed(e) {
  const run = minutes(e) - num(e.makeready);
  const sheets = num(e.good) + num(e.waste);
  return run > 0 && sheets ? (sheets / run) * 60 : 0;
}
function dayLabel(d) {
  const dt = new Date(d + 'T00:00:00');
  return `${dt.getMonth() + 1}/${dt.getDate()}（${WD[dt.getDay()]}）`;
}
function totals(list) {
  const jobs = list.filter((e) => e.type === 'job');
  const good = jobs.reduce((a, e) => a + num(e.good), 0);
  const waste = jobs.reduce((a, e) => a + wasteOf(e), 0);
  const wasteSetup = jobs.reduce((a, e) => a + num(e.wasteSetup), 0);
  const mins = list.reduce((a, e) => a + minutes(e), 0);
  const makeready = jobs.reduce((a, e) => a + num(e.makeready), 0);
  const plates = jobs.reduce((a, e) => a + num(e.plates), 0);
  const runMins = jobs.reduce((a, e) => a + Math.max(0, minutes(e) - num(e.makeready)), 0);
  const runSheets = jobs.filter((e) => minutes(e)).reduce((a, e) => a + num(e.good) + num(e.waste), 0);
  return {
    good, waste, wasteSetup, mins, makeready, plates, rate: wasteRate(good, waste),
    speed: runMins ? (runSheets / runMins) * 60 : 0,
    trouble: list.filter((e) => e.type === 'trouble').length, count: list.length,
  };
}
// ジョブ名ごとの累計（予定枚数は最新の入力値を採用）
function jobProgress() {
  const map = new Map();
  [...state.entries].filter((e) => e.type === 'job' && e.job).sort(byDateAsc).forEach((e) => {
    const k = e.job.trim();
    const p = map.get(k) || { job: k, good: 0, waste: 0, planned: 0, status: 'doing', last: '', machine: '', days: new Set() };
    p.good += num(e.good); p.waste += wasteOf(e);
    if (num(e.planned)) p.planned = num(e.planned);
    if (e.colors) p.colors = e.colors;
    if (e.paper) p.paper = e.paper;
    p.status = e.status || 'doing'; p.last = e.date; p.machine = e.machine; p.days.add(e.date);
    map.set(k, p);
  });
  return [...map.values()];
}
const byDateAsc = (a, b) => (a.date + (a.start || '') + a.created).localeCompare(b.date + (b.start || '') + b.created);
const byDateDesc = (a, b) => byDateAsc(b, a);

// ---------- 表示 ----------
function statCards(t) {
  return [
    ['印刷枚数（良品）', fmt(t.good), '枚'],
    ['ヤレ', fmt(t.waste), `枚 / ${t.rate.toFixed(1)}%`],
    ['稼働時間', t.mins ? `${Math.floor(t.mins / 60)}<small>時間</small>${t.mins % 60}` : '0', '分'],
    ['段取り', t.makeready, `分 / 刷版 ${fmt(t.plates)}枚`],
    ['本刷り速度', fmt(t.speed), '枚/時'],
    ['トラブル', t.trouble, '件'],
  ].map(([k, v, u]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}<small>${u}</small></div></div>`).join('');
}
function entryHTML(e) {
  const isJob = e.type === 'job';
  const title = isJob ? (e.job || '（ジョブ名なし）') : TYPE_LABEL[e.type];
  const time = e.start || e.end ? `${e.start || '?'}〜${e.end || '?'}（${hm(minutes(e))}）` : '';
  const qty = isJob && (e.good || wasteOf(e))
    ? `良品 ${fmt(num(e.good))}枚・ヤレ ${fmt(wasteOf(e))}枚${num(e.wasteSetup) ? `（刷り出し ${fmt(num(e.wasteSetup))}）` : ''}` : '';
  const spec = isJob ? [e.colors && `${esc(e.colors)}色`, esc(e.paper), num(e.plates) && `刷版 ${fmt(num(e.plates))}枚`,
    num(e.makeready) && `段取り ${num(e.makeready)}分`, speed(e) && `${fmt(speed(e))}枚/時`].filter(Boolean).join('・') : '';
  const meta = [esc(e.machine), esc(e.operator), time, qty].filter(Boolean).join('　') + (spec ? `<br>${spec}` : '');
  return `<li class="entry">
    <span class="tag ${e.type}">${TYPE_LABEL[e.type]}</span>
    <div>
      <div class="title">${esc(title)}${isJob ? `<span class="status ${e.status}">${STATUS_LABEL[e.status] || ''}</span>` : ''}</div>
      <div class="meta">${meta}</div>
      ${e.note ? `<div class="note">${esc(e.note)}</div>` : ''}
    </div>
    <div class="acts">
      <button class="btn small" data-edit="${e.id}">編集</button>
      <button class="btn small ghost" data-del="${e.id}" aria-label="削除">削除</button>
    </div>
  </li>`;
}

function renderToday() {
  const d = $('#entry-form').date.value || todayStr();
  const list = state.entries.filter((e) => e.date === d).sort(byDateAsc);
  $('#today-label').textContent = dayLabel(d);
  $('#today-stats').innerHTML = statCards(totals(list));
  $('#today-list').innerHTML = list.length ? list.map(entryHTML).join('') : '<li class="empty">この日の記録はまだありません。</li>';

  const active = jobProgress().filter((p) => p.status !== 'done').sort((a, b) => b.last.localeCompare(a.last));
  $('#progress-list').innerHTML = active.length ? active.map((p) => {
    const pct = p.planned ? Math.min(100, (p.good / p.planned) * 100) : 0;
    const spec = [p.colors && `${esc(p.colors)}色`, esc(p.paper)].filter(Boolean).join('・');
    const right = p.planned ? `${fmt(p.good)} / ${fmt(p.planned)}枚（${pct.toFixed(0)}%）` : `${fmt(p.good)}枚（予定枚数未入力）`;
    const remain = p.planned && p.planned > p.good ? `　残り ${fmt(p.planned - p.good)}枚` : '';
    return `<div class="prog">
      <div class="top"><span class="name">${esc(p.job)}<span class="status ${p.status}">${STATUS_LABEL[p.status]}</span></span><span>${right}</span></div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <div class="meta muted" style="font-size:.8rem">${esc(p.machine)}${spec ? `　${spec}` : ''}　作業 ${p.days.size}日・最終 ${dayLabel(p.last)}${remain}</div>
    </div>`;
  }).join('') : '<p class="empty">進行中のジョブはありません。</p>';
}

function renderHistory() {
  const m = $('#f-month').value, mc = $('#f-machine').value, ty = $('#f-type').value, q = $('#f-q').value.trim().toLowerCase();
  const list = state.entries.filter((e) =>
    (!m || e.date.startsWith(m)) && (!mc || e.machine === mc) && (!ty || e.type === ty) &&
    (!q || [e.job, e.note, e.operator, e.machine].join(' ').toLowerCase().includes(q))
  ).sort(byDateDesc);
  if (!list.length) { $('#history').innerHTML = '<div class="card empty">該当する記録はありません。</div>'; return; }
  const groups = new Map();
  list.forEach((e) => { if (!groups.has(e.date)) groups.set(e.date, []); groups.get(e.date).push(e); });
  $('#history').innerHTML = [...groups].map(([d, es]) => {
    const t = totals(es);
    return `<section class="card day-group"><h3>${dayLabel(d)} <small>${d.slice(0, 4)}年　良品 ${fmt(t.good)}枚・ヤレ ${fmt(t.waste)}枚・稼働 ${hm(t.mins)}</small></h3>
      <ul class="entries">${es.sort(byDateAsc).map(entryHTML).join('')}</ul></section>`;
  }).join('');
}

function renderSummary() {
  const m = $('#s-month').value || todayStr().slice(0, 7);
  const list = state.entries.filter((e) => e.date.startsWith(m));
  $('#summary-stats').innerHTML = statCards(totals(list));

  const [y, mo] = m.split('-').map(Number);
  const days = new Date(y, mo, 0).getDate();
  const perDay = Array.from({ length: days }, (_, i) => totals(list.filter((e) => e.date === `${m}-${pad(i + 1)}`)).good);
  const max = Math.max(1, ...perDay);
  $('#daily-chart').innerHTML = perDay.map((v, i) =>
    `<div class="col" title="${mo}/${i + 1}：${fmt(v)}枚"><i style="height:${(v / max) * 100}%"></i><span>${(i + 1) % 5 === 0 || i === 0 ? i + 1 : ''}</span></div>`
  ).join('');

  const machines = [...new Set([...state.machines, ...list.map((e) => e.machine)])];
  const rows = machines.map((mc) => [mc, totals(list.filter((e) => e.machine === mc)), list.filter((e) => e.machine === mc && e.type === 'maint').length])
    .filter(([, t]) => t.count);
  $('#machine-table').innerHTML = `<thead><tr><th>印刷機</th><th>良品</th><th>ヤレ</th><th>ヤレ率</th><th>稼働時間</th><th>段取り</th><th>刷版</th><th>本刷り速度</th><th>メンテ</th><th>トラブル</th></tr></thead><tbody>${
    rows.length ? rows.map(([mc, t, mt]) => `<tr><td>${esc(mc)}</td><td>${fmt(t.good)}</td><td>${fmt(t.waste)}</td><td>${t.rate.toFixed(1)}%</td><td>${hm(t.mins)}</td><td>${hm(t.makeready)}</td><td>${fmt(t.plates)}</td><td>${t.speed ? fmt(t.speed) + '枚/時' : '—'}</td><td>${mt}</td><td>${t.trouble}</td></tr>`).join('')
      : '<tr><td colspan="10" class="empty">この月の記録はありません。</td></tr>'}</tbody>`;
}

function renderMachines() {
  $('#machine-list').innerHTML = state.machines.map((m, i) => `<li>${esc(m)}<button data-rm-machine="${i}" aria-label="${esc(m)}を削除">×</button></li>`).join('')
    || '<li class="empty">未登録</li>';
  const sel = $('#entry-form').machine, cur = sel.value;
  sel.innerHTML = state.machines.map((m) => `<option>${esc(m)}</option>`).join('') || '<option value="">（設定で印刷機を登録）</option>';
  if (state.machines.includes(cur)) sel.value = cur;
  const fm = $('#f-machine'), fcur = fm.value;
  fm.innerHTML = '<option value="">すべて</option>' + state.machines.map((m) => `<option>${esc(m)}</option>`).join('');
  fm.value = fcur;
  const uniq = (k) => [...new Set(state.entries.map((e) => e[k]).filter(Boolean))];
  $('#operators').innerHTML = uniq('operator').map((v) => `<option value="${esc(v)}">`).join('');
  $('#papers').innerHTML = uniq('paper').map((v) => `<option value="${esc(v)}">`).join('');
  $('#jobs').innerHTML = jobProgress().filter((p) => p.status !== 'done').map((p) => `<option value="${esc(p.job)}">`).join('');
}

function renderAll() { renderMachines(); renderToday(); renderHistory(); renderSummary(); }

// ---------- フォーム ----------
const form = $('#entry-form');
let editingId = null;

function syncType() {
  form.classList.toggle('is-nonjob', form.type.value !== 'job');
  $('.lbl-issue').textContent = form.type.value === 'maint' ? '作業内容（清掃・部品交換・調整など）'
    : form.type.value === 'trouble' ? '症状・原因・対応' : '気づき・トラブル・対応内容';
  $('#quick').innerHTML = QUICK[form.type.value].map((q) => `<button type="button" data-quick="${esc(q)}">＋ ${esc(q)}</button>`).join('');
  updateCalc();
}
function updateCalc() {
  const e = { start: form.start.value, end: form.end.value };
  const parts = [];
  if (minutes(e)) parts.push(`稼働 ${hm(minutes(e))}`);
  if (form.type.value === 'job') {
    const g = num(form.good.value), w = num(form.waste.value) + num(form.wasteSetup.value);
    if (g + w) parts.push(`ヤレ率 ${wasteRate(g, w).toFixed(1)}%`);
    const sp = speed({ start: form.start.value, end: form.end.value, makeready: form.makeready.value, good: form.good.value, waste: form.waste.value });
    if (sp) parts.push(`本刷り ${fmt(sp)}枚/時`);
    const p = jobProgress().find((x) => x.job === form.job.value.trim());
    if (p) {
      const prev = p.good - (editingId ? num(state.entries.find((x) => x.id === editingId)?.good) : 0);
      const plan = num(form.planned.value) || p.planned;
      parts.push(`このジョブの累計 ${fmt(prev + g)}${plan ? ` / ${fmt(plan)}` : ''}枚`);
    }
  }
  $('#calc').textContent = parts.join('　');
}
form.addEventListener('input', updateCalc);
$$('input[name="type"]').forEach((r) => r.addEventListener('change', syncType));
form.date.addEventListener('change', renderToday);
// 既存ジョブを選んだら予定枚数・印刷機を自動入力
form.job.addEventListener('change', () => {
  const p = jobProgress().find((x) => x.job === form.job.value.trim());
  if (p) {
    if (!form.planned.value && p.planned) form.planned.value = p.planned;
    if (!form.colors.value && p.colors) form.colors.value = p.colors;
    if (!form.paper.value && p.paper) form.paper.value = p.paper;
    if (state.machines.includes(p.machine)) form.machine.value = p.machine; }
  updateCalc();
});

function resetForm(keep = true) {
  const keepVals = { date: form.date.value, machine: form.machine.value, operator: form.operator.value };
  form.reset();
  form.date.value = (keep && keepVals.date) || todayStr();
  if (keep) {
    if (state.machines.includes(keepVals.machine)) form.machine.value = keepVals.machine;
    form.operator.value = keepVals.operator;
  }
  editingId = null;
  $('#form-title').textContent = '新しい記録';
  $('#submit-btn').textContent = '保存する';
  $('#cancel-edit').hidden = true;
  syncType();
}

form.addEventListener('submit', (ev) => {
  ev.preventDefault();
  if (!form.machine.value) { toast('先に「設定」で印刷機を登録してください'); return; }
  const f = Object.fromEntries(new FormData(form));
  const data = {
    type: f.type, date: f.date, machine: f.machine, operator: f.operator.trim(),
    ...Object.fromEntries(['job', 'colors', 'paper', 'plates', 'planned', 'good', 'makeready', 'wasteSetup', 'waste']
      .map((k) => [k, f.type === 'job' ? String(f[k] ?? '').trim() : ''])),
    status: f.type === 'job' ? f.status : '', start: f.start, end: f.end, note: f.note.trim(),
  };
  if (data.type !== 'job' && !data.note) { toast('内容を入力してください'); form.note.focus(); return; }
  if (editingId) {
    const i = state.entries.findIndex((e) => e.id === editingId);
    state.entries[i] = { ...state.entries[i], ...data, updated: new Date().toISOString() };
  } else {
    state.entries.push({ id: uid(), created: new Date().toISOString(), ...data });
  }
  if (save()) toast(editingId ? '更新しました' : '保存しました');
  resetForm(true);
  renderAll();
});
$('#cancel-edit').addEventListener('click', () => resetForm(true));

document.addEventListener('click', (ev) => {
  const qb = ev.target.closest('[data-quick]');
  if (qb) {
    const v = form.note.value.trim();
    form.note.value = v ? `${v}、${qb.dataset.quick}` : qb.dataset.quick;
    form.note.focus();
    return;
  }
  const ed = ev.target.closest('[data-edit]'), del = ev.target.closest('[data-del]'), rm = ev.target.closest('[data-rm-machine]');
  if (ed) {
    const e = state.entries.find((x) => x.id === ed.dataset.edit);
    if (!e) return;
    if (!state.machines.includes(e.machine)) { state.machines.push(e.machine); save(); renderMachines(); }
    editingId = e.id;
    form.type.value = e.type;
    FIELDS.forEach((k) => { form[k].value = e[k] ?? ''; });
    form.status.value = e.status || 'doing';
    $('#form-title').textContent = `記録を編集（${dayLabel(e.date)}）`;
    $('#submit-btn').textContent = '更新する';
    $('#cancel-edit').hidden = false;
    syncType();
    showTab('today');
    form.scrollIntoView({ behavior: 'smooth' });
  }
  if (del) {
    const e = state.entries.find((x) => x.id === del.dataset.del);
    if (e && confirm(`${dayLabel(e.date)}の「${e.job || TYPE_LABEL[e.type]}」を削除しますか？`)) {
      state.entries = state.entries.filter((x) => x.id !== e.id);
      if (editingId === e.id) resetForm(true);
      save(); renderAll(); toast('削除しました');
    }
  }
  if (rm) {
    const name = state.machines[+rm.dataset.rmMachine];
    if (confirm(`「${name}」を一覧から外しますか？（過去の記録は残ります）`)) {
      state.machines.splice(+rm.dataset.rmMachine, 1); save(); renderAll();
    }
  }
});

$('#machine-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const name = $('#machine-name').value.trim();
  if (!name) return;
  if (state.machines.includes(name)) { toast('すでに登録されています'); return; }
  state.machines.push(name); save(); $('#machine-name').value = ''; renderAll(); toast(`「${name}」を追加しました`);
});

// ---------- タブ ----------
function showTab(name) {
  $$('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  $$('.tab-panel').forEach((p) => { p.hidden = p.id !== `tab-${name}`; });
  try { localStorage.setItem(KEY + '.tab', name); } catch {}
  if (name === 'list') renderHistory();
  if (name === 'summary') renderSummary();
}
$$('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
['#f-month', '#f-machine', '#f-type', '#f-q'].forEach((s) => $(s).addEventListener('input', renderHistory));
$('#s-month').addEventListener('input', renderSummary);

// ---------- 書き出し・読み込み ----------
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('#export-csv').addEventListener('click', () => {
  const head = ['日付', '種類', '印刷機', '担当者', 'ジョブ名', '色数', '用紙', '刷版枚数', '予定枚数', '良品', '段取り(分)', '刷り出しヤレ', '本刷りヤレ', 'ヤレ率(%)', '開始', '終了', '稼働(分)', '本刷り速度(枚/時)', '状態', 'メモ'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [...state.entries].sort(byDateAsc).map((e) => [
    e.date, TYPE_LABEL[e.type], e.machine, e.operator, e.job, e.colors, e.paper, e.plates, e.planned, e.good, e.makeready, e.wasteSetup, e.waste,
    e.type === 'job' ? wasteRate(num(e.good), wasteOf(e)).toFixed(1) : '', e.start, e.end, minutes(e) || '',
    e.type === 'job' && speed(e) ? Math.round(speed(e)) : '', STATUS_LABEL[e.status] || '', e.note,
  ].map(q).join(','));
  download(`印刷機ログ_${todayStr()}.csv`, '﻿' + [head.map(q).join(','), ...rows].join('\r\n'), 'text/csv');
});
$('#export-json').addEventListener('click', () => {
  download(`印刷機ログ_バックアップ_${todayStr()}.json`, JSON.stringify({ app: 'printlog', version: 1, exported: new Date().toISOString(), ...state }, null, 2), 'application/json');
  $('#backup-msg').textContent = `${state.entries.length}件を書き出しました。`;
});
$('#import-json').addEventListener('change', async (ev) => {
  const file = ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.entries)) throw new Error();
    const ids = new Set(state.entries.map((e) => e.id));
    const add = data.entries.filter((e) => e && e.id && e.date && !ids.has(e.id));
    state.entries.push(...add);
    state.machines = [...new Set([...state.machines, ...(data.machines || [])])];
    save(); renderAll();
    $('#backup-msg').textContent = `${add.length}件を読み込みました（重複${data.entries.length - add.length}件はスキップ）。`;
  } catch { $('#backup-msg').textContent = 'このファイルは読み込めませんでした。'; }
});

// ---------- 通知 ----------
let tt;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 2200);
}

// ---------- 起動 ----------
form.date.value = todayStr();
$('#s-month').value = todayStr().slice(0, 7);
renderAll();
syncType();
let startTab = 'today';
try { startTab = localStorage.getItem(KEY + '.tab') || 'today'; } catch {}
showTab(['today', 'list', 'summary', 'settings'].includes(startTab) ? startTab : 'today');
