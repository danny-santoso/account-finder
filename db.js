// Storage inside this browser (IndexedDB). Nothing here is synced or sent.
const ask = req => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });

export class Store {
  static async open(name = "account-finder") {
    const req = indexedDB.open(name, 7);
    req.onupgradeneeded = () => {
      const db = req.result, make = (t, o) => db.objectStoreNames.contains(t) || db.createObjectStore(t, o); // keeps results from older versions
      make("mail", {keyPath: "id"});
      for (const t of ["labels", "marks", "scans", "linked"]) make(t, {keyPath: "key", autoIncrement: true});
      make("letters", {keyPath: "id"}); // newsletters: sender, date and unsubscribe link
      make("meta");
      for (const t of ["extra", "cats", "answers"]) if (db.objectStoreNames.contains(t)) db.deleteObjectStore(t); // erase what the removed Categories feature stored
      if (db.objectStoreNames.contains("logins")) db.deleteObjectStore("logins"); // erase logins imported by versions before 1.8
    };
    const s = new Store();
    s.db = await ask(req);
    s.name = name;
    s.mail = new Map((await s.all("mail")).map(m => [m.id, m]));
    return s;
  }
  tx(table, mode = "readonly") { return this.db.transaction(table, mode).objectStore(table); }
  all(table) { return ask(this.tx(table).getAll()); }
  add(table, value) { return ask(this.tx(table, "readwrite").put(value)); }
  remove(table, key) { return ask(this.tx(table, "readwrite").delete(key)); }
  meta(key, value) { return value === undefined ? ask(this.tx("meta").get(key)) : ask(this.tx("meta", "readwrite").put(value, key)); }
  /** Swap everything in a table in one step. */
  replace(table, list) {
    return new Promise((ok, no) => {
      const t = this.db.transaction(table, "readwrite"), s = t.objectStore(table);
      s.clear();
      for (const x of list) s.put(x);
      t.oncomplete = ok;
      t.onerror = t.onabort = () => no(t.error);
    });
  }
  has(id) { return this.mail.has(id); }
  put(records) {
    return new Promise((ok, no) => {
      const t = this.db.transaction("mail", "readwrite");
      for (const r of records) t.objectStore("mail").put(r);
      t.oncomplete = () => { for (const r of records) this.mail.set(r.id, r); ok(); };
      t.onerror = t.onabort = () => no(t.error);
    });
  }
  async clear() {
    const tables = [...this.db.objectStoreNames], t = this.db.transaction(tables, "readwrite");
    for (const n of tables) t.objectStore(n).clear();
    await new Promise((ok, no) => { t.oncomplete = ok; t.onerror = () => no(t.error); });
    this.mail.clear();
  }
}
