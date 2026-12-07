/* Atlas — installable app. Data lives in the owner's Google Sheet and is reached
   through a private Apps Script endpoint. The endpoint URL and key arrive once per
   device through a pairing link (#pair=...) and are kept only on that device.
   Every change is written to a local outbox first, so a tap is never lost when the
   phone is offline or the sheet is slow; the outbox syncs in order as soon as it can. */
"use strict";
const PALETTE = ["#5B8FD9", "#4FB286", "#CF8B2E", "#C266B2", "#8A93A6"];
const DOW = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const I = {
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  minus: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
  prev: '<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
};
/* Demo mode (?demo) keeps its own storage, so trying the demo never touches real data. */
/* The demo only runs while the address says ?demo. It is never remembered, so an
   installed Atlas (which always opens the plain address) never shows sample data. */
const MODE = (() => { try{ localStorage.removeItem("atlas.mode"); }catch(e){} return new URLSearchParams(location.search).has("demo") ? "demo" : "live"; })();
const DEMO = MODE === "demo";
const SHARED = ["theme", "mode"];
const store = {
  key(k){ return (DEMO && !SHARED.includes(k) ? "atlasdemo." : "atlas.") + k; },
  get(k){ try{ return localStorage.getItem(this.key(k)); }catch(e){ return null; } },
  set(k, v){ try{ localStorage.setItem(this.key(k), v); }catch(e){} }
};
if(DEMO){ store.set("api", "demo"); store.set("key", "demo"); }

/* S = last data from the sheet. D = S with unsynced changes applied (what the screens show). */
let S = null, D = null, tab = "week", calMonth = null, calSel = null, payFilter = "due", stale = false;
if(["chat", "log", "pay", "cal"].includes(location.hash.slice(1))) tab = location.hash.slice(1);   // app shortcuts
let installEvt = null, undoFn = null, bumpIds = [];
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-");
const money = n => "৳" + Math.round(n || 0).toLocaleString("en-IN");
const P = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const iso = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const nice = s => { if(!s) return ""; const d = P(s); return `${DOW[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`; };
const short = s => { if(!s) return ""; const d = P(s); return `${d.getDate()} ${MON[d.getMonth()]}`; };
const clock = ms => { const d = new Date(ms); return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2,"0")} ${d.getHours() < 12 ? "am" : "pm"}`; };
const clients = () => D ? [...new Set([...D.week.map(w => w.client), ...D.payments.map(p => p.client)])] : [];
const color = c => { const i = clients().indexOf(c); return PALETTE[i < 0 ? PALETTE.length - 1 : Math.min(i, PALETTE.length - 1)]; };
const weekly = () => (D && D.weekly) || [];
const sw = c => `<span class="sw" style="background:${color(c)}"></span>`;
const tagCls = s => s === "Paid" || s === "Done" ? "t-good" : /overdue/i.test(s) ? "t-bad" : s === "Due soon" || s === "Behind" ? "t-warn" : "t-none";
const tag = s => s ? `<span class="tag ${tagCls(s)}">${esc(s.charAt(0) + s.slice(1).toLowerCase())}</span>` : "";
const buzz = () => { try{ navigator.vibrate && navigator.vibrate(8); }catch(e){} };
const plural = (n, a, b) => n === 1 ? a : b;
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
function toast(t, undo){
  const e = $("#toast");
  undoFn = undo || null;
  e.innerHTML = `<span>${esc(t)}</span>${undo ? '<button id="undo">Undo</button>' : ""}`;
  e.classList.toggle("act", !!undo);
  e.classList.add("on"); clearTimeout(e._t);
  e._t = setTimeout(() => { e.classList.remove("on"); undoFn = null; }, undo ? 4000 : 1900);
}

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
function netErr(){ const e = new Error("network"); e.net = true; return e; }
async function api(fn, ...args){
  if(DEMO) return DemoAPI(fn, args);
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 25000);
  let j;
  try{
    const res = await fetch(store.get("api"), {
      method: "POST", redirect: "follow", signal: ctl.signal,
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ key: store.get("key"), fn, args })
    });
    j = await res.json();
  }catch(e){ throw netErr(); }
  finally{ clearTimeout(to); }
  if(!j.ok) throw new Error(j.error || "Request failed");
  return j.data;
}

/* ---------- outbox: every change is saved here first, then sent in order ---------- */
const OB = {
  get(){ try{ return JSON.parse(store.get("outbox") || "[]"); }catch(e){ return []; } },
  set(l){ store.set("outbox", JSON.stringify(l)); }
};
let sendingId = null, syncP = null, syncTimer = null;
function enqueue(fn, args){
  const l = OB.get(), last = l[l.length - 1];
  // Quick taps on the same deliverable merge into one row in the sheet.
  if(fn === "addLog" && last && last.id !== sendingId && last.fn === "addLog" && !last.args[3] && !args[3] &&
     last.args[0] === args[0] && last.args[1] === args[1] && last.args[4] === args[4]){
    last.args[2] += args[2];
    if(!last.args[2]) l.pop();
  } else l.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), fn, args });
  OB.set(l);
}
function scheduleSync(ms){ clearTimeout(syncTimer); syncTimer = setTimeout(() => sync(), ms); }
function sync(fetchFresh = true){
  if(!paired()) return Promise.resolve(false);
  if(syncP) return syncP.then(() => OB.get().length ? sync(false) : !stale);
  clearTimeout(syncTimer);
  syncP = runSync(fetchFresh).finally(() => { syncP = null; });
  return syncP;
}
async function runSync(fetchFresh){
  $("#refresh").classList.add("spin");
  let sent = false, ok = true;
  try{
    for(;;){
      const job = OB.get()[0]; if(!job) break;
      sendingId = job.id;
      try{ S = await api(job.fn, ...job.args); sent = true; }
      catch(e){
        if(e.net || /not connected/i.test(e.message)){ ok = false; if(!e.net) toast("This device needs reconnecting."); break; }
        toast("Couldn't save one change: " + e.message);       // the sheet refused it; drop it so the rest can go
      }
      finally{ sendingId = null; }
      OB.set(OB.get().filter(x => x.id !== job.id));
    }
    if(ok && !sent && fetchFresh) S = await api("getData");
  }catch(e){ ok = false; }
  if(ok){ stale = false; store.set("data", JSON.stringify(S)); store.set("synced", String(Date.now())); }
  else { stale = true; if(OB.get().length) scheduleSync(30000); }
  $("#refresh").classList.remove("spin");
  softRender();
  return ok;
}
/* Changes that point at a row number (payments, days) are only sent while online. */
async function direct(fn, ...args){
  if(!navigator.onLine){ toast("You're offline. Try again when you're connected."); return false; }
  enqueue(fn, args); render(false);
  return sync(false);
}

/* S plus whatever is still waiting in the outbox. */
/* Deliverable periods. "week": Sat–Fri from weekStart. "month": calendar month.
   "cycle" (or "cycle N"): a billing cycle that ends on day N (default 10) of each month, so it runs from the day after. */
const CYCLE_DAY = 10;
const perKind = w => /^cycle/i.test(w.per || "") ? "cycle" : w.per === "week" ? "week" : "month";
function period(w, today, weekStart){
  const t = P(today), k = perKind(w);
  let start, end;
  if(k === "week"){ start = P(weekStart); end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6); }
  else if(k === "cycle"){
    const day = Number((String(w.per).match(/\d+/) || [CYCLE_DAY])[0]);
    start = new Date(t.getFullYear(), t.getMonth() - (t.getDate() > day ? 0 : 1), day + 1);
    end = new Date(start.getFullYear(), start.getMonth() + 1, day);
  } else { start = new Date(t.getFullYear(), t.getMonth(), 1); end = new Date(t.getFullYear(), t.getMonth() + 1, 0); }
  return { kind: k, start: iso(start), end: iso(end), left: Math.max(1, Math.round((end - t) / 864e5) + 1) };
}
const perWord = w => perKind(w);

function derive(src){
  if(!src) return null;
  const d = JSON.parse(JSON.stringify(src)), now = iso(new Date());
  if(now > d.today) d.today = now;                      // cached data from an earlier day
  d.pending = 0;
  OB.get().forEach(j => {
    d.pending++;
    if(j.fn === "addLog"){
      const [c, item, n, note, date] = j.args;
      const w = d.week.find(x => x.client === c && x.item === item);
      const pr = w && period(w, d.today, d.weekStart);
      if(w && date >= pr.start && date <= pr.end){
        w.done = Math.max(0, w.done + n); w.left = Math.max(0, w.target - w.done);
        if(!w.left) w.status = "Done"; else if(w.status === "Done") w.status = "";
      }
      d.log.unshift({ date, client: c, item, count: n, note, pending: true });
    } else if(j.fn === "markPaid"){
      const p = d.payments.find(x => x.row === j.args[0]);
      if(p){ p.received = j.args[1] === "" ? p.expected : Number(j.args[1]); p.paidOn = j.args[2]; p.status = "Paid"; }
    }
  });
  return d;
}

/* What to post today to finish on time: each item spread over the days left in its week, month or cycle. */
function plan(){
  const today = {};
  D.log.filter(l => l.date === D.today).forEach(l => { const k = l.client + "|" + l.item; today[k] = (today[k] || 0) + l.count; });
  return D.week.map(w => {
    const dt = Math.max(0, today[w.client + "|" + w.item] || 0);
    const need = Math.ceil((w.left + dt) / period(w, D.today, D.weekStart).left);
    return { ...w, dt, need };
  }).filter(x => x.need > 0);
}


/* Plain suggestions from the data: what is behind, what is due, what is coming up. */
function suggestions(max = 3){
  if(!D) return [];
  const out = [], tm = P(D.today), dow = tm.getDay();
  const dWeek = Math.min(7, Math.max(1, 7 - Math.round((tm - P(D.weekStart)) / 864e5)));
  const inDays = n => iso(new Date(tm.getTime() + n * 864e5));
  // overdue and near payments first: money matters most
  D.payments.filter(p => p.status !== "Paid" && /overdue/i.test(p.status)).forEach(p =>
    out.push({ w: 10, t: `**${p.client}** payment for ${p.month} is overdue. Send a polite reminder today.` }));
  D.payments.filter(p => p.status !== "Paid" && !/overdue/i.test(p.status) && p.dueFrom >= D.today && p.dueFrom <= inDays(3)).forEach(p =>
    out.push({ w: 8, t: `**${p.client}** pays ${p.dueFrom === D.today ? "today" : nice(p.dueFrom)}. A short reminder the day before helps.` }));
  // days coming up
  D.days.filter(d => d.date === inDays(1)).forEach(d =>
    out.push({ w: 7, t: `**${d.client}** ${d.type.toLowerCase()} tomorrow. Plan it tonight${d.type === "Shoot day" ? " and charge your gear" : ""}.` }));
  // pace on deliverables
  D.week.filter(w => w.left > 0).forEach(w => {
    const pr = period(w, D.today, D.weekStart), days = pr.left, rate = w.left / days;
    const unit = w.item.toLowerCase();
    if(w.per === "week" && dWeek === 1) out.push({ w: 9, t: `Deadline is today: **${w.client}** still needs ${w.left} ${unit}.` });
    else if(rate >= 1.5) out.push({ w: 6 + Math.min(2, rate / 2), t: `**${w.client}** needs ${w.left} ${unit} in ${days} days. Batch-make ${Math.ceil(rate * 2)} today so it doesn't pile up.` });
    else if(pr.kind !== "week" && w.done === 0 && Math.round((tm - P(pr.start)) / 864e5) >= 4) out.push({ w: 6, t: `**${w.client}** has no ${unit} yet this ${pr.kind}. About ${Math.ceil(w.left / Math.max(1, days / 7))} a week keeps it on track.` });
    if(pr.kind === "cycle" && days <= 3 && w.left) out.push({ w: 8.5, t: `**${w.client}** cycle ends ${days === 1 ? "today" : nice(pr.end)}: ${w.left} ${unit} still to go.` });
  });
  // light-touch habits
  const total = D.week.reduce((a, w) => a + w.left, 0);
  if(total === 0) out.push({ w: 3, t: "Everything is posted. Use the spare time to get ahead on next week's content." });
  else if(dow === 6 || dow === 0) out.push({ w: 2, t: "Start of the week: plan which posts go out on which day, then tick them off here." });
  return out.sort((a, b) => b.w - a.w).slice(0, max).map(x => x.t);
}

/* ---------- views ---------- */
function ctr(w, idp){
  const k = slug(w.client + "-" + w.item);
  return `<div class="ctr"><button class="step" data-log="${esc(w.client)}|${esc(w.item)}|-1" aria-label="Undo one ${esc(w.item)}">${I.minus}</button>
    <span class="n num" id="${idp}-${k}">${idp === "t" ? Math.min(w.dt, w.need) : w.done}<span>/${idp === "t" ? w.need : w.target}</span></span>
    <button class="step add" data-log="${esc(w.client)}|${esc(w.item)}|1" data-k="${k}" aria-label="Posted one ${esc(w.client)} ${esc(w.item)}">${I.plus}</button></div>`;
}
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
function installCard(){
  if(standalone()) return "";
  if(installEvt) return `<div class="panel install"><div class="grow"><div class="it">Install Atlas</div><div class="faint small">Opens from its own icon like any app, and works offline.</div></div>
    <button class="btn primary" style="width:auto;padding:11px 18px" data-install>Install</button></div>`;
  if(isIOS()) return `<div class="panel install"><div class="grow"><div class="it">Install Atlas</div><div class="faint small">In Safari, tap Share, then Add to Home Screen.</div></div></div>`;
  return "";
}

function vWeek(){
  const t = D.today, tm = P(t), by = {};
  D.week.forEach(w => (by[w.client] = by[w.client] || []).push(w));
  const left = D.week.filter(w => w.per === "week").reduce((a, w) => a + w.left, 0);
  const daysLeft = Math.min(7, Math.max(1, 7 - Math.round((tm - P(D.weekStart)) / 864e5)));
  const pl = plan(), todo = pl.reduce((a, x) => a + Math.max(0, x.need - x.dt), 0), doneToday = pl.reduce((a, x) => a + Math.min(x.dt, x.need), 0);
  const sub = left === 0 ? "Everything for this week is posted." :
    (daysLeft === 1 ? "Friday's deadline is today. " : `${daysLeft} days until Friday's deadline. `) +
    (todo ? `Post ${todo} today to stay on pace.` : "You're on pace for today.");
  const lastLog = D.log.find(l => !l.pending && l.count > 0) || D.log.find(l => l.count > 0);
  const quiet = left > 0 && (!lastLog || (tm - P(lastLog.date)) / 864e5 >= 2);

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
    <p class="hero-l">${plural(left, "post", "posts")} left this week</p>
    <p class="hero-s">${sub}</p>
    ${quiet ? `<p class="nudge">${lastLog ? `Nothing logged since ${DOW[P(lastLog.date).getDay()]} ${short(lastLog.date)}.` : "Nothing logged yet."} Tap + as you post, or catch up on the Log tab.</p>` : ""}
  </section>
  ${installCard()}
  ${(sg => sg.length ? `<div class="panel tips"><div class="tips-h">Suggestions</div>${sg.map(x => `<p>${md(x)}</p>`).join("")}<button class="chip" data-goto="chat">Ask Atlas</button></div>` : "")(suggestions(3))}
  ${pl.length ? `<h2>Today <span class="aside">${doneToday} of ${doneToday + todo} done</span></h2>
  <div class="panel">${pl.map(w => `<div class="del today ${w.dt >= w.need ? "ok" : ""}">
      <div class="nm">${sw(w.client)}<div><span class="what">${esc(w.client)}</span> <span class="muted">${esc(w.item.toLowerCase())}</span>
        <div class="per">${w.left} left this ${perWord(w)}</div></div></div>
      ${ctr(w, "t")}</div>`).join("")}</div>` : ""}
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
  <h2>All deliverables</h2>
  <div class="panel">${Object.entries(by).map(([c, items]) => `<div class="grp">${sw(c)}${esc(c)}</div>
    ${items.map(w => `<div class="del">
      <div><span class="what">${esc(w.item)}</span> <span class="per">${perKind(w) === "cycle" ? `cycle to ${short(period(w, D.today, D.weekStart).end)}` : "per " + perWord(w)}</span>${w.status === "Behind" || w.status === "Done" ? tag(w.status) : ""}</div>
      ${ctr(w, "n")}
      <div class="track"><i data-w="${w.target ? Math.min(1, w.done/w.target) : 0}" style="background:${color(c)}"></i></div></div>`).join("")}`).join("")}</div>
  ${installCard()}`;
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

const itemsFor = c => [...new Set(D.week.filter(w => w.client === c).map(w => w.item))];
function vLog(){
  const cs = [...new Set(D.week.map(w => w.client))];
  const synced = Number(store.get("synced")) || 0;
  return `<h1 class="page-t">Log posts</h1>
  <p class="muted" style="margin:-6px 0 16px">For catching up on several posts at once, or a past date.</p>
  <div class="panel"><div class="form">
    <div class="fields" style="margin-top:0">
      <label>Client<select id="lc">${cs.map(c => `<option>${esc(c)}</option>`).join("")}</select></label>
      <label>Deliverable<select id="li">${itemsFor(cs[0]).map(i => `<option>${esc(i)}</option>`).join("")}</select></label>
    </div>
    <div class="fields">
      <label style="flex:0 0 100px;min-width:100px">How many<input id="ln" type="number" value="1" min="1" inputmode="numeric"></label>
      <label>Date<input id="ld" type="date" value="${D.today}" max="${D.today}"></label>
    </div>
    <div class="fields"><label>Note<input id="lnote" placeholder="Optional"></label></div>
    <button class="btn primary" style="margin-top:16px" id="logbtn">Log posts</button>
  </div></div>
  <h2>Recent</h2>
  <div class="panel">${D.log.length ? D.log.map(l => `<div class="row"><span class="when">${nice(l.date)}</span>${sw(l.client)}
    <span class="grow">${esc(l.client)} <span class="muted">${l.count > 0 ? "+" : ""}${l.count} ${esc(l.item.toLowerCase())}</span>${/^IG:/.test(l.note) ? ` <a class="tag t-good" href="https://www.instagram.com/p/${encodeURIComponent(l.note.slice(3))}/" target="_blank" rel="noopener">Seen on Instagram</a>` : l.note ? ` <span class="faint small">${esc(l.note)}</span>` : ""}${l.pending ? ' <span class="tag t-warn">Waiting to sync</span>' : ""}</span></div>`).join("")
    : '<div class="row muted">Nothing logged yet. Tap + on the Week tab when you post.</div>'}</div>
  <h2>Reminders</h2>
  ${typeof remindPanel === "function" ? remindPanel() : ""}
  <h2>This device</h2>
  <div class="panel"><div class="form"><p class="muted" style="margin:0 0 14px">${synced ? `Last synced with your sheet ${new Date(synced).toDateString() === new Date().toDateString() ? "at " + clock(synced) : "on " + short(iso(new Date(synced)))}.` : "Not synced yet."}
    ${D.pending ? ` ${D.pending} ${plural(D.pending, "change is", "changes are")} saved here and will sync when you're online.` : ""}</p>
    ${DEMO ? '<button class="btn" data-exitdemo>Leave the demo</button>' : '<button class="btn" id="qrbtn">Connect another device</button>'}</div></div>`;
}

function vPair(){
  const app = standalone();
  return `<section class="pair">
    <p class="eyebrow">${app ? "One step left" : "Posts, deadlines and payments"}</p>
    <h1 class="page-t">${app ? "Connect Atlas to your sheet." : "Atlas keeps a freelancer's week on track."}</h1>
    ${app ? "" : "<p>Log each post with one tap or a quick chat message, see what to post today to finish by Friday, and know who pays next. It runs as an app on your phone and PC and works offline.</p>"}
    <div class="panel connect"><div class="form">
      <div class="it">Connect this ${matchMedia("(pointer: coarse)").matches ? "phone" : "device"}</div>
      <ol class="steps">
        <li>On a computer where Atlas already shows your clients, open <b>Log</b> and tap <b>Connect another device</b>.</li>
        <li>Scan the code with this phone's camera and open the link.</li>
        <li>Come back to Atlas. Your clients appear straight away.</li>
      </ol>
      <p class="muted small" style="margin:14px 0 8px">Or paste your private setup link here:</p>
      <div class="fields" style="margin-top:0"><label style="min-width:0"><input id="pairlink" placeholder="https://jawadmgm.github.io/atlas/#pair=…" autocomplete="off" inputmode="url"></label></div>
      <button class="btn primary" data-pairlink style="margin-top:12px">Connect</button>
    </div></div>
    ${installCard()}
    <h2>Just looking?</h2>
    <p class="muted">Try Atlas with made-up sample clients. It's clearly marked as a demo, and nothing you do there touches real data.</p>
    <button class="btn" data-demo style="margin-top:8px">Explore the demo</button>
  </section>`;
}

const VIEWS = {week: vWeek, pay: vPay, cal: vCal, log: vLog}, afterRender = [];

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
function renderSync(){
  const el = $("#sync"); if(!el) return;
  const n = D ? D.pending : 0;
  const synced = Number(store.get("synced")) || 0;
  let msg = "";
  if(n && stale) msg = `${n} ${plural(n, "change", "changes")} saved on this device. ${navigator.onLine ? "Retrying soon." : "They'll sync when you're back online."}`;
  else if(n) msg = "Syncing…";
  else if(stale) msg = navigator.onLine ? "Couldn't reach your sheet." : `You're offline.${synced ? " Showing data from " + (new Date(synced).toDateString() === new Date().toDateString() ? clock(synced) : short(iso(new Date(synced)))) + "." : ""}`;
  el.classList.toggle("demo", DEMO && !msg);
  if(DEMO && !msg){ el.innerHTML = '<span><b>Demo.</b> These are made-up sample clients, not your data.</span><button class="btn ghost" data-reset>Reset</button><button class="btn" data-exitdemo>Leave demo</button>'; el.hidden = false; return; }
  el.innerHTML = msg ? `<span>${esc(msg)}</span>${stale && navigator.onLine ? '<button class="btn ghost" data-retry>Try again</button>' : ""}` : "";
  el.hidden = !msg || !paired();
}
function render(animate){
  document.querySelectorAll(".tabs button").forEach(b => b.classList.toggle("on", b.dataset.t === tab));
  const v = $("#view");
  D = derive(S);
  renderSync();
  if(!paired()){ v.innerHTML = vPair(); $("#tabs").hidden = true; return; }
  $("#tabs").hidden = false;
  if(!D){ v.innerHTML = stale ? '<section class="pair"><h1 class="page-t">Can\'t load</h1><p>Atlas couldn\'t reach your sheet. Check your connection and tap refresh.</p></section>' : ""; return; }
  $("#date").textContent = nice(D.today);
  const keep = tab === "log" ? { c: $("#lc") && $("#lc").value } : null;
  v.innerHTML = VIEWS[tab]();
  if(keep && keep.c && $("#lc")){ $("#lc").value = keep.c; fillItems(); }
  v.classList.remove("enter");
  if(animate){ void v.offsetWidth; v.classList.add("enter"); countUp(); }
  fillBars(animate);
  placePill();
  bumpIds.forEach(id => { const el = document.getElementById(id); if(el){ el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); } });
  bumpIds = [];
  afterRender.forEach(f => f());
}
/* Re-render after background syncs, but never under someone's fingers. */
function softRender(){
  const a = document.activeElement;
  const typing = a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName);
  if(typing || !$("#sheet").hidden){ D = derive(S); renderSync(); return; }
  render(false);
}
function fillItems(){
  const li = $("#li"), c = $("#lc"); if(!li || !c) return;
  const cur = li.value;
  li.innerHTML = itemsFor(c.value).map(i => `<option>${esc(i)}</option>`).join("");
  if(itemsFor(c.value).includes(cur)) li.value = cur;
}

/* ---------- actions ---------- */
function logIt(c, item, n, k, quiet){
  buzz();
  const w = D.week.find(x => x.client === c && x.item === item);
  if(n < 0 && w && w.done <= 0){ toast(`No ${item.toLowerCase()} logged to undo`); return; }
  enqueue("addLog", [c, item, n, "", iso(new Date())]);
  if(k) bumpIds = ["t-" + k, "n-" + k];
  render(false);
  if(!quiet) toast(n > 0 ? `Logged 1 ${c} ${unit(item, 1)}` : `Removed 1 ${c} ${unit(item, 1)}`, n > 0 ? () => logIt(c, item, -n, k, true) : null);
  scheduleSync(1200);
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
  if(e !== p.expected && !(await direct("setExpected", row, e))) return;
  if(r !== ""){ enqueue("markPaid", [row, Number(r), d]); render(false); sync(false); }
  toast("Saved");
}

/* ---------- events ---------- */
document.addEventListener("click", async e => {
  const b = e.target.closest("button, .sheet-modal"); if(!b) return;
  if(b.id === "sheet"){ if(e.target === b) closeSheet(); return; }
  const ds = b.dataset;
  if(b.closest("#tabs")){ if(ds.t && ds.t !== tab){ buzz(); tab = ds.t; render(true); window.scrollTo({top: 0}); } return; }
  if(b.id === "undo"){ const f = undoFn; undoFn = null; $("#toast").classList.remove("on"); if(f){ f(); toast("Undone"); } return; }
  if(b.id === "refresh" || ds.retry !== undefined){ if(paired()){ if(await sync()) toast("Up to date"); else toast(navigator.onLine ? "Couldn't reach your sheet. Try again." : "You're offline. Your changes are saved here."); } return; }
  if(ds.log){ const [c, item, n] = ds.log.split("|"); logIt(c, item, Number(n), ds.k); return; }
  if(ds.paid){ buzz(); const p = D.payments.find(x => x.row === +ds.paid); enqueue("markPaid", [+ds.paid, "", D.today]); render(false); toast(`${p.client} marked paid`); sync(false); return; }
  if(ds.edit){ editPay(+ds.edit); return; }
  if(ds.close !== undefined){ closeSheet(); return; }
  if(ds.save){ savePay(+ds.save); return; }
  if(ds.unpaid){ closeSheet(); if(await direct("clearPaid", +ds.unpaid)) toast("Marked unpaid"); return; }
  if(ds.f){ payFilter = ds.f; document.querySelectorAll("#seg button").forEach(x => x.classList.toggle("on", x === b)); placePill(); setTimeout(() => render(false), 180); return; }
  if(ds.mon){ calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + Number(ds.mon), 1); render(false); return; }
  if(ds.day){ calSel = ds.day; render(false); return; }
  if(ds.del){ if(confirm("Remove this day?") && await direct("deleteDay", +ds.del)) toast("Removed"); return; }
  if(ds.addday){ buzz(); if(await direct("addDay", ds.addday, $("#dc").value, $("#dt").value, $("#dn").value)) toast(`Added to ${short(ds.addday)}`); return; }
  if(ds.install !== undefined){ if(installEvt){ installEvt.prompt(); const r = await installEvt.userChoice.catch(() => null); if(r && r.outcome === "accepted") installEvt = null; render(false); } return; }
  if(ds.demo !== undefined){ location.href = location.pathname + "?demo"; return; }
  if(ds.exitdemo !== undefined){ location.href = location.pathname; return; }
  if(ds.pairlink !== undefined){
    const m = ($("#pairlink").value || "").match(/pair=([^&\s]+)/);
    if(!m){ toast("That doesn't look like a setup link."); return; }
    location.href = location.pathname + "#pair=" + m[1]; location.reload(); return;
  }
  if(ds.reset !== undefined){ ["atlasdemo.server", "atlasdemo.data", "atlasdemo.outbox", "atlasdemo.chat"].forEach(k => localStorage.removeItem(k)); location.reload(); return; }
  if(ds.goto){ tab = ds.goto; render(true); return; }
  if(ds.theme !== undefined){ toggleTheme(); return; }
  if(b.id === "qrbtn"){ showQR(); return; }
  if(b.id === "logbtn"){
    const n = Math.round(Number($("#ln").value)) || 1, c = $("#lc").value, item = $("#li").value, date = $("#ld").value || D.today;
    buzz(); enqueue("addLog", [c, item, n, $("#lnote").value.trim(), date]);
    document.activeElement && document.activeElement.blur();
    render(false); toast(`Logged ${n} ${c} ${item.toLowerCase()}`); sync(false); return;
  }
});
document.addEventListener("change", e => { if(e.target.id === "lc") fillItems(); });
addEventListener("resize", placePill);
addEventListener("online", () => { renderSync(); sync(); });
addEventListener("offline", renderSync);
document.addEventListener("visibilitychange", () => { if(!document.hidden && paired()) sync(); });
setInterval(() => { if(!document.hidden && paired()) sync(); }, 5 * 60 * 1000);
addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; softRender(); });
addEventListener("appinstalled", () => { installEvt = null; softRender(); });

/* ---------- day / night ---------- */
function applyTheme(){
  const pref = store.get("theme") || "auto";
  const t = pref === "auto" ? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : pref;
  document.documentElement.dataset.theme = t;
  const m = document.querySelector('meta[name="theme-color"]'); if(m) m.content = t === "light" ? "#F2EFE8" : "#0B0D11";
  return t;
}
function toggleTheme(){
  const now = document.documentElement.dataset.theme;
  store.set("theme", now === "light" ? "dark" : "light"); buzz();
  document.documentElement.classList.add("theming");
  applyTheme(); toast(document.documentElement.dataset.theme === "light" ? "Day mode" : "Night mode");
  setTimeout(() => document.documentElement.classList.remove("theming"), 500);
}
matchMedia("(prefers-color-scheme: light)").addEventListener("change", applyTheme);

/* ---------- boot ---------- */
(async function boot(){
  const t0 = performance.now();
  const cached = store.get("data");
  if(cached){ try{ S = JSON.parse(cached); }catch(e){} }
  const fresh = paired() ? sync() : null;
  if(fresh && !S) await Promise.race([fresh, new Promise(r => setTimeout(r, 4000))]);
  const wait = Math.max(0, 1100 - (performance.now() - t0));
  setTimeout(() => { $("#splash").classList.add("out"); render(true); }, wait);
})();
if("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
