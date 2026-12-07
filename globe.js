/* The background globe: a dotted sphere with a tilted orbit, drawn on one small
   canvas. About 30 frames a second, paused while the app is hidden, still for
   people who ask for reduced motion. Colors come from the current theme. */
"use strict";
(function(){
  const cv = document.getElementById("globe");
  if(!cv || !cv.getContext) return;
  const ctx = cv.getContext("2d");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");

  // Points spread evenly over a sphere (Fibonacci lattice), plus two rings.
  const N = 760, pts = [];
  const ga = Math.PI * (3 - Math.sqrt(5));
  for(let i = 0; i < N; i++){
    const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = ga * i;
    pts.push([Math.cos(th) * r, y, Math.sin(th) * r, 0]);
  }
  for(let i = 0; i < 120; i++){ const a = i / 120 * Math.PI * 2; pts.push([Math.cos(a), 0, Math.sin(a), 1]); }          // equator
  const orbit = [];
  for(let i = 0; i < 160; i++){ const a = i / 160 * Math.PI * 2; orbit.push([Math.cos(a) * 1.42, 0, Math.sin(a) * 1.42]); }

  let W = 0, H = 0, dpr = 1, t0 = performance.now(), last = 0, raf = 0, ink = "241,233,214", accent = "#F1E9D6";
  function size(){
    const r = cv.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = cv.width = Math.round(r.width * dpr); H = cv.height = Math.round(r.height * dpr);
  }
  function colors(){
    const cs = getComputedStyle(document.documentElement);
    const light = document.documentElement.dataset.theme === "light";
    ink = light ? "22,24,29" : "241,233,214";
    accent = cs.getPropertyValue("--bone").trim() || accent;
  }
  // rotate around Y by a, then tilt around X by b
  const rot = (p, a, b) => {
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    const x = p[0] * ca + p[2] * sa, z = -p[0] * sa + p[2] * ca, y = p[1];
    return [x, y * cb - z * sb, y * sb + z * cb];
  };
  function draw(now){
    const t = (now - t0) / 1000;
    const R = Math.min(W, H) * 0.34, cx = W / 2, cy = H / 2;
    const spin = t * 0.16, tilt = -0.38 + Math.sin(t * 0.21) * 0.05;
    ctx.clearRect(0, 0, W, H);
    // sphere: back dots faint, front dots brighter and larger
    for(const p of pts){
      const [x, y, z] = rot(p, spin, tilt);
      const k = (z + 1) / 2;                           // 0 back .. 1 front
      const a = p[3] ? 0.1 + 0.6 * k : 0.05 + 0.6 * k * k;
      const s = (p[3] ? 1 : 0.8 + 1.0 * k) * dpr;
      ctx.fillStyle = `rgba(${ink},${a.toFixed(3)})`;
      ctx.fillRect(cx + x * R - s / 2, cy - y * R - s / 2, s, s);
    }
    // a tilted orbit with one bright satellite riding it
    const ob = 0.95, os = -t * 0.05;
    for(const p of orbit){
      const [x, y, z] = rot(rot(p, os, 0), 0.5, ob);
      const k = (z + 1.42) / 2.84;
      ctx.fillStyle = `rgba(${ink},${(0.05 + 0.25 * k).toFixed(3)})`;
      const s = (0.6 + 0.8 * k) * dpr;
      ctx.fillRect(cx + x * R - s / 2, cy - y * R - s / 2, s, s);
    }
    const sa = t * 0.45, sp = rot(rot([Math.cos(sa) * 1.42, 0, Math.sin(sa) * 1.42], os, 0), 0.5, ob);
    const sk = (sp[2] + 1.42) / 2.84, sr = (2.2 + 2.2 * sk) * dpr;
    ctx.globalAlpha = 0.35 + 0.65 * sk;
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.arc(cx + sp[0] * R, cy - sp[1] * R, sr, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }
  function loop(now){
    raf = requestAnimationFrame(loop);
    if(now - last < 33) return;                        // ~30 fps is plenty for a slow spin
    last = now; draw(now);
  }
  function start(){ cancelAnimationFrame(raf); if(reduce.matches || document.hidden){ draw(performance.now()); return; } raf = requestAnimationFrame(loop); }
  size(); colors(); start();
  addEventListener("resize", () => { size(); draw(performance.now()); });
  document.addEventListener("visibilitychange", () => document.hidden ? cancelAnimationFrame(raf) : start());
  reduce.addEventListener("change", start);
  new MutationObserver(() => { colors(); draw(performance.now()); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
})();
