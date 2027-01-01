// Newsletters and mailing lists. Gmail has no "unsubscribe" command, but senders put an unsubscribe link in each email's
// List-Unsubscribe header. This reads that header. It never unsubscribes by itself: the user finishes on the sender's page.
import {parseFrom, tidy, unhide} from "./detector.js";

export const LETTER_LIMIT = 1000;
// Spam is left out on purpose: unsubscribing from spam tells the sender that the address is in use.
const QUERY = 'newer_than:90d -in:spam -in:trash {category:promotions "unsubscribe" "berhenti berlangganan"}';
const GRACE = 3 * 86400; // senders get a few days to stop

/** The header looks like <https://…>, <mailto:…>. Only https links and plain email addresses are accepted. */
export function unsubscribeFrom(header) {
  const out = {};
  for (const [, raw] of String(header ?? "").matchAll(/<([^<>]+)>/g)) {
    let u; try { u = new URL(raw.replace(/\s+/g, "")); } catch { continue; }
    if (u.protocol === "https:" && !u.username && !u.password) out.url ??= u.href;
    else if (u.protocol === "mailto:" && !out.to) {
      let to; try { to = decodeURIComponent(u.pathname); } catch { continue; }
      if (/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(to)) Object.assign(out, {to, subject: tidy(u.searchParams.get("subject") ?? "unsubscribe").slice(0, 300)});
    }
  }
  return out;
}

/** Where the Unsubscribe button goes: the sender's page, or a Gmail draft that the user sends. */
export const unsubscribePage = (l, me) => l.url ?? (l.to ? "https://mail.google.com/mail/?" + new URLSearchParams({authuser: me ?? "", view: "cm", fs: "1", to: l.to, su: l.subject || "unsubscribe"}) : null);

/** Read the newest matching emails. known(id): already read. Safe to stop and run again. */
export async function findLetters(gmail, known, save, progress) {
  const ids = []; let pages = 0;
  for await (const page of gmail.pages(QUERY, LETTER_LIMIT)) { ids.push(...page); progress({step: "search", name: "newsletters", pages: ++pages, found: ids.length}); }
  const queue = ids.filter(id => !known(id)), total = queue.length;
  let next = 0, done = 0;
  const worker = async () => {
    while (next < queue.length) {
      const id = queue[next++], m = await gmail.headers(id, ["From", "List-Unsubscribe"]), head = {};
      for (const h of m?.payload?.headers ?? []) head[h.name.toLowerCase()] = h.value;
      const {display, address} = parseFrom(head.from), how = unsubscribeFrom(head["list-unsubscribe"]);
      // Other emails are remembered by id alone, so they are not read again.
      await save(address && (how.url || how.to) ? {id, address: unhide(address), name: display || address, date: Math.floor(m.internalDate / 1000), ...how} : {id, skip: 1});
      progress({step: "read", done: ++done, total});
    }
  };
  const failed = (await Promise.allSettled(Array.from({length: 6}, worker))).find(r => r.status === "rejected");
  if (failed) throw failed.reason;
}

/** One entry per sender, most emails first. asked: {address: when the user opened the unsubscribe page}. */
export function senders(letters, asked = {}) {
  const by = new Map();
  for (const l of letters) {
    if (l.skip) continue;
    const s = by.get(l.address);
    if (!s) by.set(l.address, {...l, n: 1});
    else Object.assign(s, l.date > s.date ? l : {}, {n: s.n + 1}); // the newest link is the one most likely to work
  }
  return [...by.values()].map(s => { const at = asked[s.address] ?? null; return {...s, asked: at, still: !!at && s.date > at + GRACE}; })
    .sort((a, b) => b.n - a.n || b.date - a.date);
}
