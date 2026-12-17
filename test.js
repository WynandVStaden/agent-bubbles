"use strict";
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path");
const { activity, titleOf, feed, blank, readTail } = require("./server.js");

assert.deepStrictEqual(activity("Read", { file_path: "C:\\x\\app.js" }), { kind: "read", file: "app.js", text: "reading app.js" });
assert.strictEqual(activity("Edit", { file_path: "/x/app.js" }).kind, "edit");
assert.strictEqual(activity("Bash", { command: "cd /x && git commit -m hi" }).kind, "git");
assert.strictEqual(activity("Bash", { command: "npm test" }).kind, "test");
assert.strictEqual(activity("Bash", { command: "cd /x; grep -n foo src/app.js | head" }).text, "looking through app.js");
assert.strictEqual(activity("SomethingNew", {}).text, "using SomethingNew");
assert.deepStrictEqual(titleOf("Agent: Ada | Fixes the parser\nmore", {}), { name: "Ada", task: "Fixes the parser" });
assert.strictEqual(titleOf("x", { description: "Moss: Tidies styles" }).name, "Moss");

// one message split over several lines counts its tokens once; a half-written line waits for the rest
const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-")), "agent-1.jsonl"), a = blank("1", {});
const line = (o) => JSON.stringify({ timestamp: "2026-01-01T00:00:00Z", ...o }) + "\n";
const msg = (content, stop_reason) => line({ type: "assistant", message: { id: "m1", usage: { output_tokens: 50 }, stop_reason, content } });
const second = msg([{ type: "tool_use", name: "Edit", input: { file_path: "é.js" } }]);
fs.writeFileSync(f, line({ type: "user", message: { content: "Agent: Ada | Fixes it" } }) + msg([{ type: "text", text: "Looking." }]) + second.slice(0, 40));
readTail(f, a); assert.strictEqual(a.name, "Ada"); assert.strictEqual(a.edits, 0);
fs.appendFileSync(f, second.slice(40)); readTail(f, a);
assert.strictEqual(a.tokens, 50); assert.strictEqual(a.edits, 1); assert.strictEqual(a.file, "é.js"); assert.strictEqual(a.done, false);
feed(a, JSON.parse(line({ type: "assistant", message: { id: "m2", stop_reason: "end_turn", content: [{ type: "text", text: "Done." }] } })));
assert.strictEqual(a.done, true);
console.log("ok");
