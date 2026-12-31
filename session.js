/** Show the full view in a tab, reusing one that is already open. to: {tab, open, do} */
export async function openFullView(to = {}) {
  const page = chrome.runtime.getURL("app.html"), url = page + "#" + new URLSearchParams(to);
  const views = await chrome.runtime.getContexts({contextTypes: ["TAB"]}), view = views.find(v => v.documentUrl?.split(/[?#]/)[0] === page);
  if (view) { await chrome.tabs.update(view.tabId, {active: true, url}); await chrome.windows.update(view.windowId, {focused: true}); }
  else await chrome.tabs.create({url});
}
