// The Passwords tab of the full view.
import {makePassword} from "./crypt.js";
import {helperOn, ORIGINS, settings, syncHelper} from "./helper.js";
import {address, backup, changeMaster, createVault, destroy, everyLogin, isMine, isUnlocked, lock, LOCK_MINUTES, myEmail, removeLogin, restore, saveLogin, touch, unlock, vaultExists, weakness} from "./vault.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
let V = {exists: false, open: false, list: [], hidden: 0, prefs: {}, email: null}, shown = new Map(), edit = null, ask = null, error = "";

export async function refresh() {
  const [exists, open, prefs, on, email] = await Promise.all([vaultExists(), isUnlocked(), settings(), helperOn(), myEmail()]);
  const all = exists && open ? await everyLogin() ?? [] : [], list = all.filter(l => isMine(l.username, email));
  V = {exists, open: exists && open, list, hidden: all.length - list.length, prefs: {...prefs, on}, email};
  if (!V.open) { [...shown.keys()].forEach(hide); edit = null; if (ask !== "destroy") ask = null; }
}
const DOTS = "••••••••", SHOW_SECONDS = 30;
/** Hide one shown password. It changes only that row, so anything typed elsewhere on the page stays. */
function hide(id) {
  clearTimeout(shown.get(id)); shown.delete(id);
  const button = document.querySelector(`[data-vault="show"][data-id="${CSS.escape(id)}"]`);
  if (button) { button.textContent = "Show"; button.closest("li").querySelector(".pass").textContent = DOTS; }
}
export const openForm = login => { edit = login; ask = null; error = ""; };
export const loginsFor = service => V.list.filter(l => l.host === service || l.host.endsWith("." + service));
export const isOpen = () => V.open;

const field = (id, label, type, value = "", more = "") => `<label class="fld" for="${id}">${label}</label><input class="inp" id="${id}" type="${type}" value="${esc(value)}" autocomplete="${type === "password" ? "new-password" : "off"}" spellcheck="false" data-enter ${more}>`;
const btn = (act, text, cls = "", id = "") => `<button class="btn ${cls}" data-vault="${act}"${id ? ` data-id="${esc(id)}"` : ""}>${text}</button>`;
const wrong = () => `<p class="err" role="alert">${esc(error)}</p>`;
const card = (title, body) => `<div class="sheet card" style="margin-bottom:22px"><h3>${title}</h3>${body}</div>`;

export function passwordsView() {
  if (!V.exists) return card("Save passwords and fill them in", `
      <p>Optional. Logins are encrypted on this computer with a master password that only you know. It is never stored and can't be reset, so if you forget it, the saved passwords are lost.</p>
      ${V.email ? `<p>For logins that use <strong>${esc(V.email)}</strong>.</p>` : field("mail", "Your email address", "email")}
      ${field("m1", "New master password, at least 12 characters", "password")}${field("m2", "Type it again", "password", "", 'data-go="create"')}${wrong()}
      <div class="acts">${btn("create", "Create vault", "main")}${btn("restore", "Restore a backup")}</div>`) +
    card("Before you rely on this", `<p>Removing the extension deletes these passwords, so keep a backup or another copy. This is a new password store that no security expert has checked yet. Don't put your bank or main email password in it.</p>`);
  if (!V.open) return card("Unlock your passwords", `${field("m1", "Master password", "password", "", 'data-go="unlock"')}${wrong()}<div class="acts">${btn("unlock", "Unlock", "main")}</div>`) + (ask === "destroy" ? destroyCard() : `<div class="note"><span>Forgot it? The passwords can't be recovered.</span>${btn("ask-destroy", "Delete the vault")}</div>`);
  const on = V.prefs.save && V.prefs.on;
  return (edit ? form() : `<div class="acts" style="margin:0 0 20px">${btn("add", "Add login", "main")}${btn("lock", "Lock now")}</div>`) +
    (V.list.length ? `<div class="sheet hist" style="margin-bottom:22px"><ol>${V.list.map(row).join("")}</ol></div>` : `<div class="sheet empty" style="margin-bottom:22px"><h2>No logins saved yet</h2><p>Add one yourself, or turn on the offer to save below and log in to a website as usual.</p></div>`) + hiddenNote() +
    card("Offer to save when you log in", `<p>After you log in to a website with <strong>${esc(V.email ?? "your email")}</strong>, asks if you want to save that login. To do this, it reads the login form when you send it. Nothing is saved until you choose Save.</p>
      <p>Also needed for opening a site and filling it in one click. Without it, open the site yourself and choose Fill in the popup.</p><div class="acts">${btn(on ? "save-off" : "save-on", on ? "Turn off" : "Turn on", on ? "" : "main")}${V.prefs.never.length ? btn("never-clear", `Ask again on ${V.prefs.never.length} ${V.prefs.never.length === 1 ? "site" : "sites"}`) : ""}</div>`) +
    card("Backup and master password", ask === "change" ? `${field("m0", "Current master password", "password")}${field("m1", "New master password", "password")}${field("m2", "Type it again", "password", "", 'data-go="change"')}${wrong()}<div class="acts">${btn("change", "Change", "main")}${btn("cancel", "Cancel")}</div>`
      : `<p>A backup file is encrypted too. It opens only with your master password at the time you made it.</p><div class="acts">${btn("backup", "Download backup")}${btn("ask-change", "Change master password")}${btn("ask-destroy", "Delete the vault")}</div>`) + (ask === "destroy" ? destroyCard() : "") +
    `<div class="note">Locks by itself after ${LOCK_MINUTES} minutes without use, and when Chrome closes. A shown password is hidden again after ${SHOW_SECONDS} seconds.</div>`;
}
const others = () => `${V.hidden} ${V.hidden === 1 ? "login" : "logins"} for another email`;
const hiddenNote = () => V.hidden ? `<div class="note" style="padding-top:0"><span>${others()} hidden. Connect Account Finder to that email to see ${V.hidden === 1 ? "it" : "them"}.</span></div>` : "";
const destroyCard = () => card("Delete every saved password?", `<p>This can't be undone.${V.hidden ? ` It also deletes ${others()}, hidden here.` : V.open ? "" : " It also deletes any logins for other emails."} Your accounts on the websites are not touched.</p><div class="acts">${btn("destroy", "Delete them all")}${btn("cancel", "Keep")}</div>`);
function row(l) {
  const see = shown.has(l.id);
  if (ask === "del" + l.id) return `<li class="ev vault"><div><strong>${esc(l.host)}</strong><span class="by">Delete this login?</span></div><div></div><span class="chips"><button data-vault="remove" data-id="${esc(l.id)}">Delete</button><button data-vault="cancel">Keep</button></span></li>`;
  const c = (act, text) => `<button data-vault="${act}" data-id="${esc(l.id)}">${text}</button>`;
  return `<li class="ev vault"><div><strong>${esc(l.host)}</strong><span class="by">${esc(l.username)}</span></div><div class="pass">${see ? esc(l.password) : DOTS}</div><span class="chips">${c("open", "Open and fill")}${c("show", see ? "Hide" : "Show")}${c("copy", "Copy")}${c("edit", "Edit")}${c("ask-del", "Delete")}</span></li>`;
}
function form() {
  return card(edit.id ? "Edit login" : "Add login", `${field("vsite", "Login page address", "text", edit.url ?? "", 'placeholder="https://example.com/login"')}${field("vuser", "Email or username", "text", edit.username ?? V.email ?? "")}
    ${field("vpass", "Password", edit.see ? "text" : "password", edit.password ?? "", 'data-go="store"')}${wrong()}
    <p>Use the address of the page where you type your password. It is filled only on that exact site.</p>
    <div class="acts">${btn("store", "Save login", "main")}${btn("make", "Make a strong password")}${btn("cancel", "Cancel")}</div>`);
}
const keepTyped = () => { if (edit && $("vsite")) edit = {...edit, url: $("vsite").value, username: $("vuser").value, password: $("vpass").value}; };

/** Returns a message to show, if any. */
export async function onVault(act, id) {
  const login = V.list.find(l => l.id === id), pw = i => $(i)?.value ?? "";
  error = "";
  if (V.open) await touch();
  if (act === "create") {
    const mail = $("mail")?.value.trim().toLowerCase();
    if (!V.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail ?? "")) error = "Type your email address.";
    else error = weakness(pw("m1")) || (pw("m1") !== pw("m2") ? "The two passwords are different." : "");
    if (error) return;
    if (mail) await chrome.storage.local.set({mail});
    await createVault(pw("m1")); return "Vault created. Write your master password down somewhere safe.";
  }
  if (act === "unlock") { if (!await unlock(pw("m1"))) error = "That is not the master password."; return; }
  if (act === "lock") { await lock(); return "Locked."; }
  if (act === "change") {
    error = weakness(pw("m1")) || (pw("m1") !== pw("m2") ? "The two new passwords are different." : "");
    if (!error && !await changeMaster(pw("m0"), pw("m1"))) error = "The current master password is wrong.";
    if (error) return;
    ask = null; return "Master password changed. Older backups still use the old one.";
  }
  if (act === "destroy") { await destroy(); await chrome.storage.local.set({save: false}); ask = null; return "All saved passwords were deleted."; }
  if (act.startsWith("ask-")) { ask = act.slice(4) + (id ?? ""); if (act !== "ask-del") edit = null; return; }
  if (act === "cancel") { ask = edit = null; return; }
  if (act === "restore") {
    const file = await new Promise(ok => { const i = Object.assign(document.createElement("input"), {type: "file", accept: ".json"}); i.onchange = () => ok(i.files[0]); i.oncancel = () => ok(null); i.click(); });
    if (!file) return;
    try { await restore(await file.text()); return "Backup restored. Unlock it with its master password."; } catch (e) { error = e.message; return; }
  }
  if (act === "backup") {
    const url = URL.createObjectURL(new Blob([await backup()], {type: "application/json"}));
    Object.assign(document.createElement("a"), {href: url, download: "account-finder-passwords.json"}).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); return "Encrypted backup downloaded.";
  }
  if (act === "save-on") {
    if (!await chrome.permissions.request({origins: ORIGINS})) return "Chrome did not give permission, so this stays off.";
    await syncHelper(); await chrome.storage.local.set({save: true}); return "On. Reload tabs that are already open.";
  }
  if (act === "save-off") { await chrome.storage.local.set({save: false}); return "Off. Logins already saved stay."; }
  if (act === "never-clear") { await chrome.storage.local.set({never: []}); return; }
  if (act === "add") { openForm({}); return; }
  if (act === "edit") { openForm({...login}); return; }
  if (act === "make") { keepTyped(); edit.password = makePassword(); edit.see = true; return; }
  if (act === "store") {
    keepTyped();
    const site = address(edit.url ?? "");
    error = !site ? "Type a website address that starts with https." : !edit.username.trim() ? "Type the email or username." : !edit.password ? "Type the password." : !isMine(edit.username, V.email) ? `Account Finder is connected to ${V.email}. Logins for another email are hidden, so use that one.` : "";
    if (error) return;
    const {see, ...rest} = edit, same = V.list.find(l => l.id !== rest.id && l.host === site.host && l.username.toLowerCase() === rest.username.trim().toLowerCase());
    if (same) { error = "This login is already saved. Edit that one instead."; return; }
    await saveLogin({...rest, ...site, username: rest.username.trim()}); edit = null; return "Login saved.";
  }
  if (!login) return;
  if (act === "remove") { await removeLogin(id); ask = null; return "Login deleted."; }
  if (act === "show") { if (shown.has(id)) hide(id); else shown.set(id, setTimeout(hide, SHOW_SECONDS * 1000, id)); return; }
  if (act === "copy") { await navigator.clipboard.writeText(login.password); return "Password copied. Other apps can read the clipboard, so paste it soon and copy something else after."; }
  if (act === "open") { await chrome.runtime.sendMessage({type: "open", id}); return V.prefs.on ? "" : "Opened. To fill it, click the Account Finder icon there and choose Fill."; }
}
