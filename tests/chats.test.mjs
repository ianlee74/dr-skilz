import { test } from "node:test";
import assert from "node:assert/strict";
import { UNTITLED, titleOf, openChat, addEntry, listChats, setArchived, reopen, removeChat, toStored, parseStore, whenText, countText } from "../src/chats.ts";

const chat = (id, o = {}) => ({ id, title: "T " + id, created: 1, updated: 1, entries: [{ role: "user", content: "hi" }], ...o });
const store = (chats, open = null) => ({ open, chats });

test("UNTITLED is New chat", () => {
  assert.equal(UNTITLED, "New chat");
});

test("titleOf: short line, collapsed whitespace, first non-empty line", () => {
  assert.equal(titleOf("Explain this file"), "Explain this file");
  assert.equal(titleOf("  How   do\tI  write a rubric?  "), "How do I write a rubric?");
  assert.equal(titleOf("\n  \nSecond line wins\nThird"), "Second line wins");
});

test("titleOf: cuts at a word boundary at or before 60 characters", () => {
  const text = "This is a rather long question about the skill that goes on and on past the limit";
  const t = titleOf(text);
  assert.equal(t, "This is a rather long question about the skill that goes on…");
  assert.ok(t.length <= 61);
  assert.ok(text.startsWith(t.slice(0, -1)));
});

test("titleOf: a single 70-character word is cut at 60", () => {
  assert.equal(titleOf("x".repeat(70)), "x".repeat(60) + "…");
});

test("titleOf: exactly 60 characters is kept whole", () => {
  assert.equal(titleOf("y".repeat(60)), "y".repeat(60));
});

test("titleOf: empty gives New chat", () => {
  assert.equal(titleOf(""), "New chat");
  assert.equal(titleOf("  \n\t\n"), "New chat");
});

test("openChat creates once, then returns the same chat", () => {
  const s = store([]);
  const a = openChat(s, 100, "a");
  assert.deepEqual(a, { id: "a", title: "New chat", created: 100, updated: 100, entries: [] });
  assert.equal(s.open, "a");
  assert.equal(openChat(s, 200, "b"), a);
  assert.equal(s.chats.length, 1);
});

test("openChat creates a new chat first in the list when open names a missing chat", () => {
  const s = store([chat("x")], "gone");
  const c = openChat(s, 5, "n");
  assert.equal(c.id, "n");
  assert.equal(s.open, "n");
  assert.deepEqual(s.chats.map((c) => c.id), ["n", "x"]);
});

test("addEntry titles from the first user entry only and updates updated", () => {
  const s = store([]);
  const c = openChat(s, 1, "a");
  addEntry(c, { role: "assistant", content: "Hello there" }, 2);
  assert.equal(c.title, "New chat");
  assert.equal(c.updated, 2);
  addEntry(c, { role: "user", content: "Explain this file" }, 3);
  assert.equal(c.title, "Explain this file");
  addEntry(c, { role: "user", content: "Something else" }, 4);
  assert.equal(c.title, "Explain this file");
  assert.equal(c.updated, 4);
  assert.equal(c.entries.length, 3);
});

test("listChats hides empty chats, splits archived, sorts by updated then created", () => {
  const s = store([
    chat("empty", { entries: [], updated: 99 }),
    chat("old", { updated: 10, created: 1 }),
    chat("tieOld", { updated: 20, created: 2 }),
    chat("tieNew", { updated: 20, created: 3 }),
    chat("arch", { updated: 50, archived: true }),
  ]);
  assert.deepEqual(listChats(s, false).map((c) => c.id), ["tieNew", "tieOld", "old"]);
  assert.deepEqual(listChats(s, true).map((c) => c.id), ["arch"]);
  assert.deepEqual(s.chats.map((c) => c.id), ["empty", "old", "tieOld", "tieNew", "arch"], "the store keeps its order");
});

test("setArchived sets and clears archived; archiving the open chat closes it", () => {
  const s = store([chat("a"), chat("b")], "a");
  setArchived(s, "b", true);
  assert.equal(s.chats[1].archived, true);
  assert.equal(s.open, "a");
  setArchived(s, "a", true);
  assert.equal(s.open, null);
  setArchived(s, "b", false);
  assert.equal(s.chats[1].archived, undefined);
});

test("reopen opens a chat and unarchives it", () => {
  const s = store([chat("a"), chat("b", { archived: true })], "a");
  reopen(s, "b");
  assert.equal(s.open, "b");
  assert.equal(s.chats[1].archived, undefined);
  reopen(s, "missing");
  assert.equal(s.open, "b");
});

test("removeChat removes it; removing the open chat closes it", () => {
  const s = store([chat("a"), chat("b")], "a");
  removeChat(s, "b");
  assert.deepEqual(s.chats.map((c) => c.id), ["a"]);
  assert.equal(s.open, "a");
  removeChat(s, "a");
  assert.deepEqual(s.chats, []);
  assert.equal(s.open, null);
});

test("toStored drops empty chats, clears an open empty chat, and gives null when none remain", () => {
  const s = store([chat("e", { entries: [] }), chat("a")], "e");
  assert.deepEqual(toStored(s), { open: null, chats: [chat("a")] });
  assert.deepEqual(toStored(store([chat("a")], "a")), { open: "a", chats: [chat("a")] });
  assert.equal(toStored(store([chat("e", { entries: [] })], "e")), null);
  assert.equal(toStored(store([])), null);
});

test("parseStore never throws and gives an empty store for anything malformed", () => {
  for (const raw of [null, undefined, "text", 3, [], {}, { open: "a" }, { chats: "no" }]) assert.deepEqual(parseStore(raw), { open: null, chats: [] });
});

test("parseStore drops bad chats, bad entries, bad roles and duplicate ids", () => {
  const raw = {
    open: "a",
    chats: [
      { id: "a", title: "First", created: 1, updated: 2, entries: [{ role: "user", content: "q" }, { role: "system", content: "x" }, { role: "assistant", content: 5 }, { role: "assistant", content: "r", meta: "m", error: true }, null] },
      { id: "a", title: "Duplicate", created: 1, updated: 2, entries: [] },
      { id: 4, created: 1, updated: 2, entries: [] },
      { id: "nan", created: NaN, updated: 2, entries: [] },
      { id: "noentries", created: 1, updated: 2 },
      { id: "untitled", created: 1, updated: 2, entries: [], archived: true },
      "junk",
    ],
  };
  const s = parseStore(raw);
  assert.equal(s.open, "a");
  assert.deepEqual(s.chats, [
    { id: "a", title: "First", created: 1, updated: 2, entries: [{ role: "user", content: "q" }, { role: "assistant", content: "r", meta: "m", error: true }] },
    { id: "untitled", title: "New chat", created: 1, updated: 2, entries: [], archived: true },
  ]);
});

test("parseStore clears an open that names no chat", () => {
  assert.equal(parseStore({ open: "zzz", chats: [{ id: "a", title: "A", created: 1, updated: 1, entries: [] }] }).open, null);
  assert.equal(parseStore({ open: 7, chats: [] }).open, null);
});

test("whenText at each boundary", () => {
  const now = new Date(2026, 11, 18, 15, 30).getTime();
  const at = (y, m, d, h, min) => new Date(y, m, d, h, min).getTime();
  assert.equal(whenText(now, now), "Just now");
  assert.equal(whenText(now - 59_000, now), "Just now");
  assert.equal(whenText(now - 60_000, now), "1 min ago");
  assert.equal(whenText(now - 5 * 60_000, now), "5 min ago");
  assert.equal(whenText(now - 59 * 60_000 - 59_000, now), "59 min ago");
  assert.equal(whenText(now - 60 * 60_000, now), "1 h ago");
  assert.equal(whenText(at(2026, 11, 18, 0, 0), now), "15 h ago");
  assert.equal(whenText(at(2026, 11, 17, 23, 59), now), "Yesterday");
  assert.equal(whenText(at(2026, 11, 17, 0, 0), now), "Yesterday");
  assert.equal(whenText(at(2026, 11, 16, 23, 59), now), "16 Dec");
  assert.equal(whenText(at(2026, 0, 1, 9, 0), now), "1 Jan");
  assert.equal(whenText(at(2025, 11, 14, 9, 0), now), "14 Dec 2025");
});

test("whenText: under 24 hours but on another day is Yesterday", () => {
  const now = new Date(2026, 11, 18, 1, 0).getTime();
  assert.equal(whenText(new Date(2026, 11, 17, 22, 0).getTime(), now), "Yesterday");
  assert.equal(whenText(new Date(2026, 11, 18, 0, 0).getTime(), now), "1 h ago");
});

test("whenText: Yesterday across a month and a year", () => {
  assert.equal(whenText(new Date(2026, 10, 30, 12, 0).getTime(), new Date(2026, 11, 1, 12, 0).getTime()), "Yesterday");
  assert.equal(whenText(new Date(2025, 11, 31, 12, 0).getTime(), new Date(2026, 0, 1, 12, 0).getTime()), "Yesterday");
  assert.equal(whenText(new Date(2025, 11, 30, 12, 0).getTime(), new Date(2026, 0, 1, 12, 0).getTime()), "30 Dec 2025");
});

test("countText", () => {
  assert.equal(countText(0), "0 messages");
  assert.equal(countText(1), "1 message");
  assert.equal(countText(4), "4 messages");
});
