// Where encrypted logins live. A separate database, so deleting scan results never deletes passwords.
// While unlocked, the vault key is kept in chrome.storage.session: memory only, invisible to websites, gone when Chrome closes.
import {sameEmail} from "./detector.js";
import {b64, bytes, newVault, openVault, seal, unseal, wrapKey} from "./crypt.js";

export const LOCK_MINUTES = 15;
const ask = req => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
async function table(name, mode, work) {
  const req = indexedDB.open("account-finder-vault", 1);
  req.onupgradeneeded = () => { req.result.createObjectStore("head"); req.result.createObjectStore("logins", {keyPath: "id"}); };
  const db = await ask(req);
  try { return await ask(work(db.transaction(name, mode).objectStore(name))); } finally { db.close(); }
}
const head = () => table("head", "readonly", s => s.get("head"));
const saveHead = h => table("head", "readwrite", s => s.put(h, "head"));
const boxes = () => table("logins", "readonly", s => s.getAll());

export const vaultExists = async () => !!await head();
async function key() { const {vaultKey} = await chrome.storage.session.get("vaultKey"); return vaultKey ? bytes(vaultKey) : null; }
export const isUnlocked = async () => !!await key();
async function keep(raw) { await chrome.storage.session.set({vaultKey: b64(raw)}); await touch(); }
/** Start the auto-lock clock again. */
export const touch = () => chrome.alarms.create("lock", {delayInMinutes: LOCK_MINUTES});
export const lock = async () => { await chrome.storage.session.remove("vaultKey"); await chrome.alarms.clear("lock"); };

/** A reason why a master password is too weak, or "". */
export function weakness(master) {
  if (master.length < 12) return "Use at least 12 characters. A few random words work well.";
  if (new Set(master).size < 6 || /^(?:password|qwerty|123456|abcdef)/i.test(master)) return "That is easy to guess. Try a few random words.";
  return "";
}
export async function createVault(master) {
  if (await head()) throw new Error("There is already a vault.");
  const v = await newVault(master);
  await saveHead(v.head); await keep(v.raw);
}
export async function unlock(master) {
  const raw = await openVault(await head(), master);
  if (raw) await keep(raw);
  return !!raw;
}
export async function changeMaster(old, next) {
  const raw = await openVault(await head(), old);
  if (raw) { await saveHead(await wrapKey(raw, next)); await keep(raw); }
  return !!raw;
}
/** Every login, decrypted, including those for other emails. Null while locked. */
export async function everyLogin() {
  const raw = await key();
  return raw ? (await Promise.all((await boxes()).map(b => unseal(raw, b)))).sort((a, b) => a.host.localeCompare(b.host)) : null;
}
/** Is this login for the connected email? A username that is not an email can't be matched, so it counts as yes. */
export const isMine = (username, me) => !me || !sameEmail(username, username) || sameEmail(username, me);
/** The logins to list and fill. Those for another email stay in the vault, hidden. Null while locked. */
export async function logins() {
  const [all, me] = await Promise.all([everyLogin(), myEmail()]);
  return all && all.filter(l => isMine(l.username, me));
}
/** login: {id?, host, url, username, password} */
export async function saveLogin(login) {
  const raw = await key();
  if (!raw) throw new Error("The vault is locked.");
  const full = {...login, id: login.id ?? crypto.randomUUID(), updated: Date.now()}, box = await seal(raw, full);
  await table("logins", "readwrite", s => s.put(box)); await touch();
  return full;
}
export const removeLogin = id => table("logins", "readwrite", s => s.delete(id));
export async function backup() { return JSON.stringify({kind: "account-finder-vault", head: await head(), logins: await boxes()}); }
/** Only into an empty browser, so a backup can never replace newer passwords. */
export async function restore(json) {
  let b; try { b = JSON.parse(json); } catch { /* handled below */ }
  if (b?.kind !== "account-finder-vault" || !b.head?.key || !Array.isArray(b.logins)) throw new Error("That is not an Account Finder backup.");
  if (await head()) throw new Error("There is already a vault here. Delete it first to restore a backup.");
  for (const l of b.logins) await table("logins", "readwrite", s => s.put({id: String(l.id), host: String(l.host), iv: String(l.iv), data: String(l.data)}));
  await saveHead(b.head);
}
export async function destroy() { await lock(); await table("logins", "readwrite", s => s.clear()); await table("head", "readwrite", s => s.clear()); }

/** "https://www.shop.com/login?x=1" to {host, url}, or null when it is not a secure website. */
export function address(value) {
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(value.trim()) ? value.trim() : "https://" + value.trim());
    return u.protocol === "https:" && u.hostname.includes(".") ? {host: hostOf(u.hostname), url: u.origin + u.pathname} : null;
  } catch { return null; }
}
/** Passwords are matched by exact host, not by domain: two sites under one domain can belong to different people. */
export const hostOf = h => h.toLowerCase().replace(/^www\./, "");
/** Sites with a saved login. Readable while locked, so the popup can say that there is something to unlock. */
export const savedHosts = async () => new Set((await boxes()).map(b => b.host));
/** The email logins are saved for: the connected Gmail, or the one typed during setup. */
export async function myEmail() { const {me, mail} = await chrome.storage.local.get(["me", "mail"]); return me ?? mail ?? null; }
