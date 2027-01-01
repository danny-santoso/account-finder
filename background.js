// Runs only when Chrome wakes it: for the icon badge, the website reminders and the daily check.
import {auth} from "./auth.js";
import {runDaily} from "./daily.js";
import {sameEmail, siteOf} from "./detector.js";
import {fillLogin} from "./fill.js";
import {findSite, helperOn, reminder, settings, setDaily, syncHelper} from "./helper.js";
import {hostOf, isMine, isUnlocked, lock, logins, myEmail, saveLogin, touch, vaultExists} from "./vault.js";

const BADGE = {registered: ["✓", "#0a7a5f"], check: ["?", "#7a4fd0"], deleted: ["×", "#66708a"]};
const serviceAt = url => { try { const u = new URL(url); return u.protocol === "https:" ? siteOf(u.hostname)?.service : null; } catch { return null; } };

async function badge(tabId, url) {
  const service = url && await helperOn() ? serviceAt(url) : null, site = service && await findSite(service), look = site && BADGE[site.status];
  try {
    await chrome.action.setBadgeText({tabId, text: look ? look[0] : null}); // null falls back to the daily count
    if (look) { await chrome.action.setBadgeBackgroundColor({tabId, color: look[1]}); await chrome.action.setBadgeTextColor({tabId, color: "#ffffff"}); }
  } catch { /* the tab closed meanwhile */ }
}
chrome.tabs.onUpdated.addListener((id, change, tab) => { if (change.url || change.status === "complete") badge(id, tab.url); });
chrome.tabs.onActivated.addListener(async ({tabId}) => { try { badge(tabId, (await chrome.tabs.get(tabId)).url); } catch { /* closed */ } });

// ---------- Saving and filling logins ----------
// Everything here is keyed by the address Chrome reports, never by what a page says about itself.
const memory = async (name, fallback) => (await chrome.storage.session.get(name))[name] ?? fallback; // cleared when Chrome closes
const KEEP = 5 * 60000;

async function typed(m, sender) {
  const u = new URL(sender.url), host = hostOf(u.hostname), {save, never} = await settings();
  if (!save || never.includes(host) || !await vaultExists()) return;
  // A two-step login shows the email first, so remember the newest one per site. An old one may belong to another account.
  const users = await memory("users", {}), last = users[host], given = String(m.username || "").trim().slice(0, 200), password = String(m.password || "").slice(0, 500);
  if (given) await chrome.storage.session.set({users: {...users, [host]: {name: given, at: Date.now()}}});
  if (!password) return;
  const username = given || (last && Date.now() - last.at < KEEP ? last.name : "");
  const me = await myEmail();
  if (!me || !sameEmail(username, me)) return; // only logins that use the connected email
  const old = (await logins())?.find(l => l.host === host && sameEmail(l.username, username));
  if (old?.password === password) return;
  await chrome.storage.session.set({waiting: {...await memory("waiting", {}), [sender.tab.id]: {id: old?.id, host, url: u.origin + u.pathname, username, password, service: serviceAt(sender.url), at: Date.now()}}});
  await chrome.alarms.create("unsaved:" + sender.tab.id, {delayInMinutes: KEEP / 60000}); // erase it if the user never answers
}
async function waitingFor(sender) {
  const w = (await memory("waiting", {}))[sender.tab.id];
  return w && isMine(w.username, await myEmail()) && Date.now() - w.at < KEEP && w.service === serviceAt(sender.url) ? w : null;
}
async function dropWaiting(tabId) { const w = await memory("waiting", {}); delete w[tabId]; await chrome.storage.session.set({waiting: w}); }

async function fillTab(tabId, login, seconds) {
  await chrome.scripting.executeScript({target: {tabId}, func: fillLogin, args: [login.host, login.username, login.password ?? "", seconds]});
}
/** Open a site and fill it once a login form appears. Without a saved login, only the email is filled. */
async function openSite({id, service}) {
  const saved = id && (await logins())?.find(l => l.id === id), me = await myEmail();
  if (id && !saved) return;
  const tab = await chrome.tabs.create({url: saved ? saved.url : "https://" + service});
  if (saved || me) await chrome.storage.session.set({opening: {...await memory("opening", {}), [tab.id]: {id: saved?.id ?? null, service: saved ? serviceAt(saved.url) : service, until: Date.now() + 3 * 60000}}});
  if (saved) await touch();
}
async function continueOpening(tabId, url) {
  const all = await memory("opening", {}), o = all[tabId];
  if (!o) return;
  if (Date.now() > o.until || serviceAt(url) !== o.service) { delete all[tabId]; await chrome.storage.session.set({opening: all}); return; }
  const host = hostOf(new URL(url).hostname), me = await myEmail(), saved = o.id && (await logins())?.find(l => l.id === o.id);
  const login = saved ? (saved.host === host ? saved : null) : {host, username: me};
  if (login) try { await fillTab(tabId, login, 20); } catch { /* no access to this site: the user can still fill from the popup */ }
}
chrome.tabs.onUpdated.addListener((id, change, tab) => { if (change.status === "complete" && tab.url) continueOpening(id, tab.url); });
chrome.tabs.onRemoved.addListener(async id => { await dropWaiting(id); });

async function fromWebsite(m, sender) {
  if (m.type === "typed") return typed(m, sender);
  if (m.type === "offer") {
    const w = await waitingFor(sender);
    return w && {title: w.id ? "Update the saved password?" : "Save this login?", text: `${w.username} on ${w.host}`, locked: !await isUnlocked()};
  }
  if (m.type === "save") {
    const w = await waitingFor(sender);
    if (!w) return {done: false};
    if (!await isUnlocked()) { try { await chrome.action.openPopup(); } catch { /* the card says what to do */ } return {locked: true}; }
    await saveLogin({id: w.id, host: w.host, url: w.url, username: w.username, password: w.password});
    await dropWaiting(sender.tab.id);
    return {done: true};
  }
  if (m.type === "skip" || m.type === "never") {
    const w = await waitingFor(sender);
    if (w && m.type === "never") { const {never} = await settings(); await chrome.storage.local.set({never: [...new Set([...never, w.host])]}); }
    return dropWaiting(sender.tab.id);
  }
  if (m.type === "fill") {
    const host = hostOf(new URL(sender.url).hostname), l = (await logins())?.find(x => x.host === host);
    if (l) { await touch(); await fillTab(sender.tab.id, l, 5); }
  }
}

// The address comes from Chrome, not from the page, so a page cannot ask about another site.
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  if (m.type === "open") { // only from the popup or the full view
    if (sender.url?.startsWith(chrome.runtime.getURL(""))) openSite(m).then(() => reply(true), () => reply(false));
    return true;
  }
  if (!sender.tab || sender.frameId !== 0) return;
  const service = serviceAt(sender.url);
  if (!service) return;
  if (["typed", "offer", "save", "skip", "never", "fill"].includes(m.type)) {
    helperOn().then(on => on ? fromWebsite(m, sender) : null).then(x => reply(x ?? null), () => reply(null));
    return true;
  }
  (async () => {
    const {later = {}} = await chrome.storage.session.get("later");
    if (m.type === "later") await chrome.storage.session.set({later: {...later, [service]: 1}}); // until Chrome restarts
    if (m.type === "mute") { const {muted} = await settings(); await chrome.storage.local.set({muted: [...new Set([...muted, service])]}); }
    if (m.type !== "page" || !await helperOn()) return reply(null);
    const site = await findSite(service), prefs = await settings(), host = hostOf(new URL(sender.url).hostname);
    const saved = m.page === "login" && (await logins())?.find(l => l.host === host);
    if (saved && !later[service] && !prefs.muted.includes(service)) return reply({title: "Your login is saved", text: saved.username, tone: "live", fill: true, save: prefs.save});
    const card = site && !later[service] && !prefs.muted.includes(service) ? reminder(site, m.page === "signup" ? "signup" : "login") : null;
    reply(card || prefs.save ? {...card, save: prefs.save && await vaultExists()} : null);
  })().catch(() => reply(null));
  return true;
});

chrome.alarms.onAlarm.addListener(async a => {
  if (a.name === "lock") return lock();
  if (a.name.startsWith("unsaved:")) return dropWaiting(a.name.slice(8));
  if (a.name !== "daily" || !(await settings()).daily) return;
  const news = await runDaily(auth);
  if (news === null) return;
  await chrome.action.setBadgeBackgroundColor({color: "#3f5bd0"});
  await chrome.action.setBadgeText({text: news ? String(news) : ""});
});

const setUp = async () => { await syncHelper(); if ((await settings()).daily && !await chrome.alarms.get("daily")) await setDaily(true); };
chrome.runtime.onInstalled.addListener(setUp); // an update clears registered scripts
chrome.runtime.onStartup.addListener(setUp);
chrome.permissions.onAdded.addListener(syncHelper);
chrome.permissions.onRemoved.addListener(syncHelper);
