{
let P = window.PLAN || null;
const $ = s => document.querySelector(s);
const e = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} } };
if (!P) { const x = ls.get('glass.plan', null); if (x?.app === 'glass-skin' && x.plan) P = x }
const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], MON = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/* ---------- dates: the day rolls over at 4am, so a midnight routine still counts for tonight ---------- */
const now = () => new Date(Date.now() - 4 * 36e5);
const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, 0)}-${String(d.getDate()).padStart(2, 0)}`;
const date = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d) };
const add = (k, n) => { const d = date(k); d.setDate(d.getDate() + n); return key(d) };
const today = () => key(now());
const nice = k => { const d = date(k); return `${MON[d.getMonth()]} ${d.getDate()}` };

/* ---------- storage: confirmed copy (S) plus unsent changes (Q), both cached on the device ---------- */
const S = ls.get('glass.cache', {}), Q = ls.get('glass.queue', {}), busy = {};
let db = null, sync = 'Connecting';
const isO = x => x && typeof x === 'object' && !Array.isArray(x);
const merge = (a, b) => { const o = { ...(a || {}) }; for (const k in b || {}) o[k] = isO(b[k]) ? merge(isO(o[k]) ? o[k] : {}, b[k]) : b[k]; return o };
const get = p => Q[p] ? merge(S[p], Q[p]) : S[p] || {};
const list = c => [...new Set([...Object.keys(S), ...Object.keys(Q)])].filter(p => p.startsWith(c + '/')).map(p => ({ id: p.slice(c.length + 1), ...get(p) }));
const keep = () => { ls.set('glass.cache', S); ls.set('glass.queue', Q) };
const put = (p, v) => { Q[p] = merge(Q[p], v); keep(); flush(p) };
async function flush(p) {
  if (!db || busy[p] || !Q[p]) return;
  busy[p] = 1; const sent = JSON.stringify(Q[p]), v = JSON.parse(sent); setSync('Saving');
  try {
    try { await db.doc(p).update(v) } catch (x) { if (x?.code !== 'invalid_argument') throw x; await db.doc(p).set(v) }
    S[p] = merge(S[p], v); if (JSON.stringify(Q[p]) === sent) delete Q[p]; keep(); busy[p] = 0; setSync('Synced'); if (Q[p]) flush(p);
  } catch (x) { busy[p] = 0; setSync('Saved on this device'); setTimeout(() => flush(p), 15000) }
}
const setSync = t => { sync = t; $('#sync').textContent = t };
async function connect() {
  setSync('Connecting');
  try { db = await self.claude?.use?.('db') || null } catch { db = null }
  if (!db) { try { navigator.storage?.persist?.() } catch {} return setSync('Saved here') }
  const late = setTimeout(() => setSync('Offline copy'), 10000);
  for (const c of ['log', 'shelf', 'state', 'doctor']) {
    const q = c === 'log' ? db.collection(c).orderBy('d', 'desc').limit(500) : db.collection(c);
    q.onSnapshot(s => {
      if (!s.metadata.fromCache) { for (const p in S) if (p.startsWith(c + '/')) delete S[p]; clearTimeout(late); if (sync !== 'Saving') setSync('Synced') }
      s.docs.forEach(d => S[c + '/' + d.id] = d.data()); keep(); draw();
    }, () => { clearTimeout(late); setSync('Offline copy') });
  }
  Object.keys(Q).forEach(flush);
}
addEventListener('online', () => Object.keys(Q).forEach(flush));

/* ---------- the routine. All steps come from the plan file. i id, w what, y why, o optional, t timer minutes, a drawing ---------- */
const steps = b => { const x = get('state/routine')[b] || P.base[b].s; return Array.isArray(x) ? x : P.base[b].s };
const BN = b => P.base[b].n;
// shave time for a day: what was picked that day, else the usual time on shave days
const shaveOf = k => { const L = get('log/' + k); return ['am', 'pm', 'no'].includes(L.shave) ? L.shave : L.mode === 'override' ? 'am' : P.grid[date(k).getDay()].b === 'shave' ? (get('state/flags').shaveTime === 'am' ? 'am' : 'pm') : 'no' };
const branch = k => { const m = get('log/' + k).mode; if (m && m !== 'override' && Object.hasOwn(P.base, m)) return m; const v = shaveOf(k), g = P.grid[date(k).getDay()].b; return v === 'pm' ? 'shave' : v === 'am' || g === 'shave' ? 'override' : g };
const morning = k => shaveOf(k) === 'am' && branch(k) === 'override' ? 'amshave' : 'am';
const forDay = (k, part) => { const b = part === 'am' ? morning(k) : branch(k), x = P.extras.filter(x => x.d === date(k).getDay() && x.p === part && branch(k) !== 'irritated').map(x => x.s); return [...x, ...steps(b)] };
const isDone = (k, part, i) => !!get('log/' + k)[part]?.[i];
const count = (k, part) => { const r = forDay(k, part).filter(x => !x.o); return [r.filter(x => isDone(k, part, x.i)).length, r.length] };
const full = k => { const [a, b] = count(k, 'pm'); if (a < b) return ''; if (branch(k) === 'tired') return 'min'; const [c, d] = count(k, 'am'); return c < d ? '' : 'full' };
const held = k => { const h = get('log/' + k).h; return h === 'full' || h === 'min' ? h : '' };
const streak = () => { let k = today(), n = 0; if (!held(k)) k = add(k, -1); while (held(k) && n < 500) { n++; k = add(k, -1) } return n };
const best = () => { let b = 0, r = 0, p = ''; list('log').filter(x => x.h).map(x => x.id).sort().forEach(k => { r = p && add(p, 1) === k ? r + 1 : 1; b = Math.max(b, r); p = k }); return b };
function logPut(k, v) {
  const b0 = held(k), s0 = streak(); put('log/' + k, { d: k, ...v });
  const h = full(k); if (h !== b0) put('log/' + k, { h });
  const s1 = streak();
  if (h && !b0) { const m = s1 > s0 && P.mile[s1]; m ? toast(m[0], m[1]) : toast(h === 'min' ? 'Tired night counts' : 'Day complete', `Streak: ${s1} ${s1 === 1 ? 'day' : 'days'}`) }
}

/* ---------- view state ---------- */
const V = { sel: today(), part: now().getHours() + 4 < 15 ? 'am' : 'pm', mode: ls.get('glass.mode', 'one'), at: null, shelf: 'have', tier: 'All', rx: 0, res: null, off: 0 };
let lastDay = today();
const tick = '<svg viewBox="0 0 24 24"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg>', arrow = '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>';
const A = (a, v = '') => `data-a="${a}" data-v="${e(v)}"`;
const seg = (a, cur, o) => `<div class="seg">${o.map(([v, t]) => `<button ${A(a, v)} aria-pressed="${v === cur}">${t}</button>`).join('')}</div>`;
const chips = s => (Array.isArray(s.t) ? s.t : []).map(Number).filter(m => m > 0).map(m => `<button class="b sm" ${A('timer', m + '|' + s.w)}>${m} min</button>`).join('');

/* ---------- the product lineup. x is a 60 by 110 drawing: f body, g cap or trim, k shine ---------- */
const ART = { // width, height in millimetres, drawing
  pump: [51, 185, '<path class="g" d="M10 3h27v9H29v14h-7V12H10zM18 26h15v12H18z"/><path class="f" d="M5 38h41c3 0 5 2 5 5v136c0 4-2 6-6 6H6c-4 0-6-2-6-6V43c0-3 2-5 5-5z"/><path class="k" d="M8 50v122"/>'],
  tube: [64, 167, '<path class="f" d="M0 7h64l-8 128H8z"/><path class="g" d="M0 0h64v7H0zM9 136h46v27c0 3-1 4-4 4H13c-3 0-4-1-4-4z"/><path class="k" d="M11 18l6 106"/>'],
  slimtube: [45, 150, '<path class="f" d="M0 6h45l-8 118H8z"/><path class="g" d="M0 0h45v6H0zM11 125h23v25H11z"/><path class="k" d="M8 16l5 98"/>'],
  taper: [35, 142, '<path class="f" d="M0 6h35l-7 92H7z"/><path class="g" d="M0 0h35v6H0zM8 99h19l-2 43H10z"/><path class="k" d="M6 14l4 75"/>'],
  airless: [35, 122, '<path class="g" d="M5 3c0-2 1-3 3-3h19c2 0 3 1 3 3v31H5zM3 34h29v9H3z"/><path class="f" d="M0 43h35v74c0 3-2 5-5 5H5c-3 0-5-2-5-5z"/><path class="k" d="M6 52v60"/>'],
  roundpump: [39, 128, '<path class="g" d="M12 2h20v6h-3v9H12zM10 17h19v9H10zM8 26h23v17H8z"/><path class="f" d="M10 43h19c1 7 10 8 10 18v61c0 4-2 6-6 6H6c-4 0-6-2-6-6V61c0-10 9-11 10-18z"/><path class="k" d="M7 66v52"/>'],
  capped: [41, 119, '<path class="g" d="M7 2c0-1 1-2 2-2h23c1 0 2 1 2 2v32H7zM4 34h33v6H4z"/><path class="f" d="M0 40h41v74c0 3-2 5-5 5H5c-3 0-5-2-5-5z"/><path class="k" d="M7 49v60"/>'],
  flask: [62, 162, '<rect class="g" x="17" y="0" width="28" height="27" rx="2"/><path class="f" d="M18 28h26c1 9 18 7 18 21v104c0 6-3 9-9 9H9c-6 0-9-3-9-9V49c0-14 17-12 18-21z"/><path class="k" d="M9 54v94"/>'],
  dropper: [33, 98, '<path class="g" d="M11 7c0-9 11-9 11 0v18H11zM8 24h17v14H8z"/><path class="f" d="M9 38h15c1 6 9 6 9 14v41c0 3-2 5-5 5H5c-3 0-5-2-5-5V52c0-8 8-8 9-14z"/><path class="k" d="M6 57v32"/>'],
  cylinder: [40, 140, '<path class="g" d="M4 3c0-2 1-3 3-3h26c2 0 3 1 3 3v25H4z"/><path class="f" d="M0 34c0-3 2-5 5-5h30c3 0 5 2 5 5v101c0 3-2 5-5 5H5c-3 0-5-2-5-5z"/><path class="k" d="M7 40v90"/>'],
  wand: [15, 112, '<rect class="g" width="15" height="54" rx="1.500"/><rect class="g" x="3" y="54" width="9" height="4"/><rect class="f" y="58" width="15" height="54" rx="1.500"/><path class="k" d="M4 64v42"/>'],
  brush: [24, 118, '<path class="g" d="M3 4c0-3 1-4 4-4h10c3 0 4 1 4 4v42H3z"/><rect class="f" y="47" width="24" height="71" rx="4"/><path class="k" d="M5 54v56"/>'],
  jar: [66, 50, '<rect class="g" width="66" height="18" rx="4"/><path class="f" d="M3 19h60v24c0 5-2 7-7 7H10c-5 0-7-2-7-7z"/><path class="k" d="M10 26v16"/>'],
  bottle: [45, 135, '<rect class="g" x="11" width="23" height="24" rx="2"/><rect class="f" y="25" width="45" height="110" rx="6"/><path class="k" d="M7 36v88"/>'],
  razor: [42, 96, '<rect class="g" y="0" width="42" height="11" rx="3"/><path class="g" d="M17 11h8v8h-8z"/><rect class="f" x="15" y="19" width="12" height="77" rx="4"/><path class="k" d="M18.500 26v62"/>'],
  timer: [62, 74, '<circle class="f" cx="31" cy="43" r="31"/><path class="g" d="M26 0h10v11H26z"/><circle class="g" cx="31" cy="43" r="24"/><path class="h" d="M31 27v16l11 7"/>'],
  towel: [100, 50, '<rect class="g" x="5" width="90" height="25" rx="10"/><rect class="f" y="25" width="100" height="25" rx="11"/><path class="k" d="M12 37h60"/>'],
  sheet: [100, 135, '<path class="g" d="M0 0h100v12H0z"/><rect class="f" y="12" width="100" height="123" rx="2"/><ellipse class="g" cx="50" cy="73" rx="26" ry="35"/><path class="k" d="M9 22v102"/>'],
};
const GUESS = [[/lash|brow/i, 'wand'], [/mask/i, 'sheet'], [/spf|sunscreen/i, 'capped'], [/serum|acid|drop/i, 'dropper'], [/oil/i, 'pump'], [/balm|butter|vaseline/i, 'jar'], [/cream|moistur/i, 'slimtube'], [/wait|let/i, 'timer'], [/gel|wash|cleanser/i, 'tube'], [/towel|pat/i, 'towel'], [/shave|razor/i, 'razor']];
const art = x => Object.hasOwn(ART, x.a || '') ? ART[x.a] : ART[GUESS.find(r => r[0].test(x.w))?.[1] || 'bottle'];
const lineup = (s, done, cur) => { // everything on the shelf shares one scale; the current product is the same drawing, closer up
  const a = s.map(art), wide = Math.min(520, innerWidth - 40), sum = a.reduce((n, x, i) => n + (i === cur ? 0 : x[0]), 0), big = cur < 0 ? 0 : Math.min(1.08, 118 / a[cur][0]);
  const gap = 5 * s.length + 16, small = cur < 0 ? Math.min(.72, (wide - gap) / sum) : Math.min(.5, (wide - gap - a[cur][0] * big) / Math.max(sum, 1));
  return `<div class="line" role="group" aria-label="${done.filter(Boolean).length} of ${s.length} steps done">${s.map((x, i) => { const [w, h, d] = a[i], z = i === cur ? big : small; return `<button class="it ${i === cur ? 'cur' : done[i] ? 'dn' : ''}" ${A('step', i)} aria-label="Step ${i + 1}, ${e(x.w)}${done[i] ? ', done' : ''}"${i === cur ? ' aria-current="step"' : ''}><svg viewBox="0 0 ${w} ${h}" width="${(w * z).toFixed(1)}" height="${(h * z).toFixed(1)}" aria-hidden="true">${d}</svg></button>` }).join('')}</div>`;
};

const RX = { IRRITATED: 'irritated', DEHYDRATED: 'dehydrated', 'POST-SUN': 'sun' };
function vToday() {
  const k = V.sel, t = today(), wd = date(k).getDay(), g = P.grid[wd], b = branch(k), mb = morning(k), s = forDay(k, V.part), fut = k > t, L = get('log/' + k), done = s.map(x => isDone(k, V.part, x.i));
  let cur = V.at !== null && V.at < s.length ? V.at : done.findIndex((d, i) => !d && !s[i].o);
  const [a, n] = count(k, V.part), fin = a === n && V.at === null, c = s[Math.max(cur, 0)], h = held(k);
  const name = BN(V.part === 'am' ? mb : b);
  const head = `<div class="top"><div><p class="m s">${DAY[wd]}, ${nice(k)}${k === t ? '' : fut ? ', preview' : ', past day'}</p><h1>${name}</h1></div>${k === t ? `<div style="flex:none;text-align:right"><b class="d" style="font-size:24px">${streak()}</b><p class="m s">day streak</p></div>` : `<button class="b sm" ${A('goto', t)}>Back to today</button>`}</div>`;
  const one = `<div class="hero">${lineup(s, done, fin ? -1 : cur)}<p class="m s cnt">${fin ? `All ${n} done` : `Step ${cur + 1} of ${s.length}`}</p>
  ${fin ? `<div class="now"><h2>${V.part === 'am' ? 'Morning finished' : 'Night finished'}</h2><p class="m">${h ? 'The whole day is logged.' : V.part === 'pm' ? `Morning is at ${count(k, 'am').join(' of ')}. Finish it to count the day.` : 'Come back tonight for ' + BN(b).toLowerCase() + '.'}</p></div><div class="row"><button class="b" ${A('step', 0)}>Go back through</button>${V.part === 'am' ? `<button class="b c" ${A('part', 'pm')}>See tonight</button>` : ''}</div>`
    : `<div class="now"><h2>${e(c.w)}</h2><p class="m">${e(c.y)}${c.o ? '. Optional' : ''}</p>${c.t ? `<div class="row" style="justify-content:center">${chips(c)}</div>` : ''}</div>
  <div class="go"><button class="b" ${A('step', Math.max(cur - 1, 0))} aria-label="Previous step"><svg viewBox="0 0 24 24" width="24" style="fill:none;stroke:currentColor;stroke-width:2;vertical-align:middle"><path d="M15 5l-7 7 7 7"/></svg></button>${fut ? `<button class="b c" ${A('step', (cur + 1) % s.length)}>Next step</button>` : done[cur] ? `<button class="b c" ${A('step', cur + 1)}>Next</button>` : `<button class="b c" ${A('next', c.i)}>${cur === s.length - 1 ? 'Done' : 'Done, next'}</button>`}</div>
  ${c.o && !done[cur] && !fut ? `<button class="b q sm" ${A('step', cur + 1)}>Skip this one</button>` : ''}`}</div>`;
  const all = `<div>${s.map((x, i) => `<div class="st ${done[i] ? 'on' : ''}"><button ${fut ? 'disabled' : ''} ${A('tog', x.i)} aria-pressed="${done[i]}"><span class="bx">${tick}</span><span><span class="t">${e(x.w)}</span><span class="m s">${e(x.y)}${x.o ? '. Optional' : ''}</span></span></button>${x.t && !done[i] && !fut ? `<button class="b sm" ${A('timer-pick', x.i)}>Timer</button>` : '<span></span>'}</div>`).join('')}</div>`;
  const wide = matchMedia('(min-width:860px)').matches;
  const sv = shaveOf(k), rowBtn = fut ? '' : `<div class="card"><p class="s" style="margin-bottom:8px">Shaving ${k === t ? 'today' : 'that day'}?</p>${seg('shave', sv, [['no', 'No'], ['am', 'Morning'], ['pm', 'Night']])}</div>${V.part === 'pm' ? `<button class="b sm" ${A('mode', 'tired')} aria-pressed="${b === 'tired'}">${b === 'tired' ? 'Back to full routine' : 'Tired mode, 2 min'}</button>` : ''}`;
  const note = V.part === 'am' ? P.notes[mb] : b === 'tired' ? 'Three steps and you keep your streak. The morning list is waived too.' : b === 'override' ? (sv === 'am' ? P.notes.override : 'No shave and no actives tonight. Just cleanse and moisturize.') : b === g.b ? g.note : b === 'shave' ? 'You moved a shave to tonight, so skip the active and don\'t make it up later.' : 'Set from your skin check. Skip the active and don\'t make it up later.';
  const modeUndo = ['irritated', 'dehydrated', 'sun'].includes(b) && V.part === 'pm' ? `<button class="b sm" ${A('mode', b)}>Cancel ${BN(b).toLowerCase()}</button>` : '';
  const side = `<div class="stack">${rowBtn + modeUndo}<div class="card"><h3>${V.part === 'am' ? 'Good to know' : "Tonight's note"}</h3><p class="m s" style="margin-top:6px">${e(note)}</p><p class="s" style="margin-top:12px">Hair: ${e(g.hair.toLowerCase())}${g.extra ? `<br>Mask: ${e(g.extra)}` : ''}</p></div>
  <div class="row"><a class="b sm g" style="display:grid;place-items:center;text-decoration:none;color:inherit" href="#guide-skincheck">Skin check</a>${fut ? '' : `<button class="b sm g" ${A('fill')}>${a === n ? 'Clear all' : 'Mark all'}</button>`}<button class="b sm g" ${A('edit', V.part === 'am' ? mb : b)}>Edit steps</button></div></div>`;
  return head + `<div class="row" style="flex-wrap:nowrap">${`<div class="g">${seg('part', V.part, [['am', 'Morning'], ['pm', 'Night']])}</div>`}${wide ? '' : `<div class="g">${seg('view', V.mode, [['one', 'Step'], ['list', 'List']])}</div>`}</div>
  <div class="two" style="margin-top:12px">${wide ? `<div class="stack" style="gap:26px">${one}${side}</div>${all}` : (V.mode === 'one' ? one : all) + side}</div>`;
}

function vWeek() {
  const t = today(), s0 = add(add(t, -date(t).getDay()), V.off * 7), ks = Array.from({ length: 7 }, (_, i) => add(s0, i));
  const heat = Array.from({ length: 28 }, (_, i) => add(t, i - 27)), h28 = heat.filter(held).length;
  return `<div class="top"><div><p class="m s">${nice(ks[0])} to ${nice(ks[6])}</p><h1>${V.off ? (V.off < 0 ? 'Past week' : 'Coming up') : 'This week'}</h1></div><button class="ic b" style="padding:0" ${A('off', -1)} aria-label="Previous week"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><button class="ic b" style="padding:0" ${A('off', 1)} aria-label="Next week">${arrow}</button></div>
  <div class="wk">${ks.map((k, i) => { const g = P.grid[i], b = branch(k), h = held(k), [x, y] = count(k, 'pm'), [p, q] = count(k, 'am'); return `<button class="card day ${k === t ? 'now2' : ''}" ${A('goto', k)}><span><span class="d">${DAY[i].slice(0, 3)}</span><br><span class="m s">${nice(k)}</span></span><span><b>${e(BN(b))}</b><span class="m s" style="display:block">${morning(k) === 'amshave' ? 'Morning shave, ' : ''}${e(g.hair.toLowerCase())}${g.extra ? ', ' + e(g.extra) : ''}</span></span><span style="display:grid;justify-items:end;gap:5px"><i class="hv ${h}"></i><span class="m s">${h === 'full' ? 'Done' : h === 'min' ? 'Tired' : k > t ? 'Ahead' : `${x + p}/${y + q}`}</span></span></button>` }).join('')}</div>
  <p class="m s" style="margin:14px 0 30px">${e(P.notes.week)}</p>
  <div class="two"><div class="stack"><h2>Streaks</h2><div class="fig"><div><b>${streak()}</b><span class="m s">current</span></div><div><b>${best()}</b><span class="m s">longest</span></div><div><b>${Math.round(h28 / 28 * 100)}%</b><span class="m s">last 28 days</span></div></div><p class="m s">A day counts when every required morning and night step is checked. A tired night counts with just its three steps.</p></div>
  <div class="stack"><h2>Last 28 days</h2><div class="heat">${heat.map(k => `<i class="${held(k)} ${k === t ? 'td' : ''}" title="${nice(k)}">${date(k).getDate()}</i>`).join('')}</div><p class="m s">Bright is a full day, gray is a tired night, dark is not logged.</p></div></div>`;
}

/* ---------- shelf ---------- */
const products = () => { const m = Object.fromEntries(P.shelf.map(x => [x.id, { ...x }])); list('shelf').forEach(x => m[x.id] = { ...m[x.id], ...x }); return Object.values(m).filter(x => !x.gone && x.n) };
const left = x => { if (!x.open || !+x.last) return null; const end = add(x.open, Math.round(+x.last * 30.4)), d = Math.round((date(end) - date(today())) / 864e5); return { d, end, pct: Math.max(0, Math.min(100, d / (+x.last * 30.4) * 100)) } };
const low = x => x.s === 'have' && (x.low || (left(x)?.d ?? 99) <= 14);
const ST = { have: 'Using it', buy: 'To buy', later: 'Buy later', body: 'Back only', finish: 'Finish it off' };
function vShelf() {
  const all = products(), run = all.filter(low), buy = all.filter(x => x.s === 'buy'), have = all.filter(x => ['have', 'body', 'finish'].includes(x.s)), later = all.filter(x => x.s === 'later');
  const cur = { have, buy: [...run, ...buy], later }[V.shelf], gs = [...new Set(cur.map(x => V.shelf === 'buy' && low(x) ? 'Running low' : x.g || 'Other'))];
  const line = x => { const l = left(x); return `<div class="pr"><button ${A('prod', x.id)}><h3>${e(x.n)}</h3><span class="m s">${l && x.s === 'have' ? (l.d < 0 ? 'Should be out by now' : `About ${l.d} days left, until ${nice(l.end)}`) : e(x.p ? `${x.p}. ${x.u || ''}`.replace(/[A-Z]{3,}( [A-Z]+)*/, w => w === 'SPF' ? w : w[0] + w.slice(1).toLowerCase()) : x.u)}</span>${l && x.s === 'have' ? `<div class="bar"><i style="width:${l.pct}%"></i></div>` : ''}</button>${V.shelf === 'have' ? (x.s !== 'have' ? `<span class="chip">${ST[x.s]}</span>` : low(x) ? '<span class="chip bad">Low</span>' : `<button class="b sm" ${A('low', x.id)}>Low?</button>`) : `<button class="b sm" ${A('got', x.id)}>Got it</button>`}</div>` };
  return `<div class="top"><div><p class="m s">${have.length} products${run.length ? `, ${run.length} running low` : ''}</p><h1>Shelf</h1></div><button class="b sm" ${A('prod', 'new')}>Add product</button></div>
  ${seg('shelf', V.shelf, [['have', 'Have'], ['buy', `Buy (${run.length + buy.length})`], ['later', 'Later']])}
  ${V.shelf === 'have' && !all.some(x => x.open) ? `<div class="card" style="margin-top:16px"><h3>Start refill tracking</h3><p class="m s" style="margin-top:6px">Tap a product and set when you opened it and how long one usually lasts. You'll get a countdown, and it moves to Buy when two weeks are left.</p></div>` : ''}
  ${cur.length ? gs.map(g => `<section style="margin-top:26px"><h2>${e(g)}</h2><div class="lst">${cur.filter(x => (V.shelf === 'buy' && low(x) ? 'Running low' : x.g || 'Other') === g).map(line).join('')}</div></section>`).join('') : '<p class="m" style="margin-top:24px">Nothing here right now.</p>'}
  ${V.shelf === 'buy' ? `<div class="card" style="margin-top:22px"><h3>Before you order</h3><p class="m s" style="margin:6px 0 12px">Prices are from August, so check them first.</p><a href="#guide-buying" style="color:#fff">Read the buying notes</a></div>` : ''}`;
}

/* ---------- guide ---------- */
const flags = () => get('state/flags');
const rows = a => `<div class="card lst" style="padding-block:4px">${a.map(([h, t]) => `<div><h3>${e(h)}</h3><p class="m">${e(t)}</p></div>`).join('')}</div>`;
const box = (h, t, w) => `<div class="card ${w ? 'warn' : ''}"><h3>${e(h)}</h3><p class="m">${e(t)}</p></div>`;
const chk = (b, i, h, t = '') => { const on = !!flags()[b]?.[i]; return `<div class="st ${on ? 'on' : ''}"><button ${A('flag', b + '|' + i)} aria-pressed="${on}"><span class="bx">${tick}</span><span><span class="t">${e(h)}</span><span class="m s">${e(t)}</span></span></button></div>` };
const sec = (h, x) => `<section><h2>${e(h)}</h2>${x}</section>`;
const seq = b => (Array.isArray(b) ? b : []).map(x => Object.hasOwn(BL, x[0]) ? BL[x[0]](...x.slice(1)) : '').join('');
const BL = {
  box, rows, p: t => `<p class="m">${e(t)}</p>`, sec: (h, b) => sec(h, seq(b)),
  chk: (b, a) => `<div class="card" style="padding-block:4px">${a.map(x => chk(b, ...x)).join('')}</div>`,
  ol: a => `<ol class="card" style="margin:0;padding-left:38px">${a.map(x => `<li style="padding:7px 4px">${e(x)}</li>`).join('')}</ol>`,
  timer: (w, t) => `<div class="card"><h3 style="margin-bottom:9px">${e(w)} timer</h3><div class="row">${chips({ w, t })}</div></div>`,
  price: a => `<div class="card lst" style="padding-block:4px">${a.map(m => `<div class="row"><span class="g">${e(m[0])}</span><b>${e(m[1])}</b></div>`).join('')}</div>`,
  shavetime: () => { const v = flags().shaveTime === 'am' ? 'am' : 'pm'; return `<div class="card"><h3 style="margin-bottom:9px">When do you usually shave?</h3>${seg('usual', v, [['am', 'Morning'], ['pm', 'Night']])}<p class="m s" style="margin-top:10px">This sets your shave days. You can switch any single day on the Today screen.</p></div>` },
  nights: () => Object.keys(P.base).map(b => sec(BN(b), `<div class="card lst" style="padding-block:4px">${steps(b).map(s => `<div><b>${e(s.w)}</b><p class="m s">${e(s.y)}</p></div>`).join('')}</div>`)).join(''),
  photo: () => { const w = add(today(), -date(today()).getDay()); return `<div class="card" style="padding-block:4px">${chk('photos', w, "This week's photos taken", 'Week of ' + nice(w))}</div>` },
  tiers: () => { const ts = ['All', ...new Set(P.tiers.map(t => t[1]))], nm = t => e(t[0] + t.slice(1).toLowerCase()); return `<div class="row">${ts.map(t => `<button class="b sm ${V.tier === t ? 'c' : ''}" ${A('tier', t)}>${nm(t)}</button>`).join('')}</div><div class="card lst" style="padding-block:4px">${P.tiers.filter(t => V.tier === 'All' || t[1] === V.tier).map(t => `<div><span class="chip ${t[1] === 'KEEP' ? 'on' : t[1] === 'AVOID' ? 'bad' : ''}" style="float:right;margin-left:10px">${nm(t[1])}</span><h3>${e(t[0])}</h3><p class="m">${e(t[2])}</p></div>`).join('')}</div>` },
  doctor: () => { const d = list('doctor').filter(x => !x.gone && x.text).sort((a, b) => (a.o || 0) - (b.o || 0)); return `<p class="m">Private to you. You don't need any of it figured out before you go.</p><div class="card" style="padding-block:4px">${d.length ? d.map(x => `<div class="st ${x.done ? 'on' : ''}"><button ${A('doc', x.id)} aria-pressed="${!!x.done}"><span class="bx">${tick}</span><span class="t">${e(x.text)}</span></button><button class="b q sm" ${A('doc-x', x.id)} aria-label="Remove">Remove</button></div>`).join('') : '<p class="m" style="padding:14px 0">Nothing on the list yet.</p>'}</div><button class="b" ${A('doc-add')}>Add something</button>` },
  skincheck: () => {
    if (V.res && P.rx[V.res]) { const r = P.rx[V.res], m = RX[V.res], T = { IRRITATED: 'Irritated', DEHYDRATED: 'Dehydrated', OILY: 'Oily', BREAKOUT: 'Breakout', 'POST-SUN': 'Too much sun', GRID: 'All clear' }; return `<div class="card stack"><span class="m">${T[V.res] || ''}</span><h2>${e(r[1])}</h2><p>${e(r[2])}</p>${r[3] ? `<p class="m">${e(r[3])}</p>` : ''}<div class="row">${m ? `<button class="b c g" ${A('apply', m)}>Use this tonight</button>` : ''}<button class="b g" ${A('rx', 'reset')}>Start over</button></div></div>` }
    return `<div class="card stack" style="min-height:230px;align-content:space-between"><p class="m">Question ${V.rx + 1} of ${P.rxq.length}</p><h2 style="font-size:28px">${e(P.rxq[V.rx][0])}</h2><div class="row"><button class="b g" ${A('rx', 'no')}>No</button><button class="b c g" ${A('rx', 'yes')}>Yes</button></div></div>`;
  },
};
const vGuide = () => `<div class="top"><div><p class="m s">${e(P.phase)}</p><h1>Guide</h1></div></div><div class="tp">${Object.entries(P.topics).map(([k, t]) => `<a class="card" href="#guide-${e(k)}"><span><h3>${e(t[0])}</h3><span class="m s">${e(t[1])}</span></span>${arrow}</a>`).join('')}</div>`;
const vTopic = k => `<div class="pg"><a href="#guide" class="m" style="display:inline-block;padding:10px 0">Back to guide</a><h1 style="margin-bottom:18px">${e(P.topics[k][0])}</h1><div class="stack">${seq(P.topics[k][2])}</div></div>`;
const vEmpty = () => `<div class="pg"><h1 style="margin:22px 0 10px">Load your plan</h1><p class="m">This app is blank until you add your own plan file. The file stays on this phone and is never uploaded.</p><div class="stack" style="margin-top:22px"><label class="b c" style="display:grid;place-items:center;color:#111;font-size:17px;cursor:pointer">Choose plan file<input type="file" id="pf" accept=".json,application/json,text/plain" style="position:absolute;opacity:0;width:1px;height:1px"></label><label>Or paste it here<textarea id="pt" rows="5" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea></label><button class="b" ${A('plan-paste')}>Load pasted plan</button><p id="pe" role="alert" style="color:var(--bad)"></p></div></div>`;

let route = '';
function draw(top) {
  const h = location.hash.slice(1) || 'today', t = P && h.startsWith('guide-') && Object.hasOwn(P.topics, h.slice(6)) ? h.slice(6) : '';
  document.body.classList.toggle('blank', !P);
  const f = !P ? vEmpty : t ? () => vTopic(t) : { week: vWeek, shelf: vShelf, guide: vGuide }[h] || vToday;
  const act = document.activeElement?.dataset, a = act?.a, v = act?.v;
  if (!P && $('#pt') && !top) return;
  try { $('#view').innerHTML = f() } catch (x) { if (window.PLAN) throw x; $('#view').innerHTML = `<h1>That plan didn't load right</h1><p class="m" style="margin:12px 0 20px">Your check-offs are safe. Load the plan file again.</p><button class="b c" ${A('plan-drop')}>Load it again</button>` }
  if (a) [...document.querySelectorAll('#view [data-a]')].find(x => x.dataset.a === a && x.dataset.v === v)?.focus({ preventScroll: true });
  document.querySelectorAll('nav a').forEach(x => { const on = x.hash === '#' + (t ? 'guide' : { week: 1, shelf: 1, guide: 1 }[h] ? h : 'today'); on ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current') });
  if (top || route !== h) scrollTo(0, 0); route = h;
}

/* ---------- timers ---------- */
let T = ls.get('glass.timers', []), ac, lock;
const mmss = s => { s = Math.max(0, Math.ceil(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return (h ? h + ':' + String(m).padStart(2, 0) : m) + ':' + String(s % 60).padStart(2, 0) };
const beep = () => { try { for (let i = 0; i < 4; i++) { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * .35; o.frequency.value = i % 2 ? 1175 : 880; g.gain.setValueAtTime(.001, t); g.gain.exponentialRampToValueAtTime(.3, t + .03); g.gain.exponentialRampToValueAtTime(.001, t + .3); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + .32) } } catch {} try { navigator.vibrate?.([200, 100, 200, 100, 400]) } catch {} };
function startT(min, w) {
  try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); ac.resume() } catch {}
  T = T.filter(t => t.w !== w); T.push({ id: Date.now(), w, end: Date.now() + min * 6e4 }); ls.set('glass.timers', T); drawT(); wake();
}
const wake = async () => { try { if (T.length && !lock) { lock = await navigator.wakeLock.request('screen'); lock.onrelease = () => lock = null } else if (!T.length) lock?.release() } catch {} };
const drawT = () => { $('#timers').innerHTML = T.map(t => `<div class="tm ${t.rung ? 'end' : ''}"><b data-t="${t.id}">${t.rung ? 'Done' : mmss((t.end - Date.now()) / 1e3)}</b><span>${e(t.w)}</span>${t.rung ? '' : `<button ${A('t-add', t.id)}>+5</button>`}<button ${A('t-x', t.id)}>${t.rung ? 'OK' : 'Stop'}</button></div>`).join('') };
setInterval(() => {
  T.forEach(t => { if (t.rung) return; const s = (t.end - Date.now()) / 1e3; if (s <= 0) { t.rung = 1; ls.set('glass.timers', T); beep(); drawT(); toast('Time is up', t.w) } else { const n = $(`[data-t="${t.id}"]`); if (n) n.textContent = mmss(s) } });
  if (P && today() !== lastDay) { if (V.sel === lastDay) V.sel = today(); lastDay = today(); V.at = null; V.part = 'am'; draw() }
}, 500);

/* ---------- dialogs ---------- */
const D = $('#dlg'); let toT;
const sheet = h => { D.innerHTML = h; if (!D.open) D.showModal(); D.scrollTop = 0 };
const dh = t => `<div class="dh"><h2>${e(t)}</h2><button type="button" class="b sm" ${A('close')}>Close</button></div>`;
const toast = (a, b) => { const t = $('#toast'); t.innerHTML = `<b>${e(a)}</b>${e(b)}`; t.classList.add('on'); clearTimeout(toT); toT = setTimeout(() => t.classList.remove('on'), 4200) };
D.addEventListener('click', x => { if (x.target === D) D.close() });
let E = null;
const readEd = () => E && D.querySelectorAll('.ed').forEach((n, i) => { E.s[i].w = n.querySelector('.ew').value; E.s[i].y = n.querySelector('.ey').value; E.s[i].o = n.querySelector('.eo').checked ? 1 : 0 });
const drawEd = () => sheet(`<div class="in">${dh('Edit ' + BN(E.b).toLowerCase())}<p class="m s">Changes apply every ${E.b.startsWith('am') ? 'morning like this' : 'time this night comes up'}. Days you've already finished stay finished.</p>${E.s.map((s, i) => `<div class="card ed"><input type="text" class="ew" id="ew${i}" value="${e(s.w)}" aria-label="Step ${i + 1}"><input type="text" class="ey" id="ey${i}" value="${e(s.y)}" aria-label="Note for step ${i + 1}"><label style="display:flex;align-items:center;gap:10px;min-height:44px"><input type="checkbox" class="eo" id="eo${i}" ${s.o ? 'checked' : ''} style="width:22px;height:22px;accent-color:#d4d7db">Optional</label><div class="row"><button class="b sm" ${A('ed-up', i)} ${i ? '' : 'disabled'}>Up</button><button class="b sm" ${A('ed-dn', i)} ${i < E.s.length - 1 ? '' : 'disabled'}>Down</button><button class="b sm" ${A('ed-x', i)}>Remove</button></div></div>`).join('')}<button class="b" ${A('ed-add')}>Add a step</button><div class="row"><button class="b g" ${A('ed-reset')}>Use the original</button><button class="b c g" ${A('ed-save')}>Save</button></div></div>`);
function prodSheet(id) {
  const x = id === 'new' ? { s: 'have', g: 'Other' } : products().find(p => p.id === id); if (!x) return;
  const opt = (o, c) => o.map(([v, t]) => `<option value="${v}" ${String(c ?? '') === String(v) ? 'selected' : ''}>${t}</option>`).join('');
  sheet(`<form data-id="${e(id)}">${dh(id === 'new' ? 'Add product' : x.n)}${x.chk ? '<p class="m">Check the label on this one: ' + e(x.u) + '</p>' : ''}
  <label>Name<input type="text" id="pn" value="${e(x.n)}" required></label><label>What it's for<input type="text" id="pu" value="${e(x.u)}"></label>
  <label>Status<select id="ps">${opt(Object.entries(ST), x.s)}</select></label>
  <label>Opened on<input type="date" id="po" value="${e(x.open)}" max="${today()}"></label>
  <label>One usually lasts<select id="pl">${opt([['', "Don't track"], [1, '1 month'], [2, '2 months'], [3, '3 months'], [4, '4 months'], [6, '6 months'], [9, '9 months'], [12, 'A year']], x.last)}</select></label>
  ${id === 'new' ? '' : `<button type="button" class="b" ${A('got', id)}>Opened a new one today</button>`}
  <div class="row">${id === 'new' ? '' : `<button type="button" class="b q g" ${A('prod-x', id)}>Delete</button>`}<button class="b c g">Save</button></div>
  ${x.why ? `<div><h3>Why this one${x.p ? ', ' + e(x.p) + ' in August' : ''}</h3><p class="m">${e(x.why)}</p></div>${(x.notes || []).map(n => `<div><h3>${e(n[0])}</h3><p class="m">${e(n[1])}</p></div>`).join('')}` : ''}</form>`);
}
D.addEventListener('submit', x => {
  x.preventDefault(); const f = x.target, id = f.dataset.id;
  if (id === 'doctor') { const v = $('#dt').value.trim(); if (v) put('doctor/n' + Date.now().toString(36), { text: v, o: Date.now() }); D.close(); return draw() }
  if (id === 'restore') { const n = restore($('#bt').value.trim()); if (!n) { $('#be').textContent = "That doesn't look like a Glass Skin backup. Copy the whole thing and try again."; return } D.close(); toast('Restored', 'Everything from that backup is here now'); return draw() }
  if (id === 'timer') { const m = +$('#tc').value; if (m > 0) { startT(m, $('#tn').value.trim() || 'Timer'); D.close() } return }
  const n = $('#pn').value.trim(); if (!n) return; const isNew = id === 'new', p = isNew ? 'x' + Date.now().toString(36) : id;
  put('shelf/' + p, { n, u: $('#pu').value.trim(), s: $('#ps').value, open: $('#po').value, last: $('#pl').value, ...(isNew ? { g: 'Added by you' } : {}) }); D.close(); draw();
});

const PATH = /^(log\/\d{4}-\d\d-\d\d|shelf\/[\w-]{1,60}|doctor\/[\w-]{1,60}|state\/(flags|routine))$/;
const dump = () => JSON.stringify({ app: 'glass-skin', v: 1, plan: P, data: Object.fromEntries([...new Set([...Object.keys(S), ...Object.keys(Q)])].map(p => [p, get(p)])) });
const setPlan = x => { if (x?.app !== 'glass-skin' || !isO(x.base) || !Array.isArray(x.grid) || x.grid.length !== 7 || !isO(x.topics)) return false; P = x; ls.set('glass.plan', x); return true };
function loadPlan(t) {
  let d; try { d = JSON.parse(t) } catch {}
  if (d?.data ? restore(t) || P : setPlan(d)) { if (D.open) D.close(); toast('Plan loaded', 'It is saved on this phone'); draw(1) } else if ($('#pe')) $('#pe').textContent = "That isn't a Glass Skin plan file. Pick the .json file and try again.";
}
addEventListener('change', async x => { if (x.target.id === 'pf' && x.target.files[0]) loadPlan(await x.target.files[0].text()) });
function restore(t) {
  let d; try { d = JSON.parse(t) } catch {} if (d?.app !== 'glass-skin' || !isO(d.data)) return 0;
  if (d.plan && !window.PLAN) setPlan(d.plan);
  const ok = Object.entries(d.data).filter(([p, v]) => PATH.test(p) && isO(v)); ok.forEach(([p, v]) => put(p, v)); return ok.length + (d.plan ? 1 : 0);
}

/* ---------- actions ---------- */
const act = {
  shave: v => { logPut(V.sel, { shave: v, mode: ['irritated', 'dehydrated', 'sun'].includes(get('log/' + V.sel).mode) && v === 'no' ? get('log/' + V.sel).mode : '' }); V.at = null },
  usual: v => put('state/flags', { shaveTime: v }),
  'plan-paste': () => { loadPlan($('#pt').value.trim()); return 0 }, 'plan-drop': () => { P = null; draw(1); return 0 },
  part: v => { V.part = v; V.at = null }, view: v => { V.mode = v; ls.set('glass.mode', v) },
  goto: v => { V.sel = v; V.at = null; V.part = v === today() ? (now().getHours() + 4 < 15 ? 'am' : 'pm') : 'pm'; if (location.hash.slice(1) !== 'today') { location.hash = 'today'; return 0 } draw(1); return 0 },
  step: v => { const n = forDay(V.sel, V.part).length; V.at = +v >= n ? null : +v },
  next: i => { const s = forDay(V.sel, V.part), at = s.findIndex(x => x.i === i); logPut(V.sel, { [V.part]: { [i]: true } }); const nx = s.findIndex((x, j) => j > at && !isDone(V.sel, V.part, x.i)); V.at = nx < 0 ? null : nx },
  tog: i => { logPut(V.sel, { [V.part]: { [i]: !isDone(V.sel, V.part, i) } }); V.at = null },
  fill: () => { const s = forDay(V.sel, V.part).filter(x => !x.o), [a, n] = count(V.sel, V.part), on = a < n; logPut(V.sel, { [V.part]: Object.fromEntries((on ? s : forDay(V.sel, V.part)).map(x => [x.i, on])) }); V.at = null },
  mode: m => { logPut(V.sel, { mode: branch(V.sel) === m ? '' : m }); V.at = null },
  apply: m => { logPut(today(), { mode: m }); V.sel = today(); V.part = 'pm'; V.at = null; V.res = null; V.rx = 0; location.hash = 'today'; return 0 },
  off: v => { V.off += +v }, shelf: v => { V.shelf = v }, tier: v => { V.tier = v },
  rx: v => { if (v === 'reset') { V.rx = 0; V.res = null } else if (v === 'yes') V.res = P.rxq[V.rx][1]; else if (++V.rx >= P.rxq.length) { V.res = 'GRID'; V.rx = 0 } },
  flag: v => { const [b, i] = v.split('|'); put('state/flags', { [b]: { [i]: !flags()[b]?.[i] } }) },
  doc: i => put('doctor/' + i, { done: !get('doctor/' + i).done }), 'doc-x': i => put('doctor/' + i, { gone: true }),
  'doc-add': () => { sheet(`<form data-id="doctor">${dh('Add to your list')}<label>What do you want to bring up?<input type="text" id="dt" required></label><button class="b c">Add</button></form>`); return 0 },
  prod: i => { prodSheet(i); return 0 }, low: i => put('shelf/' + i, { low: true, n: products().find(x => x.id === i).n }),
  got: i => { const x = products().find(x => x.id === i); put('shelf/' + i, { n: x.n, s: 'have', low: false, open: today() }); if (D.open) D.close(); toast('On the shelf', x.n + ', opened today') },
  'prod-x': i => { put('shelf/' + i, { gone: true }); D.close(); toast('Deleted', 'It is off your shelf') },
  timer: v => { const [m, ...w] = v.split('|'); startT(+m, w.join('|')); if (D.open) D.close(); return 0 },
  'timer-pick': i => { const s = forDay(V.sel, V.part).find(x => x.i === i); sheet(`<div class="in">${dh(s.w)}<div class="row">${chips(s).replace(/b sm/g, 'b g')}</div><p class="m s">Keep this page open to hear it ring.</p></div>`); return 0 },
  'timer-sheet': () => { sheet(`<div class="in">${dh('Timers')}${[['Post-shave gel', [5, 10, 15, 30]], ['Sheet mask', [15, 20]], ['Clay mask', [5, 8]], ['LED mask', [10, 15, 20]]].map(([w, t]) => `<div><h3 style="margin-bottom:8px">${w}</h3><div class="row">${chips({ w, t })}</div></div>`).join('')}<form data-id="timer" style="padding:0"><div class="row"><label class="g">Name<input type="text" id="tn" placeholder="Timer"></label><label style="width:96px">Minutes<input type="number" id="tc" inputmode="numeric" min="1" max="180" value="10"></label></div><button class="b c">Start</button></form><p class="m s">Keep this page open to hear it ring. If you leave and come back, the countdown is still right.</p></div>`); return 0 },
  't-x': i => { T = T.filter(t => t.id != i); ls.set('glass.timers', T); drawT(); wake(); return 0 }, 't-add': i => { T.find(t => t.id == i).end += 3e5; ls.set('glass.timers', T); return 0 },
  close: () => { D.close(); return 0 },
  backup: () => { sheet(`<form data-id="restore">${dh('Backup and move')}<p class="m">${db ? 'You are synced across devices signed in to Claude.' : 'Everything is saved on this device only. Copy a backup now and then so you never lose your streak.'}</p><button type="button" class="b c" ${A('bk-copy')}>Copy backup</button>${self.claude ? '' : `<button type="button" class="b" ${A('bk-file')}>Save backup file</button>`}<label>Paste a backup to restore it here<textarea id="bt" rows="4" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea></label><p id="be" class="s" style="color:var(--bad)" role="alert"></p><button class="b">Restore</button><p class="m s">Your plan and doctor list are included, so keep backups private.</p>${window.PLAN ? '' : `<label class="b" style="display:grid;place-items:center;color:inherit;cursor:pointer">Load a new plan file<input type="file" id="pf" accept=".json,application/json,text/plain" style="position:absolute;opacity:0;width:1px;height:1px"></label>`}</form>`); return 0 },
  'bk-copy': () => { navigator.clipboard.writeText(dump()).then(() => toast('Copied', 'Paste it into the other app, or into Notes'), () => { $('#bt').value = dump(); $('#bt').select(); $('#be').textContent = 'Copying was blocked. Select the text above and copy it yourself.' }); return 0 },
  'bk-file': () => { const f = new File([dump()], `glass-skin-${today()}.json`, { type: 'application/json' }); if (navigator.canShare?.({ files: [f] })) navigator.share({ files: [f] }).catch(() => {}); else { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click() } return 0 },
  edit: b => { E = { b, s: steps(b).map(x => ({ ...x })) }; drawEd(); return 0 },
  'ed-up': i => { readEd(); i = +i; [E.s[i - 1], E.s[i]] = [E.s[i], E.s[i - 1]]; const y = D.scrollTop; drawEd(); D.scrollTop = y; return 0 }, 'ed-dn': i => act['ed-up'](+i + 1),
  'ed-x': i => { readEd(); if (E.s.length > 1) E.s.splice(+i, 1); const y = D.scrollTop; drawEd(); D.scrollTop = y; return 0 },
  'ed-add': () => { readEd(); E.s.push({ i: 'c' + Date.now().toString(36), w: '', y: '', o: 0 }); drawEd(); const f = D.querySelectorAll('.ew'); f[f.length - 1].focus(); return 0 },
  'ed-save': () => { readEd(); const s = E.s.filter(x => x.w.trim()); if (s.length) put('state/routine', { [E.b]: s }); D.close(); toast('Saved', BN(E.b) + ' updated') },
  'ed-reset': () => { put('state/routine', { [E.b]: P.base[E.b].s }); D.close(); toast('Reset', BN(E.b) + ' is back to the original') },
};
addEventListener('click', x => { const n = x.target.closest?.('[data-a]'); if (!n || n.disabled) return; if (act[n.dataset.a]?.(n.dataset.v) !== 0) draw() });
addEventListener('hashchange', () => draw());
addEventListener('visibilitychange', () => { if (!document.hidden) { wake(); drawT() } });
matchMedia('(min-width:860px)').addEventListener('change', () => draw());
const boot = d => { if (d?.sel) Object.assign(V, d); draw(); drawT(); connect() };
const hot = self.claude?.hot; hot?.snapshot?.(() => ({ ...V }));
hot?.ready ? hot.ready(boot) : boot(hot?.data);
}
