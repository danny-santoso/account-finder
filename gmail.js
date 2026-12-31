// Reads Gmail through Google's official API. Read-only: this file only ever sends GET requests,
// only to gmail.googleapis.com, and asks for headers ("metadata"), never the message text.
import {applyRules, isAutomated, parseFrom, serviceOf, tidy, unhide} from "./detector.js";

const API = "https://gmail.googleapis.com/gmail/v1/users/me/";
const UNITS_PER_MINUTE = 5400; // Google allows 6,000 per user
const COST = {list: 5, get: 20, profile: 1};
const words = list => "subject:(" + list.map(w => (/\W/.test(w) ? `"${w}"` : w)).join(" OR ") + ")";

// Gmail does the searching. Deletions come first so a deleted account is never shown as open mid-scan.
export const SEARCHES = [
  {name: "deleted accounts", q: words(["deleted", "deletion", "closure", "closed", "deactivated", "erased", "goodbye", "farewell", "leave", "dihapus", "penghapusan", "ditutup", "penutupan", "dinonaktifkan"])},
  {name: "deletion notices inside messages", body: true, q: '("account has been deleted" OR "account has been closed" OR "account was deleted" OR "account is now closed" OR "account has been permanently deleted" OR "akun anda telah dihapus" OR "akun kamu telah dihapus")'},
  {name: "Sign in with Google notices", q: 'from:google.com subject:"shared some Google Account data"'},
  {name: "sign-ups", q: words(["welcome", "signing up", "sign up", "registered", "registration", "registering", "joining", "activate", "activated", "get started", "getting started", "all set", "selamat datang", "selamat bergabung", "pendaftaran", "registrasi", "mendaftar", "bergabung", "aktifkan", "aktivasi"])},
  {name: "accounts", q: words(["account", "akun", "membership"])},
  {name: "passwords", q: words(["password", "kata sandi", "sandi", "trouble signing in", "trouble logging in"])},
  {name: "verifications", q: words(["verify", "verification", "confirm your email", "email confirmation", "verifikasi", "konfirmasi email"])},
  // Codes can number in the thousands and all say the same thing, so the newest are enough.
  {name: "sign-ins", limit: 500, q: words(["sign-in", "sign in", "login", "log in", "code", "passcode", "otp", "kode", "security alert", "new device", "magic link"])},
];

export class GmailError extends Error {}
const wait = ms => new Promise(r => setTimeout(r, ms));

export class Gmail {
  /** auth: {token(): Promise<string>, drop(token): Promise} */
  constructor(auth, {unitsPerMinute = UNITS_PER_MINUTE, retryMs = 2000} = {}) {
    Object.assign(this, {auth, rate: unitsPerMinute / 60000, retryMs, free: 0, stopped: false});
  }

  async pace(units) { // spread requests so Google's per-minute limit is never reached
    const now = Date.now(), at = Math.max(now, this.free);
    this.free = at + units / this.rate;
    if (at > now) await wait(at - now);
  }

  async get(path, params, units) {
    const url = new URL(API + path);
    for (const [k, v] of Object.entries(params)) for (const x of [v].flat()) url.searchParams.append(k, x);
    for (let attempt = 0; ; attempt++) {
      if (this.stopped) throw new GmailError("Scan paused. What was found is saved, so scan again to continue.");
      await this.pace(units);
      const token = await this.auth.token();
      let res;
      try { res = await fetch(url, {headers: {Authorization: "Bearer " + token}}); }
      catch { if (attempt >= 5) throw new GmailError("Lost the connection to Gmail. What was found is saved, so scan again to continue."); await wait(this.retryMs * 2 ** attempt); continue; }
      if (res.ok) return res.json();
      if (res.status === 404) return null; // deleted since it was listed
      const error = (await res.json().catch(() => ({}))).error ?? {}, reason = error.errors?.[0]?.reason ?? "";
      if (res.status === 401 && attempt < 2) { await this.auth.drop(token); continue; }
      const busy = res.status === 429 || res.status >= 500 || (res.status === 403 && /rateLimit/i.test(reason));
      if (busy && attempt < 6) { await wait(this.retryMs * 2 ** attempt); continue; }
      throw new GmailError(`Gmail refused the request (${res.status}). ${error.message ?? ""}`.trim());
    }
  }

  profile() { return this.get("profile", {}, COST.profile); }

  /** Follow nextPageToken until Gmail has no more pages. */
  async *pages(q, limit = Infinity) {
    let pageToken, seen = 0;
    do {
      const r = await this.get("messages", {q: q + " -in:sent -in:drafts -in:chats", includeSpamTrash: true,
        maxResults: Math.min(500, limit - seen), ...(pageToken && {pageToken})}, COST.list) ?? {};
      const ids = (r.messages ?? []).map(m => m.id);
      seen += ids.length;
      yield ids;
      pageToken = r.nextPageToken;
    } while (pageToken && seen < limit);
  }

  async message(id, me, convert = toRecord) {
    const m = await this.get("messages/" + id, {format: "metadata", metadataHeaders: ["From", "Subject", "List-Unsubscribe"]}, COST.get);
    return m ? convert(m, me) : {id, skip: 1};
  }
}

/** Keep only what is needed. Mail that looks personal is remembered by id alone, so it is not fetched again. */
export function toRecord(m, me) {
  const head = {}, labels = m.labelIds ?? [];
  for (const h of m.payload?.headers ?? []) head[h.name.toLowerCase()] = h.value;
  const {display, address} = parseFrom(head.from), s = serviceOf(address, display);
  const automated = isAutomated(unhide(address), "list-unsubscribe" in head);
  // Small companies write from hi@ or a first name, so a clear account subject counts too.
  const relevant = automated || applyRules(head.subject) !== "other";
  if (!s || !relevant || address === me || labels.includes("SENT") || labels.includes("DRAFT")) return {id: m.id, skip: 1};
  return {id: m.id, service: s.service, name: s.name, date: Math.floor(m.internalDate / 1000), subject: tidy(head.subject).slice(0, 300),
    ...(/@(?:privaterelay\.appleid|private\.icloud)\.com$/.test(address) && {via: "Apple"}),
    role: labels.includes("SPAM") ? "junk" : labels.includes("TRASH") ? "trash" : "mail"};
}

/** For categories the user asked for: any sender counts, including people who forward a ticket. */
function toCategoryRecord(m, me) {
  const head = {}, labels = m.labelIds ?? [];
  for (const h of m.payload?.headers ?? []) head[h.name.toLowerCase()] = h.value;
  const {display, address} = parseFrom(head.from), s = serviceOf(address, display);
  return {id: m.id, service: s?.service ?? unhide(address), name: s?.name ?? (display || address), date: Math.floor(m.internalDate / 1000), subject: tidy(head.subject).slice(0, 300),
    role: labels.includes("SPAM") ? "junk" : labels.includes("TRASH") ? "trash" : "mail"};
}

export const CATEGORY_LIMIT = 1000;
/** Find a category's emails, newest first. known(id) returns a stored email, so nothing is read twice. */
export async function findCategory(gmail, q, known, save, progress) {
  const ids = [];
  for await (const page of gmail.pages(q, CATEGORY_LIMIT)) { ids.push(...page); progress({step: "search", found: ids.length}); }
  const queue = ids.filter(id => !known(id)), total = queue.length;
  let next = 0, done = 0, batch = [];
  const flush = async () => { const b = batch; batch = []; if (b.length) await save(b); };
  const worker = async () => {
    while (next < queue.length) {
      const m = await gmail.message(queue[next++], null, toCategoryRecord);
      if (!m.skip) batch.push(m);
      if (batch.length >= 40) await flush();
      progress({step: "read", done: ++done, total});
    }
  };
  const results = await Promise.allSettled(Array.from({length: 6}, worker));
  await flush();
  const failed = results.find(x => x.status === "rejected");
  return {ids, error: failed?.reason};
}

/** since (seconds): only look at mail that arrived after it, for the daily check. */
/** Scan. store: {has(id), get(id), put(records)}. Safe to stop at any time and run again. */
export async function scan(gmail, store, me, progress, since = 0) {
  const queue = [], body = new Set(), seen = new Set();
  let pages = 0;
  for (const s of SEARCHES) {
    progress({step: "search", name: s.name, pages, found: seen.size});
    for await (const ids of gmail.pages(s.q + (since ? ` after:${since}` : ""), s.limit)) {
      pages++;
      for (const id of ids) {
        if (s.body) body.add(id);
        if (!seen.has(id) && !store.has(id)) queue.push(id);
        seen.add(id);
      }
      progress({step: "search", name: s.name, pages, found: seen.size});
    }
  }
  // Mail already read can still move to Spam or Trash, but account emails keep their meaning, so it is not re-read.
  let done = 0, batch = [];
  const save = async () => { const b = batch; batch = []; if (b.length) await store.put(b); };
  progress({step: "read", done, total: queue.length});
  let next = 0;
  const worker = async () => {
    while (next < queue.length) {
      const id = queue[next++], r = await gmail.message(id, me);
      if (body.has(id) && !r.skip) r.body = 1;
      batch.push(r);
      if (batch.length >= 40) await save();
      progress({step: "read", done: ++done, total: queue.length});
    }
  };
  const results = await Promise.allSettled(Array.from({length: 6}, worker));
  await save();
  const failed = results.find(r => r.status === "rejected");
  if (failed) throw failed.reason;
  return {pages, matched: seen.size, read: queue.length};
}
