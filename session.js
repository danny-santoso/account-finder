// Shared by the popup and the full view.
import {Store} from "./db.js";

/** Open the user's results, or the demo while one is running and there are no real results yet. */
export async function openSession() {
  const store = await Store.open(), used = store.mail.size || (await store.all("scans")).length || (await store.all("linked")).length;
  if (!used) {
    const demo = await Store.open("account-finder-demo");
    if (demo.mail.size) { store.db.close(); return {store: demo, demo: true}; }
    demo.db.close();
  }
  return {store, demo: false};
}

/** Show the full view in a tab, reusing one that is already open. to: {tab, open, do} */
export async function openFullView(to = {}) {
  const page = chrome.runtime.getURL("app.html"), url = page + "#" + new URLSearchParams(to);
  const views = await chrome.runtime.getContexts({contextTypes: ["TAB"]}), view = views.find(v => v.documentUrl?.split(/[?#]/)[0] === page);
  if (view) { await chrome.tabs.update(view.tabId, {active: true, url}); await chrome.windows.update(view.windowId, {focused: true}); }
  else await chrome.tabs.create({url});
}
