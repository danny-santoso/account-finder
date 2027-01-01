// The small window under the toolbar icon: a quick look. Scanning and editing happen in the full view,
// because Chrome closes a popup, and stops its work, as soon as the user clicks elsewhere.
import {buildAccounts} from "./accounts.js";
import {helperOn} from "./helper.js";
import {sameEmail, siteOf} from "./detector.js";
import {isLinkedPage, pasted, readLinkedApps, toLinked} from "./linked.js";
import {Model} from "./model.js";
import {hostOf, isMine, isUnlocked, logins, myEmail, saveLogin, savedHosts, unlock, vaultExists} from "./vault.js";
import {fillLogin} from "./fill.js";
import {Store} from "./db.js";
import {openFullView} from "./session.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const day = t => new Date(t * 1000).toLocaleDateString(undefined, {day: "numeric", month: "short", year: "numeric"});
const STATUS = {registered: "Registered", check: "Needs checking", deleted: "Deleted", mail: "No account found", ignored: "Hidden"};
const HERE = {registered: "You have an account here", check: "You may have an account here", deleted: "You deleted your account here", mail: "No sign of an account here", ignored: "You hid this account"};
const LISTS = [["registered", "Registered"], ["check", "Needs checking"], ["resets", "Password resets"], ["deleted", "Deleted"]];
const go = async to => { await openFullView(to); window.close(); };

const store = await Store.open(), model = new Model();
const [labels, marks, scans, linked, cats] = await Promise.all(["labels", "marks", "scans", "linked", "cats"].map(t => store.all(t)));
model.train(labels);
const accounts = buildAccounts(store.mail.values(), model, marks, linked, await store.meta("websites")), empty = !accounts.length && !scans.length;
const news = await store.meta("news"), reminders = await helperOn();
let list = null, tabHere = null;
const hasVault = await vaultExists();
let vault = hasVault ? await logins() : null; // null while locked
const hosts = hasVault ? await savedHosts() : new Set();

const pick = id => id === "resets" ? accounts.filter(a => a.resets.length && a.status !== "ignored").sort((a, b) => b.resets.at(-1) - a.resets.at(-1))
  : id === "deleted" ? accounts.filter(a => a.status === id).sort((a, b) => b.deletedOn - a.deletedOn) : accounts.filter(a => a.status === id);
const site = a => a.service.startsWith("app:") ? (a.via.length ? `Signed in with ${a.via.join(" and ")}` : "Linked to Google") : a.service;
const unlockForm = why => `<div class="slab unlock"><p>${esc(why)}</p><input id="master" type="password" placeholder="Master password" autocomplete="off" aria-label="Master password"><p class="bad" id="bad" role="alert"></p><button class="btn main wide" data-unlock>Unlock</button></div>`;
const loginRow = l => `<button class="line" data-login="${esc(l.id)}"><span class="nm"><strong>${esc(l.host)}</strong><small>${esc(l.username)}</small></span><span class="side">Open</span></button>`;
function row(a, id) {
  const opens = a.status === "registered" && !a.service.startsWith("app:") && id !== "resets";
  const note = id === "resets" ? day(a.resets.at(-1)) : id === "search" ? `<span class="st st-${a.status}">${STATUS[a.status]}</span>` : a.status === "deleted" ? day(a.deletedOn) : a.status === "registered" ? (a.sure ? "Confirmed" : "Likely") : "Review";
  return `<div class="pair"><button class="line" ${opens ? `data-visit="${esc(a.service)}" title="Open ${esc(a.service)}"` : `data-account="${esc(a.service)}" data-in="${esc(id === "search" ? a.status : id)}"`}><span class="nm"><strong>${esc(a.name)}</strong><small>${esc(site(a))}</small></span><span class="side">${note}</span></button>${opens ? `<button class="plain" data-account="${esc(a.service)}" data-in="registered">Details</button>` : ""}</div>`;
}
function draw() {
  const view = $("view"), q = $("q").value.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/.*$/, "");
  $("answer").textContent = "";
  $("find").hidden = $("foot").hidden = empty;
  if (empty && list !== "vault") {
    view.innerHTML = `<div class="start"><h2>Find the accounts tied to your Gmail</h2><p>See where you signed up, what you deleted, and which passwords you reset. Everything stays in this browser.</p><button class="btn main" data-go="scan">Connect Gmail</button></div>` + (hasVault ? `<div class="slab" style="margin-top:16px"><button class="line" data-list="vault"><span>Passwords</span><b>${vault ? vault.length : "Locked"}</b></button></div>` : "");
    return;
  }
  if (q) {
    const hit = accounts.filter(a => (a.name + " " + a.service).toLowerCase().includes(q)), has = s => hit.some(a => a.status === s);
    $("answer").textContent = has("registered") ? "Yes." : has("check") ? "Not clear. Open it to see why." : has("deleted") ? "Not any more. It was deleted." : hit.length ? "Probably not. It emails you, with no sign of an account." : `No account emails from “${q}”.`;
    view.innerHTML = hit.length ? `<div class="slab">${hit.slice(0, 50).map(a => row(a, "search")).join("")}</div>` : "";
    return;
  }
  if (list === "vault") {
    view.innerHTML = `<div class="back"><button class="plain" data-back>Back</button><strong>Passwords</strong></div>` + (vault ? (vault.length ? `<div class="slab">${vault.map(loginRow).join("")}</div>` : `<div class="start"><p>No logins saved yet.</p></div>`) + `<button class="btn wide" data-tab="vault">Manage passwords</button>` : unlockForm("Unlock to see your logins."));
    document.getElementById("master")?.focus();
    return;
  }
  if (list) {
    const found = pick(list);
    view.innerHTML = `<div class="back"><button class="plain" data-back>Back</button><strong>${LISTS.find(l => l[0] === list)[1]}</strong></div>` + (found.length ? `<div class="slab">${found.map(a => row(a, list)).join("")}</div>` : `<div class="start"><p>None found.</p></div>`);
    view.scrollTop = 0;
    return;
  }
  const unsure = accounts.reduce((n, a) => n + a.unsure.length, 0);
  const say = (k, w) => news?.[k]?.length ? `<p>${w}: ${esc(news[k].slice(0, 4).join(", "))}${news[k].length > 4 ? ` and ${news[k].length - 4} more` : ""}</p>` : "";
  const fresh = say("registered", "New accounts") + say("deleted", "Now deleted") + say("check", "Needs checking") + (news?.error ? `<p>The daily check stopped. Scan again to sign in to Google.</p>` : "");
  view.innerHTML = (fresh ? `<div class="slab news">${fresh}</div>` : "") + `<div class="tiles">${LISTS.map(([id, name]) => `<button class="tile ${id}" data-list="${id}"><b>${pick(id).length}</b>${name}</button>`).join("")}</div><div class="slab">` +
    (unsure ? `<button class="line" data-tab="teach"><span>Unsure emails to label</span><b>${unsure}</b></button>` : "") +
    `<button class="line" data-tab="cats"><span>Categories</span><b>${cats.length}</b></button><button class="line" ${hasVault ? `data-list="vault"` : `data-tab="vault"`}><span>Passwords</span><b>${vault ? vault.length : hasVault ? "Locked" : "Off"}</b></button><button class="line" data-tab="scans"><span>Website reminders</span><b>${reminders ? "On" : "Off"}</b></button></div>`;
}

const openFor = service => { const l = vault?.find(x => x.host === service || x.host.endsWith("." + service)); return l ? {id: l.id} : {service}; };

/** Look up the site in the current tab. Chrome shares its address only because the user clicked the icon. */
async function here() {
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  let url; try { url = new URL(tab.url); } catch { return; }
  if (isLinkedPage(url)) return offerLinked(tab.id);
  const host = hostOf(url.hostname);
  tabHere = url.protocol === "https:" ? {id: tab.id, host} : null;
  drawLogin();
  if (empty) return;
  const s = /^https?:$/.test(url.protocol) && siteOf(url.hostname);
  if (!s) return;
  const a = accounts.find(a => a.service === s.service);
  $("site").insertAdjacentHTML("beforeend", `<button class="here ${a?.status ?? ""}"${a ? ` data-account="${esc(a.service)}" data-in="${a.status}"` : " disabled"}><strong>${esc(s.service)}</strong><span>${a ? HERE[a.status] : "No account emails found for this site"}</span></button>`);
}

/** Logins for the current site, and one that is waiting to be saved. */
async function drawLogin() {
  document.getElementById("login")?.remove();
  const {waiting = {}} = await chrome.storage.session.get("waiting"), me = await myEmail(), [key, w] = Object.entries(waiting).find(([id, x]) => Date.now() - x.at < 5 * 60000 && +id === tabHere?.id && isMine(x.username, me)) ?? [];
  const mine = vault?.filter(l => l.host === tabHere?.host) ?? [];
  let html = "";
  if (w) html = vault ? `<div class="slab unlock"><p><strong>${w.id ? "Update the saved password?" : "Save this login?"}</strong><br>${esc(w.username)} on ${esc(w.host)}</p><button class="btn main wide" id="keep">Save</button></div>` : unlockForm(`Unlock to save your login for ${w.host}.`);
  else if (mine.length) html = mine.map(l => `<button class="btn main wide fill" data-fill="${esc(l.id)}">Fill ${esc(l.username)}</button>`).join("");
  else if (!vault && tabHere && hosts.has(tabHere.host)) html = unlockForm("There may be a saved login for this site.");
  if (!html || list === "vault") return;
  $("site").insertAdjacentHTML("afterbegin", `<div id="login">${html}</div>`);
  if (w && vault) document.getElementById("keep").onclick = async () => {
    const old = vault.find(l => l.host === w.host && l.username.toLowerCase() === w.username.toLowerCase());
    await saveLogin({id: w.id ?? old?.id, host: w.host, url: w.url, username: w.username, password: w.password});
    delete waiting[key]; await chrome.storage.session.set({waiting}); vault = await logins(); drawLogin(); draw();
  };
}
async function tryUnlock() {
  const input = document.getElementById("master"), bad = document.getElementById("bad");
  if (!input?.value) return;
  bad.textContent = "Checking…";
  if (!await unlock(input.value)) { bad.textContent = "That is not the master password."; input.select(); return; }
  vault = await logins(); draw(); drawLogin();
}
document.addEventListener("keydown", ev => { if (ev.key === "Enter" && ev.target.id === "master") tryUnlock(); });

/** On Google's linked apps page: read the names on request, then let the user check them before saving. */
function offerLinked(tabId) {
  const box = $("site");
  box.innerHTML = `<div class="here linked"><strong>Apps linked to your Google Account</strong><span>Read the names on this page and add them as accounts. Scroll to the end of the list first.</span><button class="btn main" id="read">Add these apps</button><button class="plain" id="bypaste">Paste names instead</button></div>`;
  $("read").onclick = async () => {
    let found = [], email = null, blocked = false;
    const mine = await store.meta("me") ?? await store.meta("email");
    try { const [r] = await chrome.scripting.executeScript({target: {tabId}, func: readLinkedApps}); found = toLinked(r?.result?.names ?? []); if (!found.length) found = toLinked(r?.result?.text ?? []); email = r?.result?.email ?? null; } catch (e) { blocked = true; console.warn("Could not read the linked apps page", e); }
    if (email && mine && !sameEmail(email, mine)) {
      box.innerHTML = `<div class="here linked"><strong>This list belongs to another account</strong><span>The page is signed in as ${esc(email)}. Account Finder uses ${esc(mine)}, so nothing was added. Switch accounts on Google's page and try again.</span></div>`;
      return;
    }
    if (!found.length) {
      pasteForm(blocked ? "Chrome did not let Account Finder read this page" : "No app names found on this page", email, mine);
      return;
    }
    choose(found, email, mine);
  };
  const pasteForm = (title, email, mine) => {
    box.innerHTML = `<div class="here linked"><strong>${title}</strong><span>Copy the names from the page, click this icon again, then paste them here.</span><textarea id="paste" rows="4" aria-label="Names of linked apps, one per line"></textarea><button class="btn main" id="usepaste">Add these names</button><span class="bad" id="nopaste" role="alert"></span></div>`;
    $("usepaste").onclick = () => { const list = pasted($("paste").value); if (list.length) choose(list, email, mine); else $("nopaste").textContent = "Paste at least one app name first."; };
    $("paste").focus();
  };
  $("bypaste").onclick = async () => pasteForm("Paste the names of your linked apps", null, await store.meta("me") ?? await store.meta("email"));
  const choose = (found, email, mine) => {
    $("find").hidden = $("foot").hidden = true;
    box.innerHTML = "";
    $("view").innerHTML = `<div class="back"><strong>Which of these are apps?</strong></div>${!email && mine ? `<p class="check">Make sure the page is signed in as ${esc(mine)}.</p>` : ""}<div class="slab">${found.map((l, i) => `<label class="line"><span>${esc(l.name)}</span><input type="checkbox" data-pick="${i}" checked></label>`).join("")}</div><button class="btn main wide" id="add"></button>`;
    const picked = () => [...document.querySelectorAll("[data-pick]:checked")].map(x => found[x.dataset.pick]);
    const count = () => { const n = picked().length; $("add").textContent = `Add ${n} ${n === 1 ? "app" : "apps"}`; $("add").disabled = !n; };
    $("view").onchange = count; count();
    $("add").onclick = async () => { for (const l of picked()) await store.add("linked", l); location.reload(); };
  };
}

$("when").textContent = scans.length ? `Last scan ${day(scans.at(-1).date)}` : "Not scanned yet";
$("scan").textContent = scans.length ? "Scan again" : "Scan Gmail";
$("scan").onclick = () => go({do: "scan"});
$("full").onclick = () => go();
$("q").oninput = draw;
document.addEventListener("click", ev => {
  const d = ev.target.closest("[data-unlock],[data-fill],[data-login],[data-visit],[data-list],[data-back],[data-tab],[data-account],[data-go]")?.dataset;
  if (!d) return;
  if ("unlock" in d) return tryUnlock();
  if (d.fill) {
    const l = vault.find(x => x.id === d.fill);
    chrome.scripting.executeScript({target: {tabId: tabHere.id}, func: fillLogin, args: [l.host, l.username, l.password, 5]}).then(() => window.close(), () => window.close());
    return;
  }
  if (d.login || d.visit) return void chrome.runtime.sendMessage({type: "open", ...(d.login ? {id: d.login} : openFor(d.visit))}).then(() => window.close());
  if (d.list) { list = d.list; draw(); document.querySelector("[data-back]").focus(); }
  else if ("back" in d) { const from = list; list = null; draw(); document.querySelector(`[data-list="${from}"]`).focus(); }
  else if (d.tab) go({tab: d.tab});
  else if (d.go) go({do: d.go});
  else if (d.account) go({tab: d.in === "ignored" ? "mail" : d.in, open: d.account});
});
draw();
if (!empty) $("q").focus();
if (news) { await store.meta("news", null); chrome.action.setBadgeText({text: ""}); } // seen
await here();
