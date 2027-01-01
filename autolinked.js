// Reads Google's linked apps page without the user, once they have turned it on and Chrome has given permission for
// that one site. It opens the page in a background tab of its own, reads it and closes it.
import {sameEmail} from "./detector.js";
import {isLinkedPage, LINKED_PAGE, readLinkedApps, toLinked} from "./linked.js";

export const LINKED_ORIGINS = ["https://myaccount.google.com/*"];
const wait = ms => new Promise(ok => setTimeout(ok, ms));
const toEnd = () => window.scrollTo(0, document.documentElement.scrollHeight);

/** Returns the apps, or throws with a reason the user can act on. Nothing is returned unless the page shows the address me. */
export async function fetchLinked(me, {pause = 1000, tries = 20} = {}) {
  if (!await chrome.permissions.contains({origins: LINKED_ORIGINS})) throw new Error("Chrome's permission for Google's page is off. Turn this off and on again.");
  const {id} = await chrome.tabs.create({url: `${LINKED_PAGE}?authuser=${encodeURIComponent(me)}`, active: false});
  try {
    let last = "", same = 0, arrived = false, email = null;
    for (let i = 0; i < tries; i++) {
      await wait(pause);
      const tab = await chrome.tabs.get(id).catch(() => { throw new Error("The tab was closed before it could be read."); });
      if (tab.status !== "complete") continue;
      let url = null; try { url = new URL(tab.url); } catch { /* Chrome hides the address of other sites, such as Google's sign-in page */ }
      if (!url || !isLinkedPage(url)) continue;
      arrived = true;
      let page;
      try { [{result: page}] = await chrome.scripting.executeScript({target: {tabId: id}, func: readLinkedApps}); } catch { continue; } // still moving
      email = page?.email ?? null;
      if (email && !sameEmail(email, me)) throw new Error(`Google's page opened as ${email}, not ${me}, so nothing was added.`);
      const list = toLinked(page?.sure ?? []), now = list.map(l => l.key).join();
      same = now && now === last ? same + 1 : 0;
      last = now;
      if (email && same >= 2) return list; // the list has stopped growing
      await chrome.scripting.executeScript({target: {tabId: id}, func: toEnd}).catch(() => {});
    }
    throw new Error(!arrived ? `Google's page did not open. Sign in to ${me} on google.com in this browser, then scan again.`
      : !email ? "Could not tell which account Google's page belongs to, so nothing was added." : "No app names could be read on Google's page.");
  } finally { await chrome.tabs.remove(id).catch(() => {}); }
}
