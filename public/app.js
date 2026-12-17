"use strict";
const KIND = { think: ["thinking", "#9fb4c8"], read: ["reading", "#6fc3df"], edit: ["editing", "#ffc857"], run: ["running", "#b79cf0"], test: ["testing", "#7fd98b"], git: ["saving work", "#ff9770"], web: ["looking up", "#f29ac0"], report: ["reporting", "#ffffff"] };
const $ = (id) => document.getElementById(id), cv = $("c"), ctx = cv.getContext("2d");
const still = matchMedia("(prefers-reduced-motion: reduce)");
let W = 0, H = 0, data = { agents: [] }, picked = null, hover = null, offset = 0;
const bubbles = new Map(), files = new Map(), pops = [];

$("key").innerHTML = Object.entries(KIND).filter(([k]) => k !== "report").map(([, [n, c]]) => `<span><i style="background:${c}"></i>${n}</span>`).join("");
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const short = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + "k" : String(n));
const mins = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? s + "s" : s < 3600 ? Math.floor(s / 60) + "m" : Math.floor(s / 3600) + "h " + Math.floor(s % 3600 / 60) + "m"; };
const color = (a) => (a.state === "done" ? "#5d8f86" : a.state === "quiet" ? "#51686b" : (KIND[a.kind] || KIND.think)[1]);

function size() { const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1; W = r.width; H = r.height; cv.width = W * d; cv.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0); }
addEventListener("resize", size); size();

function sync() {
  const n = Math.max(1, data.agents.length), room = Math.sqrt(W * H / n) * 0.27, top = Math.max(1, ...data.agents.map((a) => a.tokens));
  const live = new Set(), hot = new Map();
  data.agents.forEach((a, i) => {
    live.add(a.id); let b = bubbles.get(a.id);
    if (!b) { const t = i * 2.4; b = { x: W / 2 + Math.cos(t) * W * 0.3, y: H + 60, vx: 0, vy: 0, r: 4, seed: i * 1.7, flash: 0 }; bubbles.set(a.id, b); }
    if (b.tools !== undefined && a.tools > b.tools) { b.flash = 1; if (a.file && a.kind === "edit") pops.push({ from: a.id, file: a.file, t: 0, c: color(a) }); }
    b.tools = a.tools; b.a = a; b.want = Math.max(15, Math.min(78, room * (0.62 + 0.5 * Math.sqrt(a.tokens / top)))) * (a.state === "done" ? 0.8 : 1);
    if (a.state === "working") for (const f in a.files) hot.set(f, (hot.get(f) || 0) + a.files[f]);
  });
  for (const id of bubbles.keys()) if (!live.has(id)) bubbles.delete(id);
  const pic = (f) => (/\.(png|jpe?g|gif|webp)$/i.test(f) ? 1 : 0);
  const best = [...hot].sort((p, q) => pic(p[0]) - pic(q[0]) || q[1] - p[1]).slice(0, 8).map((p) => p[0]);   // the busiest files sit in the middle
  for (const f of files.keys()) if (!best.includes(f)) files.delete(f);
  best.forEach((f, i) => { const t = i / best.length * Math.PI * 2 - Math.PI / 2, F = files.get(f) || { x: W / 2, y: H / 2 }; F.tx = W / 2 + Math.cos(t) * W * (best.length > 1 ? 0.15 : 0); F.ty = H / 2 + Math.sin(t) * H * (best.length > 1 ? 0.19 : 0); files.set(f, F); });
  side();
}

function side() {
  const A = data.agents, work = A.filter((a) => a.state === "working").length, done = A.filter((a) => a.state === "done").length;
  $("stat").textContent = `${work} working, ${done} finished, ${short(A.reduce((s, a) => s + a.edits, 0))} edits, ${short(A.reduce((s, a) => s + a.tokens, 0))} tokens written`;
  $("empty").hidden = A.length > 0;
  const who = $("who"), a = A.find((x) => x.id === picked); who.replaceChildren();
  if (a) {
    const back = el("button", "Show all"); back.onclick = () => { picked = null; side(); };
    who.append(back, el("h2", a.name), el("p", a.task), el("p", a.state === "done" ? `finished after ${mins(a.last - a.born)}` : a.state === "quiet" ? "quiet for a while" : a.text), el("p", `${a.tools} steps, ${a.edits} edits, ${short(a.tokens)} tokens, ${mins((a.state === "done" ? a.last : Date.now() - offset) - a.born)}`));
    if (a.said) who.append(el("p", "“" + a.said + "”"));
  } else who.append(el("h2", "What they're doing"), el("p", "Click a bubble to follow one agent."));
  const rows = (a ? [a] : A).flatMap((x) => x.log.map((l) => ({ ...l, x }))).sort((p, q) => q.t - p.t).slice(0, 60), feed = $("feed");
  const at = feed.scrollTop;
  feed.replaceChildren(...rows.map((r) => {
    const li = el("li"), b = el("button"), dot = el("span", null, "dot"), mid = el("span"); dot.style.background = (KIND[r.kind] || KIND.think)[1];
    if (!a) mid.append(el("b", r.x.name + " ")); mid.append(el("em", r.text)); b.append(dot, mid, el("time", mins(Date.now() - offset - r.t))); b.onclick = () => { picked = r.x.id; side(); }; li.append(b); return li;
  }));
  feed.scrollTop = at;
}

function step(dt, t) {
  const B = [...bubbles.values()], sp = still.matches ? 0 : 1;
  for (const F of files.values()) { F.x += (F.tx - F.x) * Math.min(1, dt * 3); F.y += (F.ty - F.y) * Math.min(1, dt * 3); }
  B.forEach((b, i) => {
    b.r += (b.want - b.r) * Math.min(1, dt * 3); b.flash = Math.max(0, b.flash - dt * 1.6);
    // a ring around the files; agents drift toward the file they touch, finished ones sink
    const ang = i / B.length * Math.PI * 2, done = b.a.state !== "working", F = files.get(b.a.file);
    let hx = W / 2 + Math.cos(ang) * W * 0.36, hy = H / 2 + Math.sin(ang) * H * 0.32;
    if (F && !done) { hx += (F.x - hx) * 0.2; hy += (F.y - hy) * 0.2; }
    if (done) hy = H - b.r - 46;
    b.vx += (hx - b.x) * dt * 1.1 + Math.sin(t * 0.7 + b.seed) * 5 * dt * sp; b.vy += (hy - b.y) * dt * 1.1 + Math.cos(t * 0.9 + b.seed * 2) * 8 * dt * sp;
  });
  for (let pass = 0; pass < 4; pass++) for (let i = 0; i < B.length; i++) {
    for (let j = i + 1; j < B.length; j++) {
      const p = B[i], q = B[j], dx = q.x - p.x || 0.01, dy = q.y - p.y, d = Math.hypot(dx, dy), gap = p.r + q.r + 20 - d;
      if (gap > 0) { const k = gap / d * 0.5 * Math.min(1, dt * 12); p.x -= dx * k; p.y -= dy * k; q.x += dx * k; q.y += dy * k; }
    }
    for (const F of files.values()) { const b = B[i], dx = b.x - F.x || 0.01, dy = b.y - F.y, d = Math.hypot(dx, dy), gap = b.r + 34 - d; if (gap > 0) { b.x += dx / d * gap * Math.min(1, dt * 8); b.y += dy / d * gap * Math.min(1, dt * 8); } }
  }
  for (const b of B) { b.vx *= Math.exp(-dt * 2.2); b.vy *= Math.exp(-dt * 2.2); b.x += b.vx * dt; b.y += b.vy * dt; b.x = Math.max(b.r + 6, Math.min(W - b.r - 6, b.x)); b.y = Math.max(b.r + 52, Math.min(Math.max(b.r + 52, H - b.r - 46), b.y)); }
  for (const p of pops) p.t += dt * 1.3;
  for (let i = pops.length - 1; i >= 0; i--) if (pops[i].t >= 1) pops.splice(i, 1);
}

function fit(text, max) { if (ctx.measureText(text).width <= max) return text; while (text.length > 1 && ctx.measureText(text + "…").width > max) text = text.slice(0, -1); return text + "…"; }

function draw(t) {
  const g = ctx.createRadialGradient(W / 2, H * 0.45, 20, W / 2, H * 0.45, Math.max(W, H) * 0.7); g.addColorStop(0, "#1d464b"); g.addColorStop(1, "#10262b"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const B = [...bubbles.values()];
  for (const b of B) { const F = files.get(b.a.file); if (!F || b.a.state !== "working") continue; ctx.strokeStyle = color(b.a); ctx.globalAlpha = 0.22 + b.flash * 0.6; ctx.lineWidth = 1.5 + b.flash * 2; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.quadraticCurveTo((b.x + F.x) / 2 + (F.y - b.y) * 0.12, (b.y + F.y) / 2 - (F.x - b.x) * 0.12, F.x, F.y); ctx.stroke(); }
  ctx.globalAlpha = 1; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (const [name, F] of files) { ctx.font = "600 12px ui-monospace, Consolas, monospace"; const w = ctx.measureText(name).width + 20; ctx.fillStyle = "#0d2024"; ctx.strokeStyle = "#3b6a6e"; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(F.x - w / 2, F.y - 13, w, 26, 6); ctx.fill(); ctx.stroke(); ctx.fillStyle = "#dcebe4"; ctx.fillText(name, F.x, F.y + 1); }
  for (const p of pops) { const b = bubbles.get(p.from), F = files.get(p.file); if (!b || !F) continue; ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(b.x + (F.x - b.x) * p.t, b.y + (F.y - b.y) * p.t, 5 * (1 - p.t * 0.4), 0, 7); ctx.fill(); }
  for (const b of B) {
    const a = b.a, c = color(a), on = a.state === "working", wob = still.matches || !on ? 0 : Math.sin(t * 2 + b.seed) * 0.025, r = b.r;
    ctx.save(); ctx.translate(b.x, b.y); ctx.save(); ctx.scale(1 + wob, 1 - wob);
    const s = ctx.createRadialGradient(-r * 0.3, -r * 0.4, r * 0.1, 0, 0, r); s.addColorStop(0, c + "55"); s.addColorStop(0.75, c + "2e"); s.addColorStop(1, c + "90");
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fillStyle = "#17393ee0"; ctx.fill(); ctx.fillStyle = s; ctx.fill(); ctx.strokeStyle = c; ctx.lineWidth = a.id === picked ? 4 : a.id === hover ? 3 : 1.5 + b.flash * 2; ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,.55)"; ctx.beginPath(); ctx.ellipse(-r * 0.42, -r * 0.56, r * 0.2, r * 0.09, -0.6, 0, 7); ctx.fill();
    // a face: eyes look at the file in hand, and close when the work is done
    const F = files.get(a.file), an = F ? Math.atan2(F.y - b.y, F.x - b.x) : Math.PI / 2, ex = r * 0.2, ey = -r * 0.22, blink = !on || (!still.matches && (t * 0.7 + b.seed) % 4 < 0.1);
    for (const sx of [-1, 1]) { if (blink) { ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx * ex, ey, r * 0.09, 0.2, Math.PI - 0.2); ctx.stroke(); } else { ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(sx * ex, ey, r * 0.13, 0, 7); ctx.fill(); ctx.fillStyle = "#10262b"; ctx.beginPath(); ctx.arc(sx * ex + Math.cos(an) * r * 0.05, ey + Math.sin(an) * r * 0.05, r * 0.065, 0, 7); ctx.fill(); } }
    ctx.restore();
    ctx.fillStyle = "#fff"; ctx.font = `650 ${Math.max(11, Math.min(17, r * 0.27))}px ui-rounded, "Segoe UI", system-ui, sans-serif`; ctx.fillText(fit(a.name, r * 1.75), 0, r * 0.2);
    ctx.font = `${Math.max(10, Math.min(12.5, r * 0.2))}px ui-rounded, "Segoe UI", system-ui, sans-serif`; ctx.fillStyle = "#e2efea"; ctx.fillText(a.state === "done" ? "finished" : a.state === "quiet" ? "quiet" : (KIND[a.kind] || KIND.think)[0], 0, r * 0.52);
    ctx.restore();
  }
}
let last = 0;
function frame(ms) { const t = ms / 1000, dt = Math.min(0.05, t - last); last = t; step(dt, t); draw(t); requestAnimationFrame(frame); }
requestAnimationFrame(frame);

const at = (e) => { const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; for (const [id, b] of bubbles) if (Math.hypot(b.x - x, b.y - y) < b.r) return id; return null; };
cv.addEventListener("pointermove", (e) => { hover = at(e); cv.style.cursor = hover ? "pointer" : "default"; });
cv.addEventListener("click", (e) => { picked = at(e); side(); });
const es = new EventSource("/events");
es.onmessage = (e) => { data = JSON.parse(e.data); offset = Date.now() - data.now; sync(); };
es.onerror = () => { $("stat").textContent = "lost the connection, trying again"; };
