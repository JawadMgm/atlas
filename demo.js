/* Demo mode: a pretend backend with sample clients, so anyone can try Atlas
   without a Google Sheet. Everything stays in this browser (localStorage). */
"use strict";
const DemoAPI = (() => {
  const KEY = "atlasdemo.server";
  const pad = n => String(n).padStart(2, "0");
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const add = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const today = () => ymd(new Date());
  const weekStart = t => { const d = parse(t); return ymd(add(d, -((d.getDay() + 1) % 7))); };   // weeks run Saturday to Friday

  const PLAN = [
    { client: "Northwind Café", item: "Reels", target: 2, per: "week" },
    { client: "Northwind Café", item: "Carousels", target: 3, per: "week" },
    { client: "Lumen Studio", item: "New stories", target: 7, per: "week" },
    { client: "Lumen Studio", item: "Story reposts", target: 5, per: "week" },
    { client: "Kite & Co", item: "Posts", target: 4, per: "week" },
    { client: "Harbor Fitness", item: "Carousels", target: 8, per: "cycle" },
    { client: "Harbor Fitness", item: "Reels", target: 6, per: "cycle" }
  ];
  const FEES = { "Northwind Café": [18000, 22], "Lumen Studio": [12000, 10], "Kite & Co": [9000, 28], "Harbor Fitness": [15000, 5] };

  function seed(){
    const t = parse(today()), ws = parse(weekStart(today())), log = [], days = [], payments = [];
    let r = 7;
    const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
    // posts already made this month, a little behind on purpose so suggestions have something to say
    for(let d = new Date(t.getFullYear(), t.getMonth() - 1, 11); d < t; d = add(d, 1)){
      PLAN.forEach(p => {
        const daily = p.per === "week" ? p.target / 7 : p.target / 30 * 0.7;
        if(rnd() < daily * (d >= ws ? 0.75 : 1)) log.push({ date: ymd(d), client: p.client, item: p.item, count: 1, note: "" });
      });
    }
    [[1, "Northwind Café", "Shoot day", "Winter menu"], [3, "Lumen Studio", "Meeting", "Monthly review"], [6, "Kite & Co", "Shoot day", ""], [-2, "Harbor Fitness", "Office day", ""]]
      .forEach(([o, c, type, note], i) => days.push({ row: i + 2, date: ymd(add(t, o)), client: c, type, note }));
    let row = 2;
    for(let m = -2; m <= 3; m++){
      const first = new Date(t.getFullYear(), t.getMonth() + m, 1);
      Object.entries(FEES).forEach(([c, [fee, day]]) => {
        const due = new Date(first.getFullYear(), first.getMonth(), day);
        const paid = m < 0 || (m === 0 && due < add(t, -4) && c !== "Kite & Co");
        payments.push({ row: row++, month: `${MON[first.getMonth()]} ${first.getFullYear()}`, client: c, dueFrom: ymd(due), dueBy: ymd(add(due, 1)),
          expected: fee, received: paid ? fee : 0, paidOn: paid ? ymd(add(due, 1)) : "", method: paid ? "bKash" : "", note: "" });
      });
    }
    return { log, days, payments, nextDay: 6 };
  }
  const load = () => { try{ const s = JSON.parse(localStorage.getItem(KEY)); if(s) return s; }catch(e){} const s = seed(); save(s); return s; };
  const save = s => { try{ localStorage.setItem(KEY, JSON.stringify(s)); }catch(e){} };

  function view(s){
    const t = today(), ws = weekStart(t), mon = t.slice(0, 7);
    const week = PLAN.map(p => {
      const pr = period(p, t, ws);   // same week / month / cycle rules as the app
      const done = Math.max(0, s.log.filter(l => l.client === p.client && l.item === p.item && l.date >= pr.start && l.date <= pr.end && l.date <= t).reduce((a, l) => a + l.count, 0));
      const left = Math.max(0, p.target - done);
      const span = Math.round((parse(pr.end) - parse(pr.start)) / 864e5) + 1;
      const frac = (span - pr.left + 1) / span;
      return { ...p, done, left, status: left === 0 ? "Done" : done < p.target * frac - 1 ? "Behind" : "" };
    });
    const soon = ymd(add(parse(t), 3));
    const payments = s.payments.map(p => ({ ...p,
      status: p.received >= p.expected && p.expected ? "Paid" : p.dueBy < t ? "OVERDUE" : p.dueFrom <= soon ? "Due soon" : "" }));
    const log = s.log.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
    return { today: t, weekStart: ws, week, payments, days: s.days.slice().sort((a, b) => a.date.localeCompare(b.date)), log,
      weekly: [{ client: "Harbor Fitness", dow: 0, type: "Office day" }] };
  }

  const fns = {
    getData(s){ return view(s); },
    addLog(s, client, item, count, note, date){ s.log.push({ date: date || today(), client, item, count: Number(count) || 1, note: note || "" }); },
    markPaid(s, row, amount, date){ const p = s.payments.find(x => x.row === row); if(!p) throw new Error("Unknown payment row"); p.received = amount === "" || amount == null ? p.expected : Number(amount); p.paidOn = date || today(); },
    clearPaid(s, row){ const p = s.payments.find(x => x.row === row); if(p){ p.received = 0; p.paidOn = ""; } },
    setExpected(s, row, amount){ const p = s.payments.find(x => x.row === row); if(p) p.expected = Number(amount) || 0; },
    addDay(s, date, client, type, note){ s.days.push({ row: s.nextDay++, date, client, type, note: note || "" }); },
    deleteDay(s, row){ s.days = s.days.filter(d => d.row !== row); }
  };
  return async function(fn, args){
    await new Promise(r => setTimeout(r, 220));               // feel like a real round trip
    const s = load();
    if(!fns[fn]) throw new Error("Unknown action");
    fns[fn](s, ...(args || []));
    save(s);
    return view(s);
  };
})();
