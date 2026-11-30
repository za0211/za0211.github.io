// 印刷機ログ（オフセット枚葉印刷機 RMGT DIAMOND V3000 向け）— データはブラウザの localStorage に保存します（サーバー送信なし）
import { GUIDE } from './guide.js';
import { MACHINE_SETTINGS } from './machine-settings.js';
import { MATERIALS, USAGE_SEED, SUPPLIERS } from './materials.js';
import { HANDBOOK } from './handbook.js';

const KEY = 'printlog.v1';
const TYPE_LABEL = { job: '印刷作業', maint: 'メンテナンス', trouble: 'トラブル' };
const STATUS_LABEL = { doing: '進行中', done: '完了', hold: '保留・中断' };
const RESULT_LABEL = { solved: '解決', watch: '様子見', open: '未解決' };
const WD = ['日', '月', '火', '水', '木', '金', '土'];
// よく使う項目（タップでメモ欄に追記）
const QUICK = {
  job: ['色合わせ', '見当調整', '濃度調整', '版替え', '刷版リメイク', '色校正立会い'],
  maint: ['水交え（湿し水系統の入れ替え・清掃）', 'ロックナット確認（ローラー交換後）', 'ブランケット交換', 'スキュー調整', 'ニップ幅確認', 'ルブリケータ給油（毎週）', 'インキ着けローラー軸受 グリス給油（毎週）', '排紙チェーン グリスアップ', 'H液・IPA残量確認', 'H液補充（アストロマーク150プラス）', 'AG-U2 補充', 'TOP-ONE 熱交換器清掃', 'IPA自動供給装置清掃', '板フィルター交換', 'H液ポンプのエアー抜き', 'ブランケット洗浄', 'ローラー洗浄', '圧胴清掃', '湿し水交換', '湿し水pH・温度確認', 'インキ壺清掃', 'グリスアップ・給油', 'ブランケット交換', 'ローラー交換・ニップ調整', 'パウダー補充', '給紙・排紙部清掃'],
};
// トラブルのボタンは対処法ガイド（guide.js）＋自分で追加した項目から作る
const troubleNames = () => [...GUIDE.map((g) => g.name), ...state.customTroubles];
const quickFor = (type) => (type === 'trouble' ? troubleNames() : QUICK[type]);
const FIELDS = ['date', 'machine', 'operator', 'job', 'colors', 'paper', 'plates', 'planned', 'good', 'makeready', 'wasteSetup', 'waste', 'start', 'end', 'roomTemp', 'humidity', 'note', 'cause', 'action', 'downtime'];
// 湿し水（TOP-ONE 冷水槽）の設定温度。露点がこれより高いとローラーに結露しやすい
const DAMP_TEMP = 10.0;
// 露点（Magnus 式）
function dewPoint(t, rh) {
  if (t === '' || rh === '' || t == null || rh == null || !(+rh > 0)) return null;
  const a = 17.62, b = 243.12, g = Math.log(+rh / 100) + (a * +t) / (b + +t);
  return (b * g) / (a - g);
}
const roomText = (e) => {
  if (e.roomTemp === '' && e.humidity === '' || (e.roomTemp == null && e.humidity == null)) return '';
  const dp = dewPoint(e.roomTemp, e.humidity);
  return [e.roomTemp !== '' && e.roomTemp != null && `室温 ${e.roomTemp}℃`, e.humidity !== '' && e.humidity != null && `湿度 ${e.humidity}%`,
    dp != null && `露点 ${dp.toFixed(1)}℃${dp >= DAMP_TEMP ? '（結露しやすい）' : ''}`].filter(Boolean).join('・');
};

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
    if (s && Array.isArray(s.entries)) return { machines: s.machines || [], entries: s.entries, guideNotes: s.guideNotes || {}, customTroubles: s.customTroubles || [], usage: s.usage || {} };
  } catch {}
  return { machines: ['DIAMOND V3000'], entries: [], guideNotes: {}, customTroubles: [], usage: {} };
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
    downtime: list.filter((e) => e.type === 'trouble').reduce((a, e) => a + num(e.downtime), 0),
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

// トラブル記録に含まれるトラブル名（症状・原因・対処の文中から探す）
const troubleText = (e) => [e.note, e.cause, e.action].join(' ');
const tagsOf = (e) => troubleNames().filter((n) => troubleText(e).includes(n));
const pastCases = (name, exceptId) => state.entries
  .filter((e) => e.type === 'trouble' && e.id !== exceptId && troubleText(e).includes(name)).sort(byDateDesc);

// ---------- 表示 ----------
function statCards(t) {
  return [
    ['印刷枚数（良品）', fmt(t.good), '枚'],
    ['ヤレ', fmt(t.waste), `枚 / ${t.rate.toFixed(1)}%`],
    ['稼働時間', t.mins ? `${Math.floor(t.mins / 60)}<small>時間</small>${t.mins % 60}` : '0', '分'],
    ['段取り', t.makeready, `分 / 刷版 ${fmt(t.plates)}枚`],
    ['本刷り速度', fmt(t.speed), '枚/時'],
    ['トラブル', t.trouble, `件${t.downtime ? ` / 停止 ${fmt(t.downtime)}分` : ''}`],
  ].map(([k, v, u]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}<small>${u}</small></div></div>`).join('');
}
function entryHTML(e) {
  const isJob = e.type === 'job';
  const isTr = e.type === 'trouble';
  const title = isJob ? (e.job || '（ジョブ名なし）') : isTr ? (tagsOf(e).join('・') || 'トラブル') : TYPE_LABEL[e.type];
  const time = e.start || e.end ? `${e.start || '?'}〜${e.end || '?'}（${hm(minutes(e))}）` : '';
  const qty = isJob && (e.good || wasteOf(e))
    ? `良品 ${fmt(num(e.good))}枚・ヤレ ${fmt(wasteOf(e))}枚${num(e.wasteSetup) ? `（刷り出し ${fmt(num(e.wasteSetup))}）` : ''}` : '';
  const spec = isJob ? [e.colors && `${esc(e.colors)}色`, esc(e.paper), num(e.plates) && `刷版 ${fmt(num(e.plates))}枚`,
    num(e.makeready) && `段取り ${num(e.makeready)}分`, speed(e) && `${fmt(speed(e))}枚/時`].filter(Boolean).join('・') : '';
  const down = isTr && num(e.downtime) ? `停止 ${fmt(num(e.downtime))}分` : '';
  const meta = [esc(e.machine), esc(e.operator), time, qty, down, esc(roomText(e))].filter(Boolean).join('　') + (spec ? `<br>${spec}` : '');
  const trLines = isTr ? [['原因', e.cause], ['対処', e.action]].filter(([, v]) => v)
    .map(([k, v]) => `<div class="note"><b>${k}：</b>${esc(v)}</div>`).join('') : '';
  return `<li class="entry">
    <span class="tag ${e.type}">${TYPE_LABEL[e.type]}</span>
    <div>
      <div class="title">${esc(title)}${isJob ? `<span class="status ${e.status}">${STATUS_LABEL[e.status] || ''}</span>` : ''}${isTr && e.result ? `<span class="result ${e.result}">${RESULT_LABEL[e.result]}</span>` : ''}</div>
      <div class="meta">${meta}</div>
      ${e.note ? `<div class="note">${esc(e.note)}</div>` : ''}${trLines}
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
    (!q || [e.job, e.note, e.cause, e.action, e.operator, e.machine].join(' ').toLowerCase().includes(q))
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

function guideItems() {
  return [...GUIDE, ...state.customTroubles.map((name) => ({ name, custom: true, symptom: '', causes: [], steps: [] }))];
}
function pastHTML(list, max = 5) {
  if (!list.length) return '<p class="muted">まだ記録はありません。トラブルを記録すると、ここに対応が貯まっていきます。</p>';
  return `<ul class="past">${list.slice(0, max).map((e) => `<li>
    <div class="meta">${dayLabel(e.date)} ${e.date.slice(0, 4)}年　${esc(e.machine)}${e.operator ? `　${esc(e.operator)}` : ''}${num(e.downtime) ? `　停止 ${fmt(num(e.downtime))}分` : ''}${e.result ? `<span class="result ${e.result}">${RESULT_LABEL[e.result]}</span>` : ''}</div>
    ${e.note ? `<div>${esc(e.note)}</div>` : ''}
    ${e.cause ? `<div><b>原因：</b>${esc(e.cause)}</div>` : ''}
    ${e.action ? `<div><b>対処：</b>${esc(e.action)}</div>` : ''}
  </li>`).join('')}</ul>${list.length > max ? `<p class="muted">ほか ${list.length - max}件（履歴タブで検索できます）</p>` : ''}`;
}
let openGuide = new Set();
function renderGuide() {
  const q = $('#g-q').value.trim();
  const items = guideItems().filter((g) => !q ||
    [g.name, g.symptom, ...(g.shop || []), ...g.causes, ...g.steps, state.guideNotes[g.name] || ''].join(' ').includes(q));
  $('#guide-list').innerHTML = items.length ? items.map((g) => {
    const past = pastCases(g.name);
    return `<details class="card guide-item" data-gname="${esc(g.name)}" ${openGuide.has(g.name) || (q && items.length <= 3) ? 'open' : ''}>
      <summary><span class="g-name">${esc(g.name)}</span><span class="g-count">${past.length ? `過去 ${past.length}件` : ''}</span></summary>
      <div class="guide-body">
        ${g.symptom ? `<p class="symptom">${esc(g.symptom)}</p>` : ''}
        ${g.shop?.length ? `<div class="shopbox"><h4>うちの現場のやり方</h4><ul>${g.shop.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>` : ''}
        ${g.causes.length ? `<h4>主な原因</h4><ul>${g.causes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
        ${g.screens?.length ? `<h4>操作パネルで見る画面</h4><p style="margin:0">${g.screens.map(esc).join('・')}</p>` : ''}
        ${g.steps.length ? `<h4>確認・対処の順番</h4><ol>${g.steps.map((c) => `<li>${esc(c)}</li>`).join('')}</ol>` : ''}
        <h4>うちの現場のメモ（機械ごとのコツ・連絡先など）</h4>
        <textarea rows="3" data-gnote="${esc(g.name)}" placeholder="例：2号機は湿し水の温度が上がりやすい。メーカー窓口 03-xxxx-xxxx">${esc(state.guideNotes[g.name] || '')}</textarea>
        <h4>この現場での過去の対応</h4>
        ${pastHTML(past)}
        <div class="guide-actions">
          <button type="button" class="btn primary small" data-guide-record="${esc(g.name)}">このトラブルを記録する</button>
          ${g.custom ? `<button type="button" class="btn ghost small" data-rm-custom="${esc(g.name)}">この項目を削除</button>` : ''}
        </div>
      </div>
    </details>`;
  }).join('') : '<div class="card empty">該当するトラブルが見つかりません。下の「トラブルを追加」から登録できます。</div>';
}
// 記録画面：症状に含まれるトラブルの対処ヒントを表示
function updateHint() {
  const box = $('#hint');
  if (form.type.value !== 'trouble') { box.hidden = true; return; }
  const text = [form.note.value, form.cause.value, form.action.value].join(' ');
  const hits = guideItems().filter((g) => text.includes(g.name)).slice(0, 2);
  if (!hits.length) { box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = hits.map((g) => {
    const past = pastCases(g.name, editingId);
    const last = past.find((e) => e.action) || past[0];
    return `<div><h4>${esc(g.name)}：確認・対処の順番</h4>
      ${g.shop?.length ? `<p class="hint-past"><b>うちのやり方：</b>${g.shop.map(esc).join('／')}</p>` : ''}
      ${g.screens?.length ? `<p class="hint-past"><b>パネルの画面：</b>${g.screens.map(esc).join('・')}</p>` : ''}
      ${g.steps.length ? `<ol>${g.steps.map((c) => `<li>${esc(c)}</li>`).join('')}</ol>` : ''}
      ${state.guideNotes[g.name] ? `<p class="hint-past"><b>現場メモ：</b>${esc(state.guideNotes[g.name])}</p>` : ''}
      ${last ? `<p class="hint-past"><b>前回（${dayLabel(last.date)}・${esc(last.machine)}）：</b>${esc(last.action || last.cause || last.note)}</p>` : ''}
      <button type="button" class="linkbtn" data-guide-open="${esc(g.name)}">原因と過去の対応をすべて見る（${past.length}件）</button></div>`;
  }).join('<hr style="border:0;border-top:1px solid var(--line);margin:10px 0">');
}

function renderBase() {
  $('#base-list').innerHTML = MACHINE_SETTINGS.map((m) => m.screens.map((sc) => `<section class="card">
    <h2>${esc(m.machine)}　${esc(m.panel)}<br><small class="muted">${esc(sc.title)}（${esc(m.recorded)} 記録）</small></h2>
    ${sc.note ? `<p class="muted" style="margin:0 0 8px;font-size:.85rem">${esc(sc.note)}</p>` : ''}
    <div class="table-wrap"><table class="base-table"><tbody>${sc.items.map((it) =>
      `<tr><td>${esc(it.label).replace('要確認', '<span class="tbc">要確認</span>')}</td><td>${esc(it.value)}</td></tr>`).join('')}</tbody></table></div>
    ${sc.counters ? `<p class="muted" style="margin:8px 0 0;font-size:.8rem">${esc(sc.counters)}</p>` : ''}
    ${sc.checklist ? `<h3 class="sub">${esc(sc.checklist.title)}</h3><ul class="checklist">${sc.checklist.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${sc.contact ? `<p class="contact">${esc(sc.contact)}</p>` : ''}
  </section>`).join('') + (m.menu ? `<section class="card">
    <h2>${esc(m.machine)}　${esc(m.panel)}<br><small class="muted">${esc(m.menu.title)}</small></h2>
    <ul class="chips">${m.menu.items.map((x) => `<li style="padding:4px 12px">${esc(x)}</li>`).join('')}</ul>
  </section>` : '')).join('');
}
// ---------- 資料 ----------
const blockText = (b) => [b.text, ...(b.items || []), ...(b.head || []), ...(b.rows || []).flat()].join(' ');
function blockHTML(b, q) {
  const hl = (t) => {
    const e = esc(t);
    return q ? e.split(esc(q)).join(`<mark>${esc(q)}</mark>`) : e;
  };
  if (b.type === 'h') return `<h3 class="sub">${hl(b.text)}</h3>`;
  if (b.type === 'p') return `<p>${hl(b.text)}</p>`;
  if (b.type === 'pre') return `<pre class="diagram">${esc(b.text)}</pre>`;
  if (b.type === 'ul' || b.type === 'ol') return `<${b.type}>${b.items.map((x) => `<li>${hl(x)}</li>`).join('')}</${b.type}>`;
  if (b.type === 'table') {
    const rows = q ? b.rows.filter((r) => r.join(' ').includes(q)) : b.rows;
    return `<div class="table-wrap"><table class="book-table"><thead><tr>${b.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${hl(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  return '';
}
let openBook = new Set([0]);
function renderBook() {
  $('#book-title').textContent = HANDBOOK.title;
  $('#book-source').textContent = HANDBOOK.source;
  $('#book-caution').textContent = HANDBOOK.caution;
  const q = $('#b-q').value.trim();
  const secs = HANDBOOK.sections.map((sec, i) => {
    const blocks = q ? sec.blocks.filter((b) => b.type !== 'pre' && blockText(b).includes(q)) : sec.blocks;
    return { sec, i, blocks };
  }).filter((x) => !q || x.blocks.length || x.sec.h.includes(q));
  $('#book-list').innerHTML = secs.length ? secs.map(({ sec, i, blocks }) => `<details class="card guide-item book-sec" data-book="${i}" ${q || openBook.has(i) ? 'open' : ''}>
    <summary><span class="g-name">${esc(sec.h)}</span></summary>
    <div class="guide-body">${blocks.map((b) => blockHTML(b, q)).join('')}</div>
  </details>`).join('') : '<div class="card empty">見つかりませんでした。</div>';
}
document.addEventListener('toggle', (ev) => {
  const d = ev.target.closest?.('[data-book]');
  if (d && !$('#b-q').value.trim()) d.open ? openBook.add(+d.dataset.book) : openBook.delete(+d.dataset.book);
}, true);
$('#b-q').addEventListener('input', renderBook);

// ---------- 材料 ----------
const seedOf = (month) => USAGE_SEED.find((u) => u.month === month);
function usageOf(month, id) {
  const local = state.usage[month]?.[id];
  if (local !== undefined) return local;
  return seedOf(month)?.counts[id] ?? '';
}
function prevMonth(m) {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo - 2, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
function renderMaterials() {
  const m = $('#m-month').value || todayStr().slice(0, 7);
  const cat = $('#m-cat').value, q = $('#m-q').value.trim(), onlyUsed = $('#m-used').checked;
  const pm = prevMonth(m);
  const rows = MATERIALS.filter((it) => (!cat || it.cat === cat) &&
    (!q || [it.name, it.spec, it.supplier, it.cat].join(' ').includes(q)) &&
    (!onlyUsed || num(usageOf(m, it.id)) > 0));
  const used = MATERIALS.filter((it) => num(usageOf(m, it.id)) > 0);
  const inkKg = ['ink-y', 'ink-m', 'ink-c', 'ink-k'].reduce((a, id) => a + num(usageOf(m, id)), 0);
  $('#mat-summary').innerHTML = [
    ['使った材料', used.length, '品目'],
    ['プロセスインキ（4色）', fmt(inkKg), 'kg'],
  ].map(([k, v, u]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}<small>${u}</small></div></div>`).join('');
  $('#mat-source').textContent = seedOf(m) ? `※ 入力していない品目は「${seedOf(m).source}」の数を表示しています。` : '';
  const groups = new Map();
  rows.forEach((it) => { if (!groups.has(it.cat)) groups.set(it.cat, []); groups.get(it.cat).push(it); });
  $('#mat-list').innerHTML = groups.size ? [...groups].map(([c, items]) => `<section class="card">
    <h2>${esc(c)}</h2>
    <ul class="mat-rows">${items.map((it) => {
      const v = usageOf(m, it.id), p = usageOf(pm, it.id);
      const fromSeed = state.usage[m]?.[it.id] === undefined && v !== '';
      return `<li>
        <div><div class="title">${esc(it.name)}</div>
          <div class="meta">${[it.spec, it.unit && `単位：${it.unit}`, it.supplier].filter(Boolean).map(esc).join('・')}${p !== '' ? `　前月 ${esc(p)}` : ''}</div></div>
        <input type="number" min="0" step="any" inputmode="decimal" data-mat="${it.id}" value="${esc(v)}" aria-label="${esc(it.name)}の使用数"${fromSeed ? ' class="seeded" title="紙の表より"' : ''}>
      </li>`;
    }).join('')}</ul></section>`).join('') : '<div class="card empty">該当する材料はありません。</div>';
}
document.addEventListener('change', (ev) => {
  const t = ev.target.closest('[data-mat]');
  if (!t) return;
  const m = $('#m-month').value || todayStr().slice(0, 7);
  state.usage[m] = state.usage[m] || {};
  state.usage[m][t.dataset.mat] = t.value === '' ? '' : +t.value;
  t.classList.remove('seeded');
  if (save()) toast('使用数を保存しました');
  renderMaterials();
});
['#m-month', '#m-cat', '#m-q', '#m-used'].forEach((s) => $(s).addEventListener('input', renderMaterials));
$('#m-cat').innerHTML += [...new Set(MATERIALS.map((it) => it.cat))].map((c) => `<option>${esc(c)}</option>`).join('');
$('#m-month').value = USAGE_SEED.at(-1)?.month || todayStr().slice(0, 7);
$('#mat-legend').textContent = `仕入先の略称：${SUPPLIERS}`;
$('#mat-csv').addEventListener('click', () => {
  const m = $('#m-month').value || todayStr().slice(0, 7);
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = MATERIALS.map((it) => [m, it.cat, it.name, it.spec, it.unit, it.supplier, usageOf(m, it.id), usageOf(prevMonth(m), it.id)].map(q).join(','));
  download(`材料使用数_${m}.csv`, '\uFEFF' + [['月', '分類', '品名', '仕様・用途', '単位', '仕入先', '使用数', '前月'].map(q).join(','), ...rows].join('\r\n'), 'text/csv');
});

function renderAll() { renderMachines(); renderToday(); renderHistory(); renderSummary(); renderGuide(); renderBase(); renderMaterials(); renderBook(); }

// ---------- フォーム ----------
const form = $('#entry-form');
let editingId = null;

function syncType() {
  form.classList.toggle('is-nonjob', form.type.value !== 'job');
  form.classList.toggle('is-trouble', form.type.value === 'trouble');
  $('.lbl-issue').textContent = form.type.value === 'maint' ? '作業内容（清掃・部品交換・調整など）'
    : form.type.value === 'trouble' ? '症状（何が起きたか）' : '気づき・トラブル・対応内容';
  $('#quick').innerHTML = quickFor(form.type.value).map((q) => `<button type="button" data-quick="${esc(q)}">＋ ${esc(q)}</button>`).join('');
  updateCalc();
  updateHint();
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
  const dp = dewPoint(form.roomTemp.value, form.humidity.value);
  if (dp != null) parts.push(`露点 ${dp.toFixed(1)}℃${dp >= DAMP_TEMP ? `：湿し水（${DAMP_TEMP}℃）より高く、ローラーに結露しやすい` : ''}`);
  $('#calc').textContent = parts.join('　');
}
form.addEventListener('input', () => { updateCalc(); updateHint(); });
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
  const keepVals = { date: form.date.value, machine: form.machine.value, operator: form.operator.value, type: form.type.value };
  form.reset();
  form.date.value = (keep && keepVals.date) || todayStr();
  if (keep) {
    form.type.value = keepVals.type;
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
    status: f.type === 'job' ? f.status : '', start: f.start, end: f.end, roomTemp: f.roomTemp, humidity: f.humidity, note: f.note.trim(),
    ...Object.fromEntries(['cause', 'action', 'downtime'].map((k) => [k, f.type === 'trouble' ? String(f[k] ?? '').trim() : ''])),
    result: f.type === 'trouble' ? f.result : '',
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
    if (!v.includes(qb.dataset.quick)) form.note.value = v ? `${v}、${qb.dataset.quick}` : qb.dataset.quick;
    updateHint();
    form.note.focus();
    return;
  }
  const go = ev.target.closest('[data-guide-open]');
  if (go) {
    openGuide.add(go.dataset.guideOpen); $('#g-q').value = '';
    showTab('guide');
    $(`[data-gname="${CSS.escape(go.dataset.guideOpen)}"]`)?.scrollIntoView({ behavior: 'smooth' });
    return;
  }
  const gr = ev.target.closest('[data-guide-record]');
  if (gr) {
    resetForm(true);
    form.type.value = 'trouble'; form.note.value = gr.dataset.guideRecord;
    syncType(); showTab('today');
    form.scrollIntoView({ behavior: 'smooth' });
    return;
  }
  const rc = ev.target.closest('[data-rm-custom]');
  if (rc && confirm(`「${rc.dataset.rmCustom}」を一覧から外しますか？（過去の記録とメモは残ります）`)) {
    state.customTroubles = state.customTroubles.filter((n) => n !== rc.dataset.rmCustom);
    save(); renderGuide(); syncType();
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
    form.result.value = e.result || 'solved';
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

// 対処法ガイド：開閉の記憶・現場メモの保存・項目追加
document.addEventListener('toggle', (ev) => {
  const d = ev.target.closest?.('[data-gname]');
  if (d) d.open ? openGuide.add(d.dataset.gname) : openGuide.delete(d.dataset.gname);
}, true);
document.addEventListener('change', (ev) => {
  const t = ev.target.closest('[data-gnote]');
  if (!t) return;
  const v = t.value.trim();
  if (v) state.guideNotes[t.dataset.gnote] = v; else delete state.guideNotes[t.dataset.gnote];
  if (save()) toast('メモを保存しました');
});
$('#g-q').addEventListener('input', renderGuide);
$('#custom-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const name = $('#custom-name').value.trim();
  if (!name) return;
  if (troubleNames().includes(name)) { toast('すでにあります'); return; }
  state.customTroubles.push(name); save();
  $('#custom-name').value = ''; openGuide.add(name);
  renderGuide(); syncType(); toast(`「${name}」を追加しました`);
});

// ---------- タブ ----------
function showTab(name) {
  $$('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  $$('.tab-panel').forEach((p) => { p.hidden = p.id !== `tab-${name}`; });
  try { localStorage.setItem(KEY + '.tab', name); } catch {}
  if (name === 'list') renderHistory();
  if (name === 'summary') renderSummary();
  if (name === 'guide') renderGuide();
  if (name === 'mat') renderMaterials();
  if (name === 'book') renderBook();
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
  const head = ['日付', '種類', '印刷機', '担当者', 'ジョブ名', '色数', '用紙', '刷版枚数', '予定枚数', '良品', '段取り(分)', '刷り出しヤレ', '本刷りヤレ', 'ヤレ率(%)', '開始', '終了', '稼働(分)', '本刷り速度(枚/時)', '状態', 'メモ・症状', '原因', '対処', '停止(分)', '結果', '室温(℃)', '湿度(%)', '露点(℃)'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [...state.entries].sort(byDateAsc).map((e) => [
    e.date, TYPE_LABEL[e.type], e.machine, e.operator, e.job, e.colors, e.paper, e.plates, e.planned, e.good, e.makeready, e.wasteSetup, e.waste,
    e.type === 'job' ? wasteRate(num(e.good), wasteOf(e)).toFixed(1) : '', e.start, e.end, minutes(e) || '',
    e.type === 'job' && speed(e) ? Math.round(speed(e)) : '', STATUS_LABEL[e.status] || '', e.note, e.cause, e.action, e.downtime, RESULT_LABEL[e.result] || '', e.roomTemp, e.humidity, dewPoint(e.roomTemp, e.humidity)?.toFixed(1) ?? '',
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
    state.customTroubles = [...new Set([...state.customTroubles, ...(data.customTroubles || [])])];
    state.guideNotes = { ...(data.guideNotes || {}), ...state.guideNotes };
    for (const [mo, c] of Object.entries(data.usage || {})) state.usage[mo] = { ...c, ...(state.usage[mo] || {}) };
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
showTab(['today', 'list', 'guide', 'base', 'book', 'mat', 'summary', 'settings'].includes(startTab) ? startTab : 'today');
