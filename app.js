/* Atlas — installable app. Data lives in the owner's Google Sheet and is reached
   through a private Apps Script endpoint. The endpoint URL and key arrive once per
   device through a pairing link (#pair=...) and are kept only on that device. */
"use strict";
const PALETTE = ["#5B8FD9", "#4FB286", "#CF8B2E", "#C266B2", "#8A93A6"];
const DOW = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const I = {
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  minus: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
  prev: '<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>'
};
const store = {
  get(k){ try{ return localStorage.getItem("atlas." + k); }catch(e){ return null; } },
  set(k, v){ try{ localStorage.setItem("atlas." + k, v); }catch(e){} }
};

let D = null, tab = "week", busy = false, calMonth = null, calSel = null, payFilter = "due", stale = false;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money = n => "৳" + Math.round(n || 0).toLocaleString("en-IN");
const P = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const iso = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const nice = s => { if(!s) return ""; const d = P(s); return `${DOW[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`; };
const short = s => { if(!s) return ""; const d = P(s); return `${d.getDate()} ${MON[d.getMonth()]}`; };
const clients = () => D ? [...new Set([...D.week.map(w => w.client), ...D.payments.map(p => p.client)])] : [];
const color = c => { const i = clients().indexOf(c); return PALETTE[i < 0 ? PALETTE.length - 1 : Math.min(i, PALETTE.length - 1)]; };
const weekly = () => (D && D.weekly) || [];
const sw = c => `<span class="sw" style="background:${color(c)}"></span>`;
const tagCls = s => s === "Paid" || s === "Done" ? "t-good" : /overdue/i.test(s) ? "t-bad" : s === "Due soon" || s === "Behind" ? "t-warn" : "t-none";
const tag = s => s ? `<span class="tag ${tagCls(s)}">${esc(s.charAt(0) + s.slice(1).toLowerCase())}</span>` : "";
const buzz = () => { try{ navigator.vibrate && navigator.vibrate(8); }catch(e){} };
function toast(t){ const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove("on"), 1900); }

/* ---------- pairing ---------- */
(function pairFromLink(){
  const m = location.hash.match(/pair=([^&]+)/);
  if(!m) return;
  try{
    const cfg = JSON.parse(atob(decodeURIComponent(m[1]).replace(/-/g,"+").replace(/_/g,"/")));
    if(cfg.u && cfg.k){ store.set("api", cfg.u); store.set("key", cfg.k); }
  }catch(e){}
  history.replaceState(null, "", location.pathname);
})();
const paired = () => !!(store.get("api") && store.get("key"));

/* ---------- server ---------- */
async function api(fn, ...args){
  const res = await fetch(store.get("api"), {
    method: "POST", redirect: "follow",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ key: store.get("key"), fn, args })
  });
  const j = await res.json();
  if(!j.ok) throw new Error(j.error || "Request failed");
  return j.data;
}
async function call(fn, ...args){
  if(busy) return false;
  busy = true; $("#refresh").classList.add("spin");
  try{
    D = await api(fn, ...args); stale = false;
    store.set("data", JSON.stringify(D));
    render(false);
    return true;
  }catch(e){
    toast(navigator.onLine ? "Couldn't reach your sheet. Try again." : "You're offline. Showing your last data.");
    stale = true; render(false);
    return false;
  }finally{
    busy = false; $("#refresh").classList.remove("spin");
  }
}
const load = () => call("getData");

/* ---------- views ---------- */
function vWeek(){
  const t = D.today, tm = P(t), by = {};
  D.week.forEach(w => (by[w.client] = by[w.client] || []).push(w));
  const left = D.week.filter(w => w.per === "week").reduce((a, w) => a + w.left, 0);
  const daysLeft = Math.max(1, 7 - Math.round((tm - P(D.weekStart)) / 864e5));
  const sub = left === 0 ? "Everything for this week is posted." :
    daysLeft === 1 ? "Today is the last day before Friday's deadline." : `${daysLeft} days until Friday's deadline.`;

  const monthKey = MON[tm.getMonth()] + " " + tm.getFullYear();
  const mp = D.payments.filter(p => p.month === monthKey);
  const got = mp.reduce((a, p) => a + p.received, 0), exp = mp.reduce((a, p) => a + p.expected, 0);
  const soon = D.payments.filter(p => p.status !== "Paid" && (/overdue/i.test(p.status) || (p.dueFrom <= iso(new Date(tm.getTime() + 7*864e5)) && p.dueBy >= t)));
  const up = D.days.filter(d => d.date >= t && d.date <= iso(new Date(tm.getTime() + 6*864e5))).map(d => ({...d}));
  for(let i = 0; i < 7; i++){ const d = new Date(tm.getTime() + i*864e5); weekly().filter(r => r.dow === d.getDay()).forEach(r => up.push({date: iso(d), client: r.client, type: r.type, note: "weekly"})); }
  up.sort((a, b) => a.date.localeCompare(b.date));

  return `
  <section class="hero">
    <span class="hero-n num" data-count="${left}">${left}</span>
    <p class="hero-l">${left === 1 ? "post" : "posts"} left this week</p>
    <p class="hero-s">${sub}</p>
    ${stale ? '<p class="offline">Showing your last saved data.</p>' : ""}
  </section>
  <h2>Progress <span class="aside">week from ${short(D.weekStart)}</span></h2>
  <div class="panel clients">${Object.entries(by).map(([c, items]) => {
    const d = items.reduce((a, w) => a + Math.min(w.done, w.target), 0), tg = items.reduce((a, w) => a + w.target, 0);
    return `<div class="cl"><span class="nm">${sw(c)}${esc(c)}</span><span class="ct num">${d}<span>/${tg}</span></span>
      <div class="track" role="img" aria-label="${esc(c)} ${d} of ${tg}"><i data-w="${tg ? d/tg : 0}" style="background:${color(c)}"></i></div></div>`;
  }).join("")}</div>
  <div class="panel money">
    <div><div class="lab">${MONTHS[tm.getMonth()]} received</div><div class="big num" data-money="${got}">${money(got)}</div></div>
    <div class="of">of ${money(exp)}</div>
    <div class="track"><i data-w="${exp ? Math.min(1, got/exp) : 0}"></i></div>
  </div>
  ${soon.length ? `<h2>Payments to watch</h2><div class="panel">${soon.map(p => `<div class="row">${sw(p.client)}
    <div class="grow"><div>${esc(p.client)}${tag(p.status)}</div><div class="faint small">Due ${short(p.dueFrom)}</div></div>
    <span class="amt num">${money(p.expected - p.received)}</span><button class="btn" data-paid="${p.row}">Paid</button></div>`).join("")}</div>` : ""}
  ${up.length ? `<h2>Next 7 days</h2><div class="panel">${up.map(d => `<div class="row"><span class="when">${d.date === t ? "Today" : nice(d.date)}</span>${sw(d.client)}
    <span class="grow">${esc(d.client)} <span class="muted">${esc(d.type.toLowerCase())}</span>${d.note ? ` <span class="faint small">${esc(d.note)}</span>` : ""}</span></div>`).join("")}</div>` : ""}
  <h2>Deliverables</h2>
  <div class="panel">${Object.entries(by).map(([c, items]) => `<div class="grp">${sw(c)}${esc(c)}</div>
    ${items.map((w, j) => `<div class="del">
      <div><span class="what">${esc(w.item)}</span> <span class="per">per ${w.per === "week" ? "week" : "month"}</span>${w.status === "Behind" || w.status === "Done" ? tag(w.status) : ""}</div>
      <div class="ctr"><button class="step" data-log="${esc(c)}|${esc(w.item)}|-1" aria-label="Undo one ${esc(w.item)}">${I.minus}</button>
        <span class="n num" id="n-${esc(c)}-${j}">${w.done}<span>/${w.target}</span></span>
        <button class="step add" data-log="${esc(c)}|${esc(w.item)}|1" data-n="n-${esc(c)}-${j}" aria-label="Posted one ${esc(w.item)}">${I.plus}</button></div>
      <div class="track"><i data-w="${w.target ? Math.min(1, w.done/w.target) : 0}" style="background:${color(c)}"></i></div></div>`).join("")}`).join("")}</div>`;
}

function vPay(){
  const t = D.today;
  let list = D.payments;
  if(payFilter === "due") list = list.filter(p => p.status !== "Paid" && p.dueFrom <= iso(new Date(P(t).getTime() + 40*864e5)));
  if(payFilter === "paid") list = list.filter(p => p.status === "Paid").slice().reverse();
  const months = {}; D.payments.forEach(p => { const m = months[p.month] = months[p.month] || {e:0, g:0}; m.e += p.expected; m.g += p.received; });
  const year = String(P(t).getFullYear());
  const ytd = D.payments.filter(p => p.month.endsWith(year)).reduce((a, p) => a + p.received, 0);
  const over = D.payments.filter(p => /overdue/i.test(p.status)).length, soon = D.payments.filter(p => p.status === "Due soon").length;
  const tabs = [["due","Upcoming"],["paid","Paid"],["all","All"],["months","By month"]];
  return `<h1 class="page-t">Payments</h1>
  <div class="figs"><div class="fig"><div class="v num">${money(ytd)}</div><div class="l">Received in ${year}</div></div>
    <div class="fig"><div class="v num" style="${over ? "color:var(--bad)" : ""}">${over}</div><div class="l">Overdue</div></div>
    <div class="fig"><div class="v num">${soon}</div><div class="l">Due soon</div></div></div>
  <div class="seg" id="seg"><span class="pill"></span>${tabs.map(([k, l]) => `<button class="${payFilter === k ? "on" : ""}" data-f="${k}">${l}</button>`).join("")}</div>
  ${payFilter === "months" ? `<div class="panel">${Object.entries(months).map(([m, v]) => `<div class="row"><span class="when">${esc(m)}</span>
      <div class="grow"><div class="track" style="height:6px"><i data-w="${v.e ? Math.min(1, v.g/v.e) : 0}" style="background:var(--bone)"></i></div></div>
      <span class="small num" style="white-space:nowrap">${money(v.g)} <span class="faint">of ${money(v.e)}</span></span></div>`).join("")}</div>` :
  `<div class="panel">${list.length ? list.map(p => `<div class="row">${sw(p.client)}
      <div class="grow"><div>${esc(p.client)} <span class="faint small">${esc(p.month)}</span></div>
        <div class="faint small">Due ${short(p.dueFrom)}${p.dueBy !== p.dueFrom ? "–" + P(p.dueBy).getDate() : ""}${p.paidOn ? ", paid " + short(p.paidOn) : ""}</div></div>
      <div style="text-align:right"><div class="amt num">${money(p.expected)}</div>${tag(p.status)}</div>
      <button class="btn ghost" data-edit="${p.row}">Edit</button></div>`).join("") : '<div class="row muted">No payments in this list.</div>'}</div>`}`;
}

function vCal(){
  const t = P(D.today); if(!calMonth) calMonth = new Date(t.getFullYear(), t.getMonth(), 1);
  const first = calMonth, start = new Date(first); start.setDate(1 - ((first.getDay() - 6 + 7) % 7));
  let cells = "";
  for(let i = 0; i < 42; i++){
    const d = new Date(start); d.setDate(start.getDate() + i);
    if(i >= 35 && d.getMonth() !== first.getMonth()) break;
    const s = iso(d), ev = D.days.filter(x => x.date === s), pays = D.payments.filter(p => p.dueFrom === s);
    cells += `<button class="d ${d.getMonth() !== first.getMonth() ? "o" : ""} ${s === D.today ? "t" : ""} ${s === calSel ? "sel" : ""}" data-day="${s}" aria-label="${nice(s)}">
      <span class="dn">${d.getDate()}</span><span class="mks">${weekly().filter(r => r.dow === d.getDay()).map(r => `<span class="mk ghost" style="background:${color(r.client)}"></span>`).join("")}${ev.map(e => `<span class="mk" style="background:${color(e.client)}"></span>`).join("")}${pays.map(p => `<span class="mk pay" style="background:${color(p.client)}"></span>`).join("")}</span></button>`;
  }
  const sel = calSel || D.today, selEv = D.days.filter(x => x.date === sel), selPay = D.payments.filter(p => p.dueFrom === sel);
  return `<h1 class="page-t">Calendar</h1>
  <div class="panel"><div class="cal-h"><span class="t">${MONTHS[first.getMonth()]} ${first.getFullYear()}</span>
    <button class="icon" data-mon="-1" aria-label="Previous month">${I.prev}</button><button class="icon" data-mon="1" aria-label="Next month">${I.next}</button></div>
    <div class="cal">${[6,0,1,2,3,4,5].map(i => `<div class="h">${DOW[i]}</div>`).join("")}${cells}</div>
    <div class="key"><span><span class="mk" style="background:var(--ink-2)"></span>Shoot, office or meeting</span><span><span class="mk pay" style="background:var(--ink-2)"></span>Payment due</span>${weekly().map(r => `<span><span class="mk ghost" style="background:${color(r.client)}"></span>${esc(r.client)} every ${DOW[r.dow]}</span>`).join("")}</div></div>
  <h2>${nice(sel)}</h2>
  <div class="panel">
    ${selPay.map(p => `<div class="row">${sw(p.client)}<span class="grow">${esc(p.client)} payment</span><span class="amt num">${money(p.expected)}</span>${tag(p.status)}</div>`).join("")}
    ${selEv.map(e => `<div class="row">${sw(e.client)}<span class="grow">${esc(e.client)} <span class="muted">${esc(e.type.toLowerCase())}</span>${e.note ? ` <span class="faint small">${esc(e.note)}</span>` : ""}</span><button class="btn ghost" data-del="${e.row}">Remove</button></div>`).join("")}
    ${!selPay.length && !selEv.length ? '<div class="row muted">Nothing planned. Add a day below.</div>' : ""}
    <div class="form" style="border-top:1px solid var(--line)">
      <div class="fields" style="margin-top:0">
        <label>Client<select id="dc">${clients().map(c => `<option>${esc(c)}</option>`).join("")}</select></label>
        <label>Type<select id="dt"><option>Shoot day</option><option>Office day</option><option>Meeting</option><option>Other</option></select></label>
      </div>
      <div class="fields"><label>Note<input id="dn" placeholder="Optional"></label></div>
      <button class="btn primary" style="margin-top:14px" data-addday="${sel}">Add to ${nice(sel)}</button>
      <p class="note">Paid shoot days add their fee to that month's payment automatically.</p>
    </div>
  </div>`;
}

function vLog(){
  const items = [...new Set(D.week.map(w => w.item))];
  return `<h1 class="page-t">Log posts</h1>
  <p class="muted" style="margin:-6px 0 16px">For catching up on several posts at once, or a past date.</p>
  <div class="panel"><div class="form">
    <div class="fields" style="margin-top:0">
      <label>Client<select id="lc">${clients().map(c => `<option>${esc(c)}</option>`).join("")}</select></label>
      <label>Deliverable<select id="li">${items.map(i => `<option>${esc(i)}</option>`).join("")}</select></label>
    </div>
    <div class="fields">
      <label style="flex:0 0 100px;min-width:100px">How many<input id="ln" type="number" value="1" min="1" inputmode="numeric"></label>
      <label>Date<input id="ld" type="date" value="${D.today}"></label>
    </div>
    <div class="fields"><label>Note<input id="lnote" placeholder="Optional"></label></div>
    <button class="btn primary" style="margin-top:16px" id="logbtn">Log posts</button>
  </div></div>
  <h2>Recent</h2>
  <div class="panel">${D.log.length ? D.log.map(l => `<div class="row"><span class="when">${nice(l.date)}</span>${sw(l.client)}
    <span class="grow">${esc(l.client)} <span class="muted">${l.count > 0 ? "+" : ""}${l.count} ${esc(l.item.toLowerCase())}</span>${l.note ? ` <span class="faint small">${esc(l.note)}</span>` : ""}</span></div>`).join("")
    : '<div class="row muted">Nothing logged yet. Tap + on the Week tab when you post.</div>'}</div>
  <h2>Devices</h2>
  <div class="panel"><div class="form"><p class="muted" style="margin:0 0 14px">Show a code to scan with your phone camera. It connects that phone to your sheet.</p>
    <button class="btn" id="qrbtn">Connect another device</button></div></div>`;
}

function vPair(){
  return `<section class="pair">
    <h1 class="page-t">Connect this device</h1>
    <p>Open your private setup link on this phone or PC. It connects Atlas to your sheet once, and after that it opens straight away.</p>
  </section>`;
}

/* ---------- render & motion ---------- */
function fillBars(animate){
  const bars = document.querySelectorAll(".track i[data-w]");
  if(!animate){ bars.forEach(b => { b.style.transition = "none"; b.style.transform = `scaleX(${b.dataset.w})`; }); return; }
  requestAnimationFrame(() => requestAnimationFrame(() => bars.forEach((b, i) => {
    b.style.transitionDelay = Math.min(i, 8) * 45 + "ms";
    b.style.transform = `scaleX(${b.dataset.w})`;
  })));
}
function countUp(){
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelectorAll("[data-count],[data-money]").forEach(el => {
    const isMoney = el.hasAttribute("data-money");
    const to = Number(isMoney ? el.dataset.money : el.dataset.count);
    if(reduce || !to) return;
    const t0 = performance.now(), dur = isMoney ? 900 : 650;
    const step = now => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3), v = Math.round(to * e);
      el.textContent = isMoney ? money(v) : v; if(k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}
function placePill(){
  const seg = $("#seg"); if(!seg) return;
  const on = seg.querySelector("button.on"), pill = seg.querySelector(".pill");
  pill.style.width = on.offsetWidth + "px"; pill.style.transform = `translateX(${on.offsetLeft - 4}px)`;
}
function render(animate){
  document.querySelectorAll(".tabs button").forEach(b => b.classList.toggle("on", b.dataset.t === tab));
  const v = $("#view");
  if(!paired()){ v.innerHTML = vPair(); $("#tabs").hidden = true; return; }
  $("#tabs").hidden = false;
  if(!D){ v.innerHTML = ""; return; }
  $("#date").textContent = nice(D.today);
  v.innerHTML = ({week: vWeek, pay: vPay, cal: vCal, log: vLog})[tab]();
  v.classList.remove("enter");
  if(animate){ void v.offsetWidth; v.classList.add("enter"); countUp(); }
  fillBars(animate);
  placePill();
}

/* ---------- actions ---------- */
function logIt(c, item, n, numId){
  buzz();
  const w = D.week.find(x => x.client === c && x.item === item);
  if(w){ w.done = Math.max(0, w.done + n); w.left = Math.max(0, w.target - w.done); }
  if(numId){ const el = document.getElementById(numId); if(el){ el.innerHTML = `${w.done}<span>/${w.target}</span>`; el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); } }
  toast(n > 0 ? `Logged one ${c} ${item.toLowerCase()}` : `Removed one ${c} ${item.toLowerCase()}`);
  queue.push(["addLog", c, item, n, "", ""]); flush();
}
const queue = [];
async function flush(){
  if(busy || !queue.length) { if(queue.length) setTimeout(flush, 300); return; }
  const job = queue.shift(); await call(...job); if(queue.length) flush();
}
function editPay(row){
  const p = D.payments.find(x => x.row === row), m = $("#sheet");
  m.innerHTML = `<div class="sheet-card" role="dialog" aria-label="Edit payment"><div class="grab"></div>
    <h3>${esc(p.client)}</h3><div class="faint small">${esc(p.month)}, due ${short(p.dueFrom)}</div>
    <div class="fields"><label>Expected<input id="pe1" type="number" inputmode="numeric" value="${p.expected}"></label>
      <label>Received<input id="pe2" type="number" inputmode="numeric" value="${p.received || ""}" placeholder="0"></label></div>
    <div class="fields"><label>Paid on<input id="pe3" type="date" value="${p.paidOn || D.today}"></label></div>
    <div class="actions">${p.received ? `<button class="btn" data-unpaid="${row}">Mark unpaid</button>` : `<button class="btn" data-close>Cancel</button>`}
      <button class="btn primary" data-save="${row}">Save</button></div></div>`;
  m.hidden = false;
}
function loadQR(){
  return window.QRCode ? Promise.resolve() : new Promise((res, rej) => { const t = document.createElement("script");
    t.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"; t.onload = res; t.onerror = rej; document.head.appendChild(t); });
}
async function showQR(){
  try{ await loadQR(); }catch(e){ toast("Couldn't load the code. Check your connection."); return; }
  const raw = JSON.stringify({ u: store.get("api"), k: store.get("key") });
  const link = location.origin + location.pathname + "#pair=" + btoa(raw).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
  const m = $("#sheet");
  m.innerHTML = `<div class="sheet-card" role="dialog" aria-label="Connect another device"><div class="grab"></div>
    <h3>Scan to connect</h3><div class="faint small">Point your phone camera here and open the link. Then in Chrome tap ⋮ and Install app.</div>
    <div id="qr" style="background:#fff;padding:14px;border-radius:14px;width:max-content;margin:18px auto"></div>
    <div class="actions"><button class="btn primary" data-close>Done</button></div></div>`;
  m.hidden = false;
  new QRCode($("#qr"), { text: link, width: 240, height: 240, correctLevel: QRCode.CorrectLevel.M });
}
const closeSheet = () => { $("#sheet").hidden = true; $("#sheet").innerHTML = ""; };
async function savePay(row){
  const p = D.payments.find(x => x.row === row), e = Number($("#pe1").value), r = $("#pe2").value, d = $("#pe3").value;
  closeSheet();
  if(e !== p.expected) await call("setExpected", row, e);
  if(r !== "") await call("markPaid", row, Number(r), d);
  toast("Saved");
}

/* ---------- events ---------- */
document.addEventListener("click", async e => {
  const b = e.target.closest("button, .sheet-modal"); if(!b) return;
  if(b.id === "sheet"){ if(e.target === b) closeSheet(); return; }
  const ds = b.dataset;
  if(b.closest("#tabs")){ if(ds.t && ds.t !== tab){ buzz(); tab = ds.t; render(true); window.scrollTo({top: 0}); } return; }
  if(b.id === "refresh"){ if(paired()){ await load(); if(!stale) toast("Up to date"); } return; }
  if(ds.log){ const [c, item, n] = ds.log.split("|"); logIt(c, item, Number(n), ds.n); return; }
  if(ds.paid){ buzz(); const p = D.payments.find(x => x.row === +ds.paid); if(await call("markPaid", +ds.paid, "", D.today)) toast(`${p.client} marked paid`); return; }
  if(ds.edit){ editPay(+ds.edit); return; }
  if(ds.close !== undefined){ closeSheet(); return; }
  if(ds.save){ savePay(+ds.save); return; }
  if(ds.unpaid){ closeSheet(); await call("clearPaid", +ds.unpaid); toast("Marked unpaid"); return; }
  if(ds.f){ payFilter = ds.f; document.querySelectorAll("#seg button").forEach(x => x.classList.toggle("on", x === b)); placePill(); setTimeout(() => render(false), 180); return; }
  if(ds.mon){ calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + Number(ds.mon), 1); render(false); return; }
  if(ds.day){ calSel = ds.day; render(false); return; }
  if(ds.del){ if(confirm("Remove this day?")){ await call("deleteDay", +ds.del); toast("Removed"); } return; }
  if(ds.addday){ buzz(); if(await call("addDay", ds.addday, $("#dc").value, $("#dt").value, $("#dn").value)) toast(`Added to ${short(ds.addday)}`); return; }
  if(b.id === "qrbtn"){ showQR(); return; }
  if(b.id === "logbtn"){ buzz(); if(await call("addLog", $("#lc").value, $("#li").value, Number($("#ln").value) || 1, $("#lnote").value, $("#ld").value)) toast("Logged"); return; }
});
addEventListener("resize", placePill);
document.addEventListener("visibilitychange", () => { if(!document.hidden && paired()) load(); });

/* ---------- boot ---------- */
(async function boot(){
  const t0 = performance.now();
  const cached = store.get("data");
  if(cached){ try{ D = JSON.parse(cached); }catch(e){} }
  const fresh = paired() ? (D ? (load(), null) : load()) : null;
  if(fresh) await Promise.race([fresh, new Promise(r => setTimeout(r, 4000))]);
  const wait = Math.max(0, 1100 - (performance.now() - t0));
  setTimeout(() => { $("#splash").classList.add("out"); render(true); }, wait);
})();
if("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
