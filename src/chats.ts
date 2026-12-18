// The assistant's chats: one store per workspace (plus one app-wide), saved to disk by main.
// Pure and type-only, so `node --test` loads it directly.

export type ChatEntry = { role: "user" | "assistant"; content: string; meta?: string; error?: boolean };
export type ChatSession = { id: string; title: string; created: number; updated: number; archived?: boolean; entries: ChatEntry[] };
export type ChatStore = { open: string | null; chats: ChatSession[] };

export const UNTITLED = "New chat";
const TITLE_MAX = 60;

/** A chat's title from its first message: the first non-empty line, cut at a word near 60 characters. */
export function titleOf(text: string): string {
  const line = (text.split(/\r?\n/).find((l) => l.trim()) ?? "").replace(/\s+/g, " ").trim();
  if (!line) return UNTITLED;
  if (line.length <= TITLE_MAX) return line;
  const space = line.lastIndexOf(" ", TITLE_MAX);
  return line.slice(0, space > 0 ? space : TITLE_MAX).trimEnd() + "…";
}

/** The open chat, creating and opening an empty one first when there's none. */
export function openChat(store: ChatStore, now: number, id: string): ChatSession {
  const found = store.open === null ? undefined : store.chats.find((c) => c.id === store.open);
  if (found) return found;
  const chat: ChatSession = { id, title: UNTITLED, created: now, updated: now, entries: [] };
  store.chats.unshift(chat);
  store.open = id;
  return chat;
}

/** Adds a message; the first user message names an untitled chat. */
export function addEntry(chat: ChatSession, entry: ChatEntry, now: number) {
  chat.entries.push(entry);
  chat.updated = now;
  if (chat.title === UNTITLED && entry.role === "user") chat.title = titleOf(entry.content);
}

/** Chats with messages, archived or not, most recently used first. */
export function listChats(store: ChatStore, archived: boolean): ChatSession[] {
  return store.chats
    .filter((c) => c.entries.length > 0 && !!c.archived === archived)
    .sort((a, b) => b.updated - a.updated || b.created - a.created);
}

export function setArchived(store: ChatStore, id: string, on: boolean) {
  const chat = store.chats.find((c) => c.id === id);
  if (!chat) return;
  if (on) {
    chat.archived = true;
    if (store.open === id) store.open = null;
  } else delete chat.archived;
}

/** Opens a chat; an archived one comes back to the main list. */
export function reopen(store: ChatStore, id: string) {
  const chat = store.chats.find((c) => c.id === id);
  if (!chat) return;
  store.open = id;
  delete chat.archived;
}

export function removeChat(store: ChatStore, id: string) {
  store.chats = store.chats.filter((c) => c.id !== id);
  if (store.open === id) store.open = null;
}

/** What is written to disk: no empty chats, or null (remove the file) when none are left. */
export function toStored(store: ChatStore): ChatStore | null {
  const chats = store.chats.filter((c) => c.entries.length > 0);
  if (!chats.length) return null;
  return { open: chats.some((c) => c.id === store.open) ? store.open : null, chats };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isTime = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function parseEntry(raw: unknown): ChatEntry | null {
  if (!isObject(raw) || (raw.role !== "user" && raw.role !== "assistant") || typeof raw.content !== "string") return null;
  const e: ChatEntry = { role: raw.role, content: raw.content };
  if (typeof raw.meta === "string") e.meta = raw.meta;
  if (raw.error === true) e.error = true;
  return e;
}

/** Reads a stored store; anything malformed is dropped, and it never throws. */
export function parseStore(raw: unknown): ChatStore {
  if (!isObject(raw) || !Array.isArray(raw.chats)) return { open: null, chats: [] };
  const chats: ChatSession[] = [];
  const seen = new Set<string>();
  for (const c of raw.chats) {
    if (!isObject(c) || typeof c.id !== "string" || !isTime(c.created) || !isTime(c.updated) || !Array.isArray(c.entries)) continue;
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    const chat: ChatSession = {
      id: c.id,
      title: typeof c.title === "string" && c.title.trim() ? c.title : UNTITLED,
      created: c.created,
      updated: c.updated,
      entries: c.entries.map(parseEntry).filter((e): e is ChatEntry => e !== null),
    };
    if (c.archived === true) chat.archived = true;
    chats.push(chat);
  }
  const open = typeof raw.open === "string" && seen.has(raw.open) ? raw.open : null;
  return { open, chats };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MINUTE = 60_000,
  HOUR = 60 * MINUTE;
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** When a chat was last used, in plain English with no locale formatting. */
export function whenText(ts: number, now: number): string {
  const ago = now - ts;
  if (ago < MINUTE) return "Just now";
  if (ago < HOUR) return `${Math.floor(ago / MINUTE)} min ago`;
  const then = new Date(ts),
    today = new Date(now);
  if (ago < 24 * HOUR && sameDay(then, today)) return `${Math.floor(ago / HOUR)} h ago`;
  if (sameDay(then, new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1))) return "Yesterday";
  const day = `${then.getDate()} ${MONTHS[then.getMonth()]}`;
  return then.getFullYear() === today.getFullYear() ? day : `${day} ${then.getFullYear()}`;
}

export const countText = (n: number) => (n === 1 ? "1 message" : `${n} messages`);
