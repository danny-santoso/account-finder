// The daily check: reads what arrived since the last finished scan and reports what is new.
import {buildAccounts} from "./accounts.js";
import {Store} from "./db.js";
import {Gmail, scan} from "./gmail.js";
import {saveSites} from "./helper.js";
import {Model} from "./model.js";

export async function loadAccounts(store) {
  const [labels, marks, linked] = await Promise.all(["labels", "marks", "linked"].map(t => store.all(t))), model = new Model();
  model.train(labels);
  return buildAccounts(store.mail.values(), model, marks, linked, await store.meta("websites"));
}

/** Returns the number of accounts with news, or null when there was nothing to run. */
export async function runDaily(auth, options) {
  return navigator.locks.request("scan", {ifAvailable: true}, async lock => {
    if (!lock) return null; // a scan is already running in the full view
    const store = await Store.open();
    try {
      const last = (await store.all("scans")).filter(s => !s.error).at(-1), me = await store.meta("me");
      if (!last || !me) return null; // the first scan is long, so the user starts it
      const before = new Map((await loadAccounts(store)).map(a => [a.service, a.status]));
      try {
        const gmail = new Gmail(auth, options);
        if ((await gmail.profile()).emailAddress.toLowerCase() !== me) throw new Error("Chrome is signed in to a different Google Account.");
        const stats = await scan(gmail, store, me, () => {}, last.date - 2 * 86400), accounts = await loadAccounts(store);
        const changed = s => accounts.filter(a => a.status === s && before.get(a.service) !== s).map(a => a.name);
        const found = {registered: changed("registered"), deleted: changed("deleted"), check: changed("check")}, date = Math.floor(Date.now() / 1000);
        await store.add("scans", {date, read: stats.read, matched: stats.matched, daily: true, ...found});
        await saveSites(accounts, me);
        const old = (await store.meta("news")) ?? {}, join = k => [...new Set([...(old[k] ?? []), ...found[k]])];
        const news = {registered: join("registered"), deleted: join("deleted"), check: join("check")};
        await store.meta("news", news);
        return new Set(Object.values(news).flat()).size;
      } catch (e) {
        const old = (await store.meta("news")) ?? {};
        await store.meta("news", {...old, error: e.message});
        return new Set([...(old.registered ?? []), ...(old.deleted ?? []), ...(old.check ?? [])]).size; // keep unseen news on the icon
      }
    } finally { store.db.close(); }
  });
}
