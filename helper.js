// Settings and the small site list behind the website reminders. The list holds only what a reminder can say,
// so the background never has to load your emails to answer "is there an account on this site?"
export const ORIGINS = ["https://*/*"];
const SCRIPT = {id: "reminder", matches: ORIGINS, js: ["site.js"], runAt: "document_idle"};

export const settings = async () => ({daily: false, autoLinked: false, muted: [], save: false, never: [], ...(await chrome.storage.local.get(["daily", "autoLinked", "muted", "save", "never"]))});
export const helperOn = () => chrome.permissions.contains({origins: ORIGINS});

/** Make Chrome's registered script match the permission. Safe to call at any time: the full view and the background
 *  both call it when the permission changes, and the lock, which they share, makes them take turns. */
export const syncHelper = () => navigator.locks.request("helper", async () => {
  const on = await helperOn(), [now] = await chrome.scripting.getRegisteredContentScripts({ids: [SCRIPT.id]});
  if (on && !now) await chrome.scripting.registerContentScripts([SCRIPT]);
  if (!on && now) await chrome.scripting.unregisterContentScripts({ids: [SCRIPT.id]});
  return on;
});
export async function setDaily(on) {
  await chrome.storage.local.set({daily: on});
  if (on) await chrome.alarms.create("daily", {delayInMinutes: 1440, periodInMinutes: 1440});
  else await chrome.alarms.clear("daily");
}

export function siteList(accounts) {
  const out = {};
  for (const a of accounts) if (["registered", "check", "deleted"].includes(a.status) && !a.service.startsWith("app:"))
    out[a.service] = {status: a.status, name: a.name, via: a.via, linked: a.linked, emails: a.n > 0,
      since: a.periods.at(-1)?.[1] === null ? a.periods.at(-1)[0] : null, deleted: a.deletedOn};
  return out;
}
export const saveSites = (accounts, me) => chrome.storage.local.set({sites: siteList(accounts), me: me ?? null});
export const findSite = async service => (await chrome.storage.local.get("sites")).sites?.[service] ?? null;

const day = t => new Date(t * 1000).toLocaleDateString(undefined, {month: "long", year: "numeric"});
/** What the reminder says. page: "login" | "signup" */
export function reminder(s, page) {
  if (s.status === "deleted") return {title: page === "signup" ? "You had an account here before" : "You deleted your account here", text: `Deleted in ${day(s.deleted)}.`, tone: "gone"};
  const how = s.via.length ? `You signed in with ${s.via.join(" or ")}.`
    : s.linked ? "It is linked to your Google Account, so try Sign in with Google." : s.emails ? "Its emails go to your Gmail address." : "";
  const since = s.since ? `Since ${day(s.since)}. ` : "";
  if (s.status === "check") return {title: "You may have an account here", text: how, tone: "check"};
  return {title: page === "signup" ? "You already have an account here" : "You have an account here", text: (page === "signup" ? since : "") + how, tone: "live"};
}
