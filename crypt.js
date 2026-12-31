// Encryption for saved passwords, using only the browser's built-in WebCrypto.
// A random vault key encrypts every login (AES-256-GCM). The master password never encrypts logins directly: it is
// stretched (PBKDF2-SHA-256) into a key that wraps the vault key. The master password itself is never stored.
const ROUNDS = 600000; // OWASP's recommended minimum for PBKDF2-SHA-256
const text = new TextEncoder();
export const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
export const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const random = n => crypto.getRandomValues(new Uint8Array(n));
const aes = raw => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);

async function stretch(master, salt, rounds) {
  const base = await crypto.subtle.importKey("raw", text.encode(master.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds}, base, {name: "AES-GCM", length: 256}, false, ["encrypt", "decrypt"]);
}
/** label is checked on decryption, so an encrypted login cannot be moved to another website. */
async function encrypt(key, data, label) {
  const iv = random(12); // new for every write
  return {iv: b64(iv), data: b64(await crypto.subtle.encrypt({name: "AES-GCM", iv, additionalData: text.encode(label)}, key, data))};
}
const decrypt = (key, box, label) => crypto.subtle.decrypt({name: "AES-GCM", iv: bytes(box.iv), additionalData: text.encode(label)}, key, bytes(box.data));

export async function wrapKey(raw, master) {
  const salt = random(16);
  return {version: 1, salt: b64(salt), rounds: ROUNDS, key: await encrypt(await stretch(master, salt, ROUNDS), raw, "vault key")};
}
export async function newVault(master) { const raw = random(32); return {raw, head: await wrapKey(raw, master)}; }
/** Returns the raw vault key, or null for a wrong master password. */
export async function openVault(head, master) {
  if (!(head?.rounds >= ROUNDS && head.rounds <= 10_000_000)) throw new Error("This vault is damaged.");
  try { return new Uint8Array(await decrypt(await stretch(master, bytes(head.salt), head.rounds), head.key, "vault key")); } catch { return null; }
}
export const seal = async (raw, login) => ({id: login.id, host: login.host, ...await encrypt(await aes(raw), text.encode(JSON.stringify(login)), login.id + "|" + login.host)});
export const unseal = async (raw, box) => JSON.parse(new TextDecoder().decode(await decrypt(await aes(raw), box, box.id + "|" + box.host)));

/** A random password with every kind of character, without bias. */
export function makePassword(length = 20) {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%*-_=+?"], all = sets.join("");
  const pick = s => { const top = 256 - 256 % s.length; let b; do b = random(1)[0]; while (b >= top); return s[b % s.length]; };
  for (;;) { const p = Array.from({length}, () => pick(all)).join(""); if (sets.every(s => [...p].some(c => s.includes(c)))) return p; }
}
