/* Evening reminders. Posts go out between 8 and 9 PM, so at 7 PM Atlas lists what
   is still due today.
   - While Atlas is open (or minimised) it fires the reminder itself.
   - On Android, an installed Atlas also checks in the background (periodic sync)
     using the last summary it saved, so it can remind you with the app closed.
   - Your sheet's own reminder (a Google Calendar event with a 7 PM alert) covers
     the cases a browser can't. */
"use strict";
const REMIND_HOUR = 19, POST_FROM = 20;
const remindOn = () => store.get("remind") === "on" && "Notification" in window && Notification.permission === "granted";

function reminderText(){
  if(!D) return "";
  const due = plan().filter(x => x.need > x.dt).map(x => `${x.need - x.dt} ${x.client} ${unit(x.item, x.need - x.dt)}`);
  return due.length ? due.join(", ") : "";
}
async function saveSummary(){
  // the service worker can't read localStorage, so leave it a note in the cache
  if(!("caches" in window) || DEMO) return;
  try{
    const c = await caches.open("atlas-reminder");
    await c.put("./__reminder", new Response(JSON.stringify({ date: iso(new Date()), text: reminderText(), on: remindOn(), shown: store.get("reminded") })));
  }catch(e){}
}
async function notifyNow(force){
  if(!remindOn() && !force) return false;
  const today = iso(new Date()), text = reminderText();
  if(!text && !force) return false;
  try{
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(text ? "Post tonight, 8–9 PM" : "Atlas reminders are on", {
      body: text || "You'll get a list of what to post at 7 PM each day.",
      icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "atlas-evening", renotify: true, data: { url: "./" }
    });
  }catch(e){ try{ new Notification("Post tonight, 8–9 PM", { body: text }); }catch(_){ return false; } }
  if(!force){ store.set("reminded", today); saveSummary(); }
  return true;
}
let remindTimer = null;
function scheduleReminder(){
  clearTimeout(remindTimer);
  if(!remindOn()) return;
  const now = new Date(), at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), REMIND_HOUR, 0, 0);
  const today = iso(now);
  // opened between 7 and 8 PM without a reminder yet: remind straight away
  if(now >= at && now.getHours() < POST_FROM && store.get("reminded") !== today){ sync().finally(() => notifyNow()); }
  if(now >= at) at.setDate(at.getDate() + 1);
  remindTimer = setTimeout(() => { sync().finally(() => { notifyNow(); scheduleReminder(); }); }, Math.min(at - now, 2 ** 31 - 1));
}
async function enableReminders(){
  if(!("Notification" in window)){ toast("This browser can't show notifications."); return; }
  const p = await Notification.requestPermission();
  if(p !== "granted"){ toast("Notifications are blocked. Allow them in the browser's site settings."); render(false); return; }
  store.set("remind", "on");
  try{
    const reg = await navigator.serviceWorker.ready;
    if(reg.periodicSync){
      const st = await navigator.permissions.query({ name: "periodic-background-sync" }).catch(() => null);
      if(!st || st.state === "granted") await reg.periodicSync.register("atlas-reminder", { minInterval: 60 * 60 * 1000 });
    }
  }catch(e){}
  saveSummary(); scheduleReminder(); notifyNow(true);
  render(false);
}
function disableReminders(){ store.set("remind", "off"); clearTimeout(remindTimer); saveSummary(); render(false); toast("Reminders off"); }

function remindPanel(){
  const supported = "Notification" in window;
  const blocked = supported && Notification.permission === "denied";
  const on = remindOn();
  return `<div class="panel"><div class="form">
    <div class="it" style="font-weight:800">Evening reminder</div>
    <p class="muted" style="margin:6px 0 14px">${on ? `On. At 7 PM this ${matchMedia("(pointer: coarse)").matches ? "phone" : "computer"} lists what's left to post before your 8–9 PM slot.` :
      blocked ? "Notifications are blocked for Atlas. Allow them in the browser's site settings, then come back." :
      !supported ? "This browser can't show notifications. Install Atlas or use Chrome or Edge." :
      "Get a notification at 7 PM with what's left to post tonight."}</p>
    ${supported && !blocked ? (on ? '<button class="btn" data-remind="off">Turn off</button> <button class="btn ghost" data-remind="test">Send a test</button>' : '<button class="btn" data-remind="on">Turn on reminders</button>') : ""}
  </div></div>`;
}

document.addEventListener("click", e => {
  const b = e.target.closest("[data-remind]"); if(!b) return;
  const v = b.dataset.remind;
  if(v === "on") enableReminders();
  else if(v === "off") disableReminders();
  else notifyNow(true).then(ok => toast(ok ? "Test sent" : "Couldn't show a notification"));
});
afterRender.push(() => saveSummary());
addEventListener("load", scheduleReminder);
document.addEventListener("visibilitychange", () => { if(!document.hidden) scheduleReminder(); });
