/* Atlas chat — tell Atlas what you did in plain words ("posted 2 carousels for Northwind",
   "Lumen paid", "shoot day Kite tomorrow", "what's left today?").
   It runs entirely on this device: nothing you type is sent anywhere except the
   resulting change, which goes to your own sheet through the same outbox as a tap. */
"use strict";

const CHAT_MAX = 60;
const NUMW = { a:1, an:1, one:1, single:1, two:2, couple:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10, eleven:11, twelve:12 };
/* Nicknames you teach it ("nw means Northwind") are kept on this device only. */
const nick = { get(){ try{ return JSON.parse(store.get("nicknames") || "{}"); }catch(e){ return {}; } }, set(o){ store.set("nicknames", JSON.stringify(o)); } };
const WD = ["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];
const MONW = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
const ITEM_SYN = { stories: "story", storys: "story", repost: "repost", reposts: "repost", reshare: "repost", reshared: "repost", shared: "repost",
  carosel: "carousel", carousal: "carousel", carousels: "carousel", slide: "carousel", slides: "carousel", reels: "reel", video: "reel", videos: "reel" };

const chatLog = {
  get(){ try{ return JSON.parse(store.get("chat") || "[]"); }catch(e){ return []; } },
  push(m){ const l = this.get(); l.push(m); store.set("chat", JSON.stringify(l.slice(-CHAT_MAX))); }
};
let lastActs = [];   // what the last message did, so "undo" can reverse it

/* ---------- text helpers ---------- */
const norm = s => String(s).toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9/ ]+/g, " ").replace(/\s+/g, " ").trim();
const sing = w => ITEM_SYN[w] || (w.length > 3 ? w.replace(/ies$/, "y").replace(/s$/, "") : w);
const unit = (item, n) => { const w = item.toLowerCase().split(" "); if(Math.abs(n) === 1){ const l = w.pop(); w.push(l.replace(/ies$/, "y").replace(/([^s])s$/, "$1")); } return w.join(" "); };
const words = s => norm(s).split(" ").filter(Boolean).map(sing);
const hasWord = (text, phrase) => new RegExp(`(^|\\s)${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|\\s)`).test(text);

function clientAliases(){
  const nk = nick.get();
  return clients().map(c => {
    const n = norm(c), k = n.replace(/ /g, ""), ws = n.split(" ");
    const names = [n, k, ...Object.keys(nk).filter(x => nk[x] === c)];
    if(ws.length > 1){ if(ws[0].length >= 4) names.push(ws[0]); names.push(ws.map(w => w[0]).join("")); }
    return { c, k, names };
  });
}
function findClients(text){
  const t = norm(text), out = [], tw = t.split(" ");
  clientAliases().forEach(({c, k, names}) => {
    let pos = -1;
    names.forEach(n => { const m = t.match(new RegExp(`(^|\\s)${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|\\s)`)); if(m && (pos < 0 || m.index < pos)) pos = m.index; });
    // a word of 4+ letters that starts the client's name also counts ("north" for "Northwind")
    if(pos < 0) tw.forEach(w => { if(pos < 0 && w.length >= 4 && k.startsWith(w)) pos = t.indexOf(w); });
    if(pos >= 0) out.push({ c, pos });
  });
  return out.sort((a, b) => a.pos - b.pos).map(x => x.c);
}
/* Example sentences built from the real clients, so the help fits whoever uses it. */
function ex(){
  const w = D.week[0] || { client: "a client", item: "post" }, cs = clients();
  const w2 = D.week.find(x => x.client !== w.client) || w;
  return { log: `posted 2 ${unit(w.item, 2)} for ${w.client}`, multi: `${w2.client} 1 ${unit(w2.item, 1)} yesterday`,
    paid: `${cs[cs.length - 1] || w.client} paid`, day: `shoot day ${w2.client} on ${short(iso(new Date(P(D.today).getTime() + 5*864e5)))}`, c: w.client };
}

/* Dates: today, yesterday, tomorrow, weekday names, "3 dec", "dec 3", "3/12". Returns [iso, text without the date]. */
function takeDate(text, future){
  let t = norm(text), d = null;
  const base = P(D.today);
  const set = (re, f) => { if(d) return; const m = t.match(re); if(m){ d = f(m); t = (t.slice(0, m.index) + " " + t.slice(m.index + m[0].length)).replace(/\s+/g, " ").trim(); } };
  set(/\b(day before yesterday)\b/, () => new Date(base.getTime() - 2*864e5));
  set(/\byesterday\b|\byday\b/, () => new Date(base.getTime() - 864e5));
  set(/\btomorrow\b|\btmrw?\b/, () => new Date(base.getTime() + 864e5));
  set(/\btoday\b|\btonight\b/, () => base);
  set(/\b(\d{1,2})(?:st|nd|rd|th)?(?: of)? (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/, m => new Date(base.getFullYear(), MONW.indexOf(m[2]), +m[1]));
  set(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{1,2})(?:st|nd|rd|th)?\b/, m => new Date(base.getFullYear(), MONW.indexOf(m[1]), +m[2]));
  set(/\b(\d{1,2})\/(\d{1,2})\b/, m => new Date(base.getFullYear(), +m[2] - 1, +m[1]));
  set(/\b(?:on |last |next |this )?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday)?\b/, m => {
    const want = WD.findIndex(w => w.startsWith(m[1].slice(0, 3)));
    const diff = future ? ((want - base.getDay() + 7) % 7 || 7) : -(((base.getDay() - want + 7) % 7));
    return new Date(base.getTime() + diff * 864e5);
  });
  // Dates without a year that land far from today belong to the neighbouring year.
  if(d){ const gap = (d - base) / 864e5; if(gap > 200) d.setFullYear(d.getFullYear() - 1); if(gap < -200) d.setFullYear(d.getFullYear() + 1); }
  return [d ? iso(d) : null, t];
}

function takeCount(clause){
  const m = clause.match(/(^|\s)(\d{1,3})(?=\s|$|x)/);
  if(m) return +m[2];
  for(const w of norm(clause).split(" ")) if(NUMW[w] && w !== "a" && w !== "an") return NUMW[w];
  return 1;
}

/* Pick the deliverable a clause talks about. */
function matchItem(clause, client){
  const tw = words(clause);
  const pool = D.week.filter(w => !client || w.client === client);
  let best = [], bestScore = 0;
  pool.forEach(w => {
    const iw = words(w.item);
    let s = 0;
    iw.forEach(x => { if(tw.includes(x)) s += x === "post" ? 0.4 : x === "new" ? 0.2 : 1; });
    if(iw.includes("repost") && !tw.includes("repost")) s -= 0.5;   // "story" means a new story unless "repost" is said
    if(s > bestScore + 1e-9){ best = [w]; bestScore = s; }
    else if(s > 0 && Math.abs(s - bestScore) < 1e-9) best.push(w);
  });
  if(!best.length && client){
    const own = D.week.filter(w => w.client === client);
    if(own.length === 1) return { hit: own[0] };
    return { ask: own };
  }
  if(best.length === 1) return { hit: best[0] };
  if(best.length > 1) return { ask: best };
  return {};
}

/* ---------- understanding a message ---------- */
function understand(raw){
  const text = norm(raw);
  if(!text) return { say: `Tell me what you did, like **${ex().log}**.` };
  if(/^(hi|hello|hey|yo|salam|assalamu ?alaikum|good (morning|evening|afternoon))\b/.test(text) && text.split(" ").length <= 4) return { query: "today" };
  if(/^(help|\?|what can you do|commands?|how does this work)/.test(text)) return { help: true };
  const nm = !/^(how|what|who|when|where|which|why|is|are|did|does|do)\b/.test(text) && text.match(/^(?:call |nickname )?([a-z0-9 ]{2,20}?) (?:means|is|=|stands for) ([a-z0-9 ]+)$/);
  if(nm){ const c = findClients(nm[2])[0]; if(c && !findClients(nm[1]).length){ const o = nick.get(); o[nm[1].trim()] = c; nick.set(o); return { say: `Got it. **${nm[1].trim()}** now means **${c}** on this device.` }; } }
  if(/^(undo|undo that|undo last|oops|scratch that|cancel that|revert)$/.test(text)) return { undo: true };

  const neg = /(^|\s)(remove|undo|minus|delete|deleted|unlog|take back|wrong|mistake|less)(\s|$)/.test(text);
  const question = /\?\s*$/.test(raw.trim()) || /^(suggest|advice|tips?|focus|priorities|what next|what should|what|whats|how|show|which|when|any|is|are|do|did|list|status|summary|left|remaining|pending|today|week|this week|plan)\b/.test(text);

  // Payments
  if(/(^|\s)(paid|pays|payment|received|got|sent me|cleared)(\s|$)/.test(text) && !question){
    const cs = findClients(text);
    if(!cs.length) return { say: "Which client paid?", chips: clients().map(c => `${c} paid`) };
    const [date] = takeDate(text, false);
    const amt = (raw.match(/(\d[\d,]{2,})/) || [])[1];
    return { pay: cs.map(c => ({ c, amount: amt ? Number(amt.replace(/,/g, "")) : "", date: date || D.today })) };
  }

  // Shoot, office and meeting days
  const dayType = /\bshoot|shooting\b/.test(text) ? "Shoot day" : /\boffice\b/.test(text) ? "Office day" : /\bmeeting|meet|call\b/.test(text) ? "Meeting" : null;
  if(dayType && !question){
    const [date, rest] = takeDate(text, true);
    const cs = findClients(rest);
    if(!cs.length) return { say: `Which client is the ${dayType.toLowerCase()} for?` };
    if(!date) return { say: `Which day is the ${cs[0]} ${dayType.toLowerCase()}? Say something like **${dayType.toLowerCase()} ${cs[0]} tomorrow** or **on 12 Dec**.` };
    return { day: { date, c: cs[0], type: dayType, remove: neg } };
  }

  if(question) return { query: text };

  // Logging posts, possibly several in one message: "kite 1 reel and 3 stories, northwind carousel"
  const [date, rest] = takeDate(text, false);
  if(date && date > D.today) return { say: "That date is in the future. Log posts once they're up." };
  const parts = rest.split(/\s*(?:,|;|\+|&|\band\b|\balso\b|\bplus\b|\bthen\b)\s*/).filter(p => p.trim());
  const logs = [], unclear = [];
  let client = null;
  parts.forEach(p => {
    const cs = findClients(p);
    if(cs.length) client = cs[0];
    const m = matchItem(p, cs[0] || client);
    if(m.hit) logs.push({ c: m.hit.client, item: m.hit.item, n: takeCount(p) * (neg ? -1 : 1) });
    else if(words(p).some(w => !/^(i|posted|post|did|done|made|uploaded|published|just|have|has|the|for|of|on|in|to|today|more|another)$/.test(w) && !/^\d+$/.test(w)))
      unclear.push({ p, ask: m.ask });
  });
  if(logs.length) return { logs, date: date || D.today, unclear };
  if(unclear.length && unclear[0].ask) return { say: "Which one did you mean?", chips: unclear[0].ask.map(w => `${neg ? "remove" : "posted"} 1 ${w.client} ${w.item.toLowerCase()}`) };
  return { say: `I didn't catch that. Try **${ex().log}**, **${ex().paid}**, **${ex().day}** or **what's left today?**`, chips: ["What's left today?", "Help"] };
}

/* ---------- answering questions from the data on this device ---------- */
function answer(q){
  const cs = findClients(q);
  if(/suggest|advice|advise|should i|focus|tip|idea|priorit|next/.test(q)){ const sg = suggestions(6); return sg.length ? "Here's what I'd do:\n" + sg.map(x => "• " + x).join("\n") : "You're on top of everything right now."; }
  if(/pay|due|money|owe|earn|received/.test(q)){
    const open = D.payments.filter(p => p.status !== "Paid" && (!cs.length || cs.includes(p.client)))
      .filter(p => /overdue/i.test(p.status) || p.dueFrom <= iso(new Date(P(D.today).getTime() + 40*864e5)));
    if(!open.length) return "Nothing is due in the next few weeks.";
    return "Payments coming up:\n" + open.map(p => `• **${p.client}** ${money(p.expected - p.received)}, due ${short(p.dueFrom)}${/overdue/i.test(p.status) ? " (overdue)" : ""}`).join("\n");
  }
  if(/shoot|office|meeting|calendar|schedule|plan(ned)?\b|\bdays?\b/.test(q) && !/left|today.*post/.test(q)){
    const end = iso(new Date(P(D.today).getTime() + 13*864e5));
    const up = D.days.filter(d => d.date >= D.today && d.date <= end && (!cs.length || cs.includes(d.client)));
    if(!up.length) return "No shoot, office or meeting days in the next two weeks." + (weekly().length ? ` (${weekly().map(r => `${r.client} ${r.type.toLowerCase()} every ${DOW[r.dow]}`).join(", ")}.)` : "");
    return "Coming up:\n" + up.map(d => `• ${nice(d.date)}: **${d.client}** ${d.type.toLowerCase()}`).join("\n");
  }
  if(cs.length){
    return cs.map(c => {
      const items = D.week.filter(w => w.client === c);
      return `**${c}**\n` + items.map(w => `• ${w.item}: ${w.done} of ${w.target} this ${perWord(w)}${w.left ? `, ${w.left} left` : ", done"}`).join("\n");
    }).join("\n\n");
  }
  const pl = plan(), todo = pl.filter(x => x.need > x.dt);
  const left = D.week.filter(w => w.left > 0);
  if(!left.length) return "Everything is posted for this week and month. Nice.";
  let s = todo.length ? "To stay on pace today:\n" + todo.map(x => `• **${x.client}** ${x.need - x.dt} ${unit(x.item, x.need - x.dt)}`).join("\n") : "You're on pace for today.";
  s += "\n\nStill left:\n" + left.map(w => `• ${w.client} ${w.item.toLowerCase()}: ${w.left} this ${perWord(w)}`).join("\n");
  return s;
}

const HELP = () => { const e = ex(); return `Tell me what you did and I'll update your sheet. For example:
• **${e.log}**
• **${e.multi}**
• **remove 1 ${unit((D.week[0] || {item: "post"}).item, 1)} for ${e.c}**
• **${e.paid}**, or with the amount: **${e.paid} 5000**
• **${e.day}**
• **what's left today?**, **payments due?**, **how is ${e.c} doing?**, **what should I focus on?**
• **undo** reverses the last thing I did.
• Teach me a nickname: **nw means ${e.c}**`; };

/* ---------- doing it ---------- */
async function handle(raw){
  const r = understand(raw);
  if(r.help) return { text: HELP() };
  if(r.say) return { text: r.say, chips: r.chips };
  if(r.query) return { text: answer(r.query) };

  if(r.undo){
    if(!lastActs.length) return { text: "There's nothing from this chat to undo." };
    const acts = lastActs; lastActs = [];
    for(const a of acts){
      if(a.fn === "addLog") enqueue("addLog", [a.args[0], a.args[1], -a.args[2], a.args[3], a.args[4]]);
      if(a.fn === "markPaid"){ if(!(await direct("clearPaid", a.args[0]))) return { text: "I couldn't undo the payment. You're offline; try again when connected." }; }
      if(a.fn === "addDay") return { text: "To remove a day, open it on the Calendar tab and tap Remove." };
    }
    scheduleSync(800);
    return { text: "Undone." };
  }

  if(r.logs){
    const acts = [];
    r.logs.forEach(l => { const args = [l.c, l.item, l.n, "", r.date]; enqueue("addLog", args); acts.push({ fn: "addLog", args }); });
    lastActs = acts;
    D = derive(S);
    scheduleSync(800);
    const lines = r.logs.map(l => {
      const w = D.week.find(x => x.client === l.c && x.item === l.item);
      const what = `${Math.abs(l.n)} ${l.c} ${unit(l.item, l.n)}`;
      return `${l.n < 0 ? "Removed" : "Logged"} **${what}**${w ? ` (${w.done}/${w.target} this ${perWord(w)})` : ""}`;
    });
    let text = lines.join("\n") + (r.date !== D.today ? `\nDated ${nice(r.date)}.` : "");
    if(r.unclear.length) text += `\n\nI wasn't sure about "${r.unclear.map(u => u.p).join('", "')}", so I left it out.`;
    return { text, chips: ["Undo", "What's left today?"] };
  }

  if(r.pay){
    const done = [], acts = [];
    for(const x of r.pay){
      const p = D.payments.filter(p => p.client === x.c && p.status !== "Paid").sort((a, b) => a.dueFrom.localeCompare(b.dueFrom))[0];
      if(!p){ done.push(`${x.c} has no unpaid payment in your sheet.`); continue; }
      const args = [p.row, x.amount, x.date];
      enqueue("markPaid", args); acts.push({ fn: "markPaid", args });
      done.push(`Marked **${x.c}** ${p.month} as paid${x.amount !== "" ? ` (${money(x.amount)})` : ` (${money(p.expected - p.received)})`}.`);
    }
    lastActs = acts; D = derive(S); scheduleSync(500);
    return { text: done.join("\n"), chips: acts.length ? ["Undo"] : null };
  }

  if(r.day){
    const { date, c, type, remove } = r.day;
    if(remove){
      const ex = D.days.find(d => d.date === date && d.client === c && d.type === type);
      if(!ex) return { text: `There's no ${c} ${type.toLowerCase()} on ${nice(date)}.` };
      if(!(await direct("deleteDay", ex.row))) return { text: "You're offline. Try again when you're connected." };
      return { text: `Removed the **${c}** ${type.toLowerCase()} on ${nice(date)}.` };
    }
    if(!(await direct("addDay", date, c, type, ""))) return { text: "You're offline, so I couldn't add the day. Try again when you're connected." };
    lastActs = [{ fn: "addDay" }];
    return { text: `Added a **${c}** ${type.toLowerCase()} on ${nice(date)}.${type === "Shoot day" ? " If it's a paid shoot, its fee is added to that month's payment." : ""}` };
  }
  return { text: "I didn't catch that." };
}

/* ---------- the AI path ---------- */
let aiReady = true;
async function applyAI(r){
  const acts = [];
  for(const a of (r.actions || [])){
    if(a.type === "log"){ const args = [a.client, a.item, a.count, "", a.date || D.today]; enqueue("addLog", args); acts.push({ fn: "addLog", args }); }
    else if(a.type === "paid"){ const args = [a.row, a.amount ?? "", D.today]; enqueue("markPaid", args); acts.push({ fn: "markPaid", args }); }
    else if(a.type === "day"){ if(await direct("addDay", a.date, a.client, a.dayType || "Other", a.note || "")) acts.push({ fn: "addDay" }); }
  }
  if(acts.length){ lastActs = acts; D = derive(S); scheduleSync(600); }
  return { text: r.reply || "Done.", chips: acts.some(a => a.fn !== "addDay") ? ["Undo"] : null };
}

/* ---------- view ---------- */
function bubble(m){
  return `<div class="msg ${m.who}">${md(m.text)}</div>${m.chips && m.chips.length ? `<div class="chips">${m.chips.map(c => `<button class="chip" data-say="${esc(c)}">${esc(c)}</button>`).join("")}</div>` : ""}`;
}
function vChat(){
  const l = chatLog.get();
  const intro = { who: "bot", text: "Tell me what you posted, who paid, or ask what's left. I'll update your sheet.", chips: ["What should I focus on?", "What's left today?", "Help"] };
  return `<h1 class="page-t">Chat</h1>
  <div class="chat" id="chat">${[intro, ...l].map((m, i, a) => bubble(i === a.length - 1 ? m : { ...m, chips: null })).join("")}</div>
  <form class="composer" id="composer" autocomplete="off">
    <input id="msg" placeholder="e.g. ${esc(ex().log)}" enterkeyhint="send" aria-label="Message">
    <button class="send" aria-label="Send"><svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6"/></svg></button>
  </form>`;
}
VIEWS.chat = vChat;
afterRender.push(() => { if(tab === "chat") scrollChat(); });
function scrollChat(){ requestAnimationFrame(() => window.scrollTo({ top: document.body.scrollHeight })); }

async function send(text){
  text = text.trim(); if(!text || !D) return;
  buzz();
  chatLog.push({ who: "me", text });
  const box = $("#chat");
  if(box){ box.querySelectorAll(".chips").forEach(c => c.remove()); box.insertAdjacentHTML("beforeend", bubble({ who: "me", text }) + '<div class="msg bot typing"><i></i><i></i><i></i></div>'); scrollChat(); }
  // Answer from the sheet as it is now, not from what was loaded earlier.
  const synced = Number(store.get("synced")) || 0;
  if(paired() && navigator.onLine && Date.now() - synced > 15000){
    await Promise.race([sync(), new Promise(r => setTimeout(r, 8000))]);
  }
  D = derive(S);
  let reply = null;
  // Real AI first (Gemini, through your own Apps Script). Plain rules when offline or not set up.
  if(!DEMO && aiReady && navigator.onLine && paired() && !/^(undo|undo that|undo last|oops)$/.test(norm(text))){
    try{
      if(OB.get().length) await sync(false);              // the AI reads the sheet, so send pending changes first
      const r = await api("ask", text, chatLog.get().slice(-9, -1), new Date().toISOString());
      reply = await applyAI(r);
    }catch(e){
      if(/AI not set up|Unknown action/i.test(e.message)) aiReady = false;
      else if(!e.net) reply = { text: "The AI had a problem (" + e.message.slice(0, 80) + "). I'll use the simple helper for now." };
    }
  }
  if(!reply || /simple helper/.test(reply.text)){
    const note = reply ? reply.text + "\n\n" : "";
    try{ reply = await handle(text); }catch(e){ reply = { text: "Something went wrong there. Try again." }; }
    reply.text = note + reply.text;
  }
  if(stale && !DEMO){ const t = Number(store.get("synced")); reply.text += `\n\nYou're offline, so this is from your sheet as of ${t ? clock(t) : "the last sync"}.`; }
  chatLog.push({ who: "bot", text: reply.text, chips: reply.chips || null });
  const live = $("#chat");      // the view may have been redrawn while waiting
  if(live){
    live.querySelectorAll(".typing").forEach(t => t.remove());
    const box = live;
    box.insertAdjacentHTML("beforeend", bubble({ who: "bot", ...reply }));
    scrollChat();
  }
  renderSync();
}

document.addEventListener("submit", e => {
  if(e.target.id !== "composer") return;
  e.preventDefault();
  const i = $("#msg"), t = i.value; i.value = "";
  send(t);
});
document.addEventListener("click", e => {
  const b = e.target.closest("[data-say]"); if(!b) return;
  send(b.dataset.say);
});
