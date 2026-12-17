#!/usr/bin/env node
// agent-bubbles: watch Claude Code subagents work, live, as bubbles.
// Reads the transcripts Claude Code writes to ~/.claude/projects. It never writes to them and
// only listens on this computer. No dependencies.
"use strict";
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os");

const argv = process.argv.slice(2);
const flag = (n) => argv.includes("--" + n);
const opt = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
if (flag("help")) {
  console.log(`agent-bubbles [options]
  --port 4321       port on 127.0.0.1
  --root DIR        where the transcripts live (default ~/.claude/projects)
  --session ID      only agents of this session
  --since MINUTES   only agents active in the last MINUTES (default 60)
  --private         hide file names and commands (for streaming or screenshots)
  --demo            made-up agents, no transcripts read`);
  process.exit(0);
}
const PORT = +opt("port", 4321), ROOT = opt("root", path.join(os.homedir(), ".claude", "projects"));
const SESSION = opt("session", ""), SINCE = +opt("since", 60) * 60e3, PRIVATE = flag("private"), DEMO = flag("demo");
const START = Date.now(), IDLE_MS = 10 * 60e3;

const agents = new Map();   // id -> agent
const tails = new Map();    // file -> { pos, rest }
const clients = new Set();

const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const base = (p) => String(p || "").split(/[\\/]/).pop();

// What a tool call means to someone watching
function activity(name, input) {
  input = input || {};
  if (/^(Read|NotebookRead)$/.test(name)) return { kind: "read", file: base(input.file_path), text: "reading " + base(input.file_path) };
  if (/^(Grep|Glob|ToolSearch)$/.test(name)) return { kind: "read", text: "searching for " + clip(input.pattern || input.query, 60) };
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(name)) return { kind: "edit", file: base(input.file_path || input.notebook_path), text: "editing " + base(input.file_path || input.notebook_path) };
  if (/^(Bash|PowerShell)$/.test(name)) {
    const c = String(input.command || "").replace(/^\s*cd\s+("[^"]*"|\S+)\s*(&&|;|\n)\s*/, ""), look = /^(sed -n|cat|grep|rg|head|tail|ls|wc|git (diff|log|status|show))\b/.test(c) && !/<<|>\s*\S+\.(js|html|css)\b/.test(c);
    const name = (c.match(/[\w.-]+\.(?:js|ts|tsx|jsx|py|rs|go|css|html|md|json)\b/) || [])[0];
    if (look) return { kind: "read", file: name, text: input.description ? clip(input.description, 90) : name ? "looking through " + name : "looking around" };
    // no description: say it plainly instead of showing a wall of shell
    const prog = (c.match(/\b(python|node|npm|npx|bash|cargo|go|make)\b/) || [])[0], out = (c.match(/(?:cat|tee)\s*>?\s*[^\n]*?([\w.-]+\.\w{1,5})["']?\s*<</) || [])[1];
    const what = clip(input.description || (c.length < 50 ? c : out ? "writing " + out : prog ? "running a " + prog + " script" : "running a command"), 90);
    if (/\bgit\s+(commit|merge|rebase|cherry-pick|push)\b/.test(c)) return { kind: "git", text: what };
    if (/\b(test|jest|vitest|pytest|playwright|electron|node --check|lint|tsc|sim\.js)\b/.test(c)) return { kind: "test", text: what };
    const f = c.replace(/\w+\.\w+\(/g, "").match(/[\w.-]+\.(?:js|ts|tsx|jsx|py|rs|go|css|html|md|json)\b/);
    return { kind: "run", file: f ? f[0] : undefined, text: what };
  }
  if (/^(WebSearch|WebFetch)$/.test(name)) return { kind: "web", text: "looking up " + clip(input.query || input.url, 60) };
  if (/^(StructuredOutput|SubagentHandback)$/.test(name)) return { kind: "report", text: "handing in its report" };
  return { kind: "run", text: "using " + name };
}

function titleOf(text, meta) {
  // "Agent: Name | what it does" as the prompt's first line names the bubble
  // (a workflow's agent label reads "Name: what it does", which works too)
  const m = String(text || "").match(/^\s*Agent:\s*([^|\n]{1,40})\|\s*([^\n]{1,160})/m) || String(meta.label || meta.description || "").match(/^([^:\n]{1,20}):\s*(.{1,160})/);
  if (m) return { name: m[1].trim(), task: m[2].trim() };
  const d = meta.label || meta.description || clip(text, 60) || meta.agentType || "agent";
  return { name: clip(d, 28), task: clip(d, 120) };
}

function feed(a, o) {
  const t = Date.parse(o.timestamp || "") || 0; if (t) { a.last = Math.max(a.last, t); a.born = a.born ? Math.min(a.born, t) : t; }
  const m = o.message; if (!m) return;
  const c = m.content;
  if (o.type === "user" && !a.named) {
    const txt = typeof c === "string" ? c : Array.isArray(c) ? c.filter((b) => b.type === "text").map((b) => b.text).join("\n") : "";
    if (txt) { Object.assign(a, titleOf(txt, a.meta)); a.named = true; }
  }
  if (o.type === "user" && Array.isArray(c)) for (const b of c) if (b.type === "tool_result") { if (b.is_error) a.errors++; if (a.kind !== "report") { a.kind = "think"; a.text = "thinking"; } }
  if (o.type !== "assistant") return;
  if (m.usage && m.id !== a.msg) { a.tokens += m.usage.output_tokens || 0; a.msg = m.id; }
  let used = false;
  if (Array.isArray(c)) for (const b of c) {
    if (b.type === "tool_use") {
      used = true; const act = activity(b.name, b.input); a.kind = act.kind; a.text = act.text; a.tools++;
      if (act.file) { a.file = act.file; a.files[act.file] = (a.files[act.file] || 0) + 1; if (act.kind === "edit") a.edits++; }
      a.log.push({ t, kind: act.kind, text: act.text, file: act.file }); if (a.log.length > 40) a.log.shift();
    } else if (b.type === "text" && b.text.trim()) { a.said = clip(b.text, 220); }
  }
  a.done = !used && m.stop_reason === "end_turn" || a.kind === "report";
}

function readTail(file, a) {
  let st; try { st = fs.statSync(file); } catch { return false; }
  const T = tails.get(file) || { pos: 0, rest: Buffer.alloc(0) }; tails.set(file, T);
  if (st.size <= T.pos) return false;
  const fd = fs.openSync(file, "r"), buf = Buffer.alloc(st.size - T.pos);
  let n = 0; try { n = fs.readSync(fd, buf, 0, buf.length, T.pos); } finally { fs.closeSync(fd); }
  T.pos += n;
  const all = Buffer.concat([T.rest, buf.subarray(0, n)]), cut = all.lastIndexOf(10);   // whole lines only
  if (cut < 0) { T.rest = all; return false; }
  T.rest = Buffer.from(all.subarray(cut + 1));
  for (const line of all.subarray(0, cut).toString("utf8").split("\n")) { if (!line) continue; try { feed(a, JSON.parse(line)); } catch { /* a line we do not know */ } }
  return true;
}

function walk(dir, out, depth) {
  let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of list) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth > 0) walk(p, out, depth - 1); }
    else if (/^agent-.*\.jsonl$/.test(e.name)) out.push(p);
  }
  return out;
}
function transcripts() {
  const out = []; let projects; try { projects = fs.readdirSync(ROOT, { withFileTypes: true }); } catch { return out; }
  for (const p of projects) {
    if (!p.isDirectory()) continue;
    let sessions; try { sessions = fs.readdirSync(path.join(ROOT, p.name), { withFileTypes: true }); } catch { continue; }
    for (const s of sessions) if (s.isDirectory() && (!SESSION || s.name === SESSION)) walk(path.join(ROOT, p.name, s.name, "subagents"), out, 4);
  }
  return out;
}
const blank = (id, meta) => ({ id, meta, name: "agent", task: "", kind: "think", text: "starting up", file: "", files: {}, log: [], said: "", tokens: 0, tools: 0, edits: 0, errors: 0, born: 0, last: 0, done: false });
let files = [], scanAt = 0;
function poll() {
  const now = Date.now(); let changed = false;
  if (now - scanAt > 3000) { scanAt = now; files = transcripts().filter((f) => { if (tails.has(f)) return true; try { return fs.statSync(f).mtimeMs > START - SINCE; } catch { return false; } }); }
  for (const f of files) {
    const id = path.basename(f, ".jsonl"); let a = agents.get(id);
    if (!a) { let meta = {}; try { meta = JSON.parse(fs.readFileSync(f.replace(/\.jsonl$/, ".meta.json"), "utf8")); } catch { /* none yet */ } a = blank(id, meta); agents.set(id, a); changed = true; }
    if (readTail(f, a)) changed = true;
  }
  return changed;
}
function view() {
  const now = Date.now();
  return { now, private: PRIVATE, demo: DEMO, agents: [...agents.values()].sort((a, b) => a.born - b.born).map((a, i) => {
    const state = a.done ? "done" : now - a.last > IDLE_MS ? "quiet" : "working", o = { id: a.id, name: a.name, task: a.task, kind: a.kind, text: a.text, file: a.file, files: a.files, log: a.log, said: a.said, tokens: a.tokens, tools: a.tools, edits: a.edits, errors: a.errors, born: a.born, last: a.last, state };
    if (PRIVATE) { const hide = { read: "reading", edit: "editing", run: "running a command", test: "testing", git: "saving work", web: "looking something up", think: "thinking", report: "handing in its report" }; if (/\s/.test(o.name)) o.name = "Agent " + (i + 1); o.text = hide[a.kind]; o.task = ""; o.said = ""; o.file = ""; o.files = {}; o.log = a.log.map((l) => ({ t: l.t, kind: l.kind, text: hide[l.kind] })); }
    return o;
  }) };
}

// --demo: a made-up crew on a made-up to-do app
function demo() {
  const crew = [["Pixel", "Draws the empty states"], ["Ledger", "Checks the totals"], ["Scout", "Looks for slow screens"], ["Patch", "Fixes the date picker"], ["Echo", "Writes the missing tests"], ["Harbor", "Reviews sign-in"], ["Quill", "Tidies the wording"], ["Rivet", "Splits the big component"], ["Moss", "Cleans up old styles"], ["Comet", "Speeds up search"], ["Sable", "Checks keyboard use"], ["Juno", "Reviews everyone's changes"]];
  const F = ["app.js", "store.js", "search.js", "dates.js", "list.css", "auth.js", "app.test.js"], K = ["read", "read", "think", "edit", "edit", "test", "run", "git"];
  const V = { read: "reading ", edit: "editing ", test: "testing ", run: "checking ", git: "saving work on ", think: "thinking about " };
  crew.forEach(([name, task], i) => { const a = blank("demo-" + i, {}); Object.assign(a, { name, task, born: Date.now() - i * 4000, last: Date.now(), tokens: 400 + i * 650 }); agents.set(a.id, a); });
  setInterval(() => { for (const a of agents.values()) { if (Math.random() > 0.35) continue; const k = K[Math.floor(Math.random() * K.length)], f = F[Math.floor(Math.random() * F.length)]; Object.assign(a, { kind: k, file: f, text: V[k] + f, last: Date.now(), tokens: a.tokens + Math.floor(Math.random() * 500), tools: a.tools + 1, edits: a.edits + (k === "edit") }); a.files[f] = (a.files[f] || 0) + 1; a.log.push({ t: Date.now(), kind: k, text: a.text, file: f }); if (a.log.length > 40) a.log.shift(); } push(); }, 900);
}
function push() { const s = `data: ${JSON.stringify(view())}\n\n`; for (const c of clients) c.write(s); }

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
const PUB = path.join(__dirname, "public");
const server = http.createServer((req, res) => {
  // only answer pages opened on this computer: transcripts are private
  const host = String(req.headers.host || "").replace(/:\d+$/, "");
  if (!["127.0.0.1", "localhost"].includes(host)) { res.writeHead(403); return res.end("local only"); }
  const url = new URL(req.url, "http://localhost").pathname;
  if (url === "/events") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    clients.add(res); res.write(`data: ${JSON.stringify(view())}\n\n`); req.on("close", () => clients.delete(res)); return;
  }
  const f = path.join(PUB, url === "/" ? "index.html" : path.normalize(url));
  if (!f.startsWith(PUB + path.sep) || !TYPES[path.extname(f)]) { res.writeHead(404); return res.end(); }
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { "Content-Type": TYPES[path.extname(f)], "Cache-Control": "no-store" }); res.end(d); });
});
if (require.main === module) server.listen(PORT, "127.0.0.1", () => console.log(`agent-bubbles on http://localhost:${PORT}${DEMO ? " (demo)" : ""}`));
if (require.main !== module) { /* loaded by the test */ } else if (DEMO) demo(); else { poll(); setInterval(() => { if (poll()) push(); }, 500); setInterval(push, 15000); }
module.exports = { activity, titleOf, feed, blank, readTail };
