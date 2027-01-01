// Run with: node --test
import assert from "node:assert/strict";
import test from "node:test";
import {buildAccounts} from "../accounts.js";
import {applyRules, assess, parseFrom, sameEmail, serviceOf, welcomesElsewhere} from "../detector.js";
import {findCategory, Gmail, scan, toRecord} from "../gmail.js";
import {CategoryModel, matches, parseWords, searchFor, sortCategory, suggestSenders, templateFor} from "../categories.js";
import {reminder, siteList, syncHelper} from "../helper.js";
import {fetchLinked} from "../autolinked.js";
import {isLinkedPage, pasted, toLinked} from "../linked.js";
import {makePassword, newVault, openVault, seal, unseal, wrapKey} from "../crypt.js";
import {address, weakness} from "../vault.js";
import {Model} from "../model.js";
import {HELDOUT} from "./heldout.js";

const CASES = {
  deleted: ["Your account has been deleted", "Your Fernway account was permanently closed", "Account deleted", "Your account at Kitebox has been deleted", "We've deleted your account", "Account deletion confirmation", "Your account deletion request has been completed", "Akun Anda telah dihapus", "Penghapusan akun berhasil"],
  closing: ["Your account will be deleted in 30 days", "Request to delete your account", "Confirm account deletion", "Account deletion confirmation code", "Your account has been scheduled for deletion", "Your account has been deactivated", "Permintaan penghapusan akun"],
  reset: ["Reset your password", "Reset your Kitebox password", "Forgot your password?", "Atur ulang kata sandi kamu", "Recover your account"],
  changed: ["Your password has been changed", "Your password was reset", "Password reset successful", "Kata sandi berhasil diubah"],
  registered: ["Welcome to Kitebox!", "Welcome, Danny", "Thanks for signing up", "Your account has been created", "Selamat datang di Pasarloka", "Akun kamu berhasil dibuat"],
  verify: ["Verify your email address", "Please confirm your email", "Complete your registration", "Verifikasi email kamu"],
  signin: ["New sign-in to your account", "123456 is your verification code", "Security alert", "Kode OTP Anda"],
  other: ["Weekly deals", "Re: Your account has been deleted", "How to delete your account", "Welcome to the team", "Your listing was removed", "Your account recovery phone was deleted", "Webinar registration successful", "What happens if your account is closed", "Your account statement is ready", ""],
};
const DAY = 86400, ev = (...l) => l.map(([kind, d, role = "mail"]) => ({kind, date: d * DAY, role, source: "email"}));

test("wording rules", () => { for (const [k, l] of Object.entries(CASES)) for (const s of l) assert.equal(applyRules(s), k, s); });

test("status follows the newest reliable email", () => {
  for (const [want, events] of [
    ["registered", ev(["registered", 1])],
    ["deleted", ev(["deleted", 9], ["registered", 1])],
    ["deleted", ev(["registered", 1], ["deleted", 9], ["signin", 9.001])],
    ["registered", ev(["registered", 1], ["deleted", 9], ["registered", 20])],
    ["deleted", ev(["registered", 1], ["deleted", 9], ["registered", 20], ["deleted", 30])],
    ["check", ev(["registered", 1], ["deleted", 9], ["reset", 20])],
    ["check", ev(["registered", 1], ["closing", 9])],
    ["registered", ev(["registered", 1], ["deleted", 9, "junk"])],
    ["check", ev(["deleted", 9, "junk"])],
    ["check", ev(["registered", 1], ["maybe_deleted", 9])],
  ]) assert.equal(assess(events).status, want, JSON.stringify(events));
});

test("senders", () => {
  assert.deepEqual(serviceOf("no-reply@mail.shop.co.id"), {service: "shop.co.id", name: "Shop"});
  assert.equal(serviceOf("friend@gmail.com"), null);
  assert.deepEqual(parseFrom('"Kite, Inc" <Hi@Kite.io>'), {display: "Kite, Inc", address: "hi@kite.io"});
});

test("model: never calls unrelated mail a deletion, and beats the rules on new wording", () => {
  const m = new Model(); let rules = 0, both = 0;
  for (const [k, l] of Object.entries(HELDOUT)) for (const s of l) {
    const a = m.classify(s, "b.com", "Brandname").kind;
    if (k !== "deleted") assert.notEqual(a, "deleted", s);
    rules += applyRules(s) === k; both += a === k;
  }
  assert.ok(both > rules, `${both} vs ${rules}`);
});

test("model learns from one answer and applies it to another company", () => {
  const m = new Model(), before = m.classify("So long, and take care", "b.com", "B").kind;
  assert.notEqual(before, "deleted");
  m.train([{service: "a.com", name: "A", subject: "So long, and take care", kind: "deleted"}]);
  assert.equal(m.classify("So long, and take care", "a.com", "A").by, "you");
  assert.equal(m.classify("So long and take care, Danny", "b.com", "B").kind, "deleted");
  assert.equal(m.classify("Your order has shipped", "b.com", "B").kind, "other");
  assert.equal(m.classify("Welcome to B", "b.com", "B").kind, "registered");
});

test("a correction beats a wrong rule", () => {
  const m = new Model(), s = "Welcome to the May issue";
  assert.equal(m.classify(s, "a.com", "A").kind, "registered");
  m.train([{service: "a.com", name: "A", subject: s, kind: "other"}]);
  assert.equal(m.classify(s, "a.com", "A").kind, "other");
});

test("a course welcome is not a sign-up and never reopens a deleted account", () => {
  for (const [s, site, name] of [["Welcome to Udemy", "udemy.com", "Udemy"], ["Welcome to Udemy, Danny!", "udemy.com", "Udemy"], ["Welcome to the Udemy community", "udemy.com", "Udemy"], ["Welcome to Kite", "getkite.io", "Getkite"],
    ["Welcome to your new account", "a.com", "A"], ["Thanks for joining us", "a.com", "A"], ["Welcome to our community", "a.com", "A"], ["Thanks for joining", "a.com", "A"], ["Welcome to Amazon Web Services", "aws.amazon.com", "Aws"],
    ["Welcome to Booking.com", "booking.com", "Booking"], ["Your account has been created. Welcome to Python Basics", "udemy.com", "Udemy"], ["Selamat datang di Pasarloka", "pasarloka.co.id", "Pasarloka"]]) assert.ok(!welcomesElsewhere(s, site, name), s);
  for (const s of ["Welcome to The Complete Python Bootcamp", "Welcome to the course!", "Welcome to your new course: React", "Thanks for joining The Web Developer Bootcamp", "Welcome to Python Basics on Udemy", "Get started with your new course", "Selamat datang di Kelas Python"]) assert.ok(welcomesElsewhere(s, "udemy.com", "Udemy"), s);
  const run = (list, learned = []) => { const m = new Model(); m.train(learned); return buildAccounts(list.map(([subject, d], i) => ({id: "" + i, service: "udemy.com", name: "Udemy", subject, date: d * DAY, role: "mail"})), m, [])[0]; };
  const signUps = a => a.events.filter(e => e.kind === "registered").length, A = "Welcome to Python Basics", B = "Welcome to Docker Mastery", GONE = "Your account has been deleted";
  let a = run([["Welcome to Udemy", 1], [A, 5], [B, 9]]);
  assert.deepEqual([a.status, a.sure, signUps(a)], ["registered", true, 1]);
  a = run([[A, 5], [B, 9]]);
  assert.deepEqual([a.status, a.sure, signUps(a)], ["registered", false, 1]);
  a = run([["Welcome to Udemy", 1], [GONE, 5], [A, 9]]);
  assert.deepEqual([a.status, signUps(a)], ["deleted", 1]);
  assert.equal(run([[GONE, 5], [A, 9]]).status, "deleted");
  assert.equal(run([[GONE, 5], ["Welcome to Udemy", 9]]).status, "registered");
  assert.equal(run([["Welcome to Udemy", 1], ["Your account will be deleted", 5], [A, 9]]).status, "check");
  assert.equal(run([[GONE, 5], [A, 9]], [{service: "udemy.com", name: "Udemy", subject: A, kind: "registered"}]).status, "registered"); // the user's own label wins
});

test("single sign-on notices belong to the app, and Apple's hidden senders are decoded", () => {
  const G = (id, app, date, role = "mail") => ({id, service: "google.com", name: "Google", subject: "You shared some Google Account data with " + app, date, role});
  const mail = [G("1", "Kitebox Inc.", 10), G("2", "Lantern Fish", 10), G("3", "loka.co.id", 10), G("4", "Fakeapp", 10, "junk"), G("5", "Fern", 9 * DAY),
    {id: "6", service: "kitebox.io", name: "Kitebox", subject: "Weekly deals", date: 20, role: "mail"},
    {id: "7", service: "fern.com", name: "Fern", subject: "Your account has been deleted", date: 20 * DAY, role: "mail"}];
  const by = Object.fromEntries(buildAccounts(mail, new Model(), [{service: "app:kitebox", kind: "ignored"}]).map(a => [a.service, a]));
  assert.deepEqual(Object.keys(by).sort(), ["app:fakeapp", "app:lanternfish", "fern.com", "kitebox.io", "loka.co.id"]);
  assert.equal(by["kitebox.io"].status, "ignored"); // a mark follows the app when its website is found
  assert.equal(by["app:lanternfish"].status, "registered");
  assert.equal(by["app:lanternfish"].sure, true);
  assert.equal(by["app:fakeapp"].status, "check");
  assert.equal(by["fern.com"].status, "deleted");
  assert.equal(serviceOf("noreply_at_mail_kitebox_io_x7k2p@privaterelay.appleid.com", "Kitebox").service, "kitebox.io");
  assert.equal(serviceOf("hi_at_kite-box_io_x7@private.icloud.com").service, "kite-box.io");
});

test("the same Gmail address can be written in different ways", () => {
  assert.ok(sameEmail("Me.X+shop@gmail.com", "mex@googlemail.com")); assert.ok(!sameEmail("me.x@corp.com", "mex@corp.com")); assert.ok(!sameEmail("me", "me"));
});

test("people are not stored, and a body mention asks for review", () => {
  const msg = (from, subject, labelIds = ["INBOX"]) => ({id: "1", internalDate: "1700000000000", labelIds, payload: {headers: [{name: "From", value: from}, {name: "Subject", value: subject}]}});
  assert.deepEqual(toRecord(msg("Bob <bob@friendco.com>", "Lunch on Friday?"), "me@x.com"), {id: "1", skip: 1});
  assert.equal(toRecord(msg("Kite <hi@kite.io>", "Your account has been deleted"), "me@x.com").service, "kite.io");
  assert.equal(toRecord(msg("A <no-reply@a.com>", "Hi", ["SPAM"]), "me@x.com").role, "junk");
  const mail = [{id: "1", service: "a.com", name: "A", subject: "Welcome to A", date: 1, role: "mail"}, {id: "2", service: "a.com", name: "A", subject: "Some news", date: 9e5, role: "mail", body: 1}];
  assert.equal(buildAccounts(mail, new Model(), [])[0].status, "check");
  assert.equal(buildAccounts(mail, new Model(), [{service: "a.com", kind: "deleted", date: 1e6}])[0].status, "deleted");
});

test("scan follows every page, survives rate limits and expired tokens, and resumes", async () => {
  const ids = Array.from({length: 1234}, (_, i) => "m" + i), calls = {get: 0, dropped: 0, pages: 0}, real = globalThis.fetch;
  let hiccup = 0;
  globalThis.fetch = async (url, o) => {
    const u = new URL(url), ok = b => new Response(JSON.stringify(b));
    hiccup++;
    if (hiccup === 3) return new Response(JSON.stringify({error: {errors: [{reason: "rateLimitExceeded"}]}}), {status: 403});
    if (hiccup === 5) return new Response("{}", {status: 429});
    if (o.headers.Authorization === "Bearer old") return new Response("{}", {status: 401});
    if (u.pathname.endsWith("/messages")) {
      assert.equal(u.searchParams.get("includeSpamTrash"), "true");
      if (!u.searchParams.get("q").includes("kata sandi")) return ok({});
      calls.pages++;
      const at = Number(u.searchParams.get("pageToken") ?? 0), n = Number(u.searchParams.get("maxResults"));
      return ok({messages: ids.slice(at, at + n).map(id => ({id})), ...(at + n < ids.length && {nextPageToken: String(at + n)})});
    }
    calls.get++;
    assert.equal(u.searchParams.get("format"), "metadata");
    const id = u.pathname.split("/").at(-1);
    if (id === "m7") return new Response("{}", {status: 404});
    return ok({id, internalDate: "1700000000000", labelIds: ["INBOX"], payload: {headers: [{name: "From", value: "K <no-reply@k.io>"}, {name: "Subject", value: "Reset your password"}]}});
  };
  let token = "old";
  const map = new Map(), store = {has: id => map.has(id), get: id => map.get(id), put: async l => l.forEach(r => map.set(r.id, r))};
  const make = () => new Gmail({token: async () => token, drop: async () => { calls.dropped++; token = "new"; }}, {unitsPerMinute: 1e9, retryMs: 1});
  const g = make();
  await assert.rejects(scan(g, store, "me@x.com", p => { if (p.done === 300) g.stopped = true; }), /paused/);
  const partial = map.size;
  assert.ok(partial >= 300 && partial < 400, String(partial));
  const r = await scan(make(), store, "me@x.com", () => {});
  assert.equal(map.size, 1234);
  assert.equal(r.read, 1234 - partial);
  assert.equal(calls.pages, 6); // three pages per run
  assert.equal(calls.dropped, 1);
  globalThis.fetch = real;
});

test("categories: search text cannot break out of its quotes", () => {
  assert.deepEqual(parseWords('Flight, "boarding pass"), flight, from:Kite.io, from:a b, x'), ["flight", "boarding pass", "from:kite.io"]);
  assert.equal(searchFor(["flight", "boarding pass", "from:kite.io"]), '{subject:"flight" subject:"boarding pass" from:kite.io}');
  assert.equal(templateFor("my flights").name, "Flights");
});

test("categories: learns from answers, per category", () => {
  const c = {key: "k", name: "Climbing", words: ["climbing", "gym"], template: null, ids: []};
  const m = (id, service, subject, role = "mail") => ({id, service, name: service, subject, date: Number(id), role});
  const mail = [m("1", "wall.com", "Your climbing session is booked"), m("2", "spam.top", "Climbing gym invoice", "junk"), m("3", "shop.com", "Climbing shoes sale 20% off"), m("4", "shop.com", "Climbing ropes sale 30% off"), m("5", "wall.com", "Your climbing pass expires")];
  assert.deepEqual(sortCategory(c, mail, []).inside.map(x => x.id), ["5", "4", "3", "1"]); // untaught: every match except spam
  const no = [{cat: "k", id: "3", ...mail[2], yes: false}];
  assert.deepEqual(sortCategory(c, mail, no).inside.map(x => x.id), ["5", "1"]); // one answer removes its twin
  assert.equal(sortCategory({...c, key: "other"}, mail, no).inside.length, 4);
  assert.deepEqual(suggestSenders(c, [...no, {cat: "k", id: "1", ...mail[0], yes: true}]), ["wall.com"]);
});

test("categories: stored mail is not fetched again, and people are included", async () => {
  const real = globalThis.fetch; let gets = 0;
  globalThis.fetch = async url => { const u = new URL(url), ok = b => new Response(JSON.stringify(b));
    if (u.pathname.endsWith("/messages")) return ok(u.searchParams.get("pageToken") ? {messages: [{id: "c"}]} : {messages: [{id: "a"}, {id: "b"}], nextPageToken: "2"});
    gets++; return ok({id: u.pathname.split("/").at(-1), internalDate: "1700000000000", labelIds: [], payload: {headers: [{name: "From", value: "Maya <maya@gmail.com>"}, {name: "Subject", value: "Fwd: flight"}]}}); };
  const saved = [];
  const r = await findCategory(new Gmail({token: async () => "t"}, {unitsPerMinute: 1e9}), "q", id => id === "a", async l => saved.push(...l), () => {});
  globalThis.fetch = real;
  assert.deepEqual(r.ids, ["a", "b", "c"]); assert.equal(gets, 2); assert.equal(saved[0].name, "Maya");
});

test("linked apps: names are cleaned, merged with known sites, and never reopen a deleted account", () => {
  const linked = toLinked(["Sign in with Google", "Kitebox", "Kitebox", "Fern Inc.", "newsite.co.id", "Lantern Fish", "Kitebox has access to your Google Account", "Learn more", "x"]);
  assert.deepEqual(linked.map(l => l.name), ["Kitebox", "Fern Inc.", "newsite.co.id", "Lantern Fish"]);
  assert.deepEqual(pasted("Linked apps\nKitebox\n\n  Lantern Fish \nPrivacy\nTerms").map(l => l.name), ["Kitebox", "Lantern Fish"]);
  assert.deepEqual(pasted("Kitebox, Lantern Fish").map(l => l.name), ["Kitebox", "Lantern Fish"]); assert.deepEqual(pasted(" "), []);
  const mail = [{id: "1", service: "kitebox.io", name: "Kitebox", subject: "Weekly deals", date: 9, role: "mail"}, {id: "2", service: "fern.com", name: "Fern", subject: "Your account has been deleted", date: 9, role: "mail"}];
  const by = Object.fromEntries(buildAccounts(mail, new Model(), [], [{name: "Kitebox"}, {name: "Fern Inc."}, {name: "newsite.co.id"}, {name: "Lantern Fish"}]).map(a => [a.service, a]));
  assert.deepEqual(Object.keys(by).sort(), ["app:lanternfish", "fern.com", "kitebox.io", "newsite.co.id"]);
  assert.equal(by["kitebox.io"].status, "registered"); assert.equal(by["fern.com"].status, "deleted"); assert.match(by["fern.com"].reason, /still linked/);
  assert.equal(by["app:lanternfish"].sure, false);
  assert.ok(isLinkedPage(new URL("https://myaccount.google.com/u/1/linkedapps?x=1"))); assert.ok(!isLinkedPage(new URL("https://myaccount.google.com.evil.com/linkedapps"))); assert.ok(!isLinkedPage(new URL("https://myaccount.google.com/security")));
});

test("automatic reading saves only a settled list from the connected account, and always closes its tab", async () => {
  const run = async ({allowed = true, url = "https://myaccount.google.com/linkedapps", pages}) => {
    const log = {opened: [], closed: []}; let n = 0;
    globalThis.chrome = {permissions: {contains: async () => allowed},
      tabs: {create: async o => { log.opened.push(o); return {id: 5}; }, get: async () => ({status: "complete", url}), remove: async id => { log.closed.push(id); }},
      scripting: {executeScript: async ({func}) => func.name === "readLinkedApps" ? [{result: pages[Math.min(n++, pages.length - 1)]}] : []}};
    try { log.names = (await fetchLinked("me.x@gmail.com", {pause: 0, tries: 8})).map(l => l.name); } catch (e) { log.error = e.message; } finally { delete globalThis.chrome; }
    return log;
  };
  const page = (sure, email = "mex@gmail.com") => ({sure, names: [...sure, "Some button"], email});
  let r = await run({pages: [page([]), page(["Notion"]), page(["Notion", "Zoom"])]});
  assert.deepEqual(r.names, ["Notion", "Zoom"]); assert.deepEqual(r.closed, [5]); assert.equal(r.opened[0].active, false);
  for (const [o, why] of [[{pages: [page(["Notion"], "work@corp.com")]}, /opened as work@corp\.com/], [{pages: [page(["Notion"], null)]}, /which account/], [{pages: [page([])]}, /No app names/], [{url: null, pages: []}, /did not open/], [{url: "https://accounts.google.com/signin", pages: []}, /Sign in/]]) {
    r = await run(o); assert.equal(r.names, undefined); assert.match(r.error, why); assert.deepEqual(r.closed, [5]);
  }
  r = await run({allowed: false, pages: []}); assert.match(r.error, /permission/); assert.deepEqual(r.opened, []);
});

test("the website script is registered once when the full view and the background ask together", async () => {
  const tick = () => new Promise(ok => setTimeout(ok, 1)); let scripts = [], allowed = true, calls = 0;
  const had = Object.getOwnPropertyDescriptor(globalThis, "navigator"); let queue = Promise.resolve();
  Object.defineProperty(globalThis, "navigator", {configurable: true, value: {locks: {request: (name, run) => queue = queue.then(run)}}}); // Node may have no locks
  globalThis.chrome = {permissions: {contains: async () => allowed}, scripting: {
    getRegisteredContentScripts: async () => { const now = [...scripts]; await tick(); return now; },
    registerContentScripts: async ([s]) => { calls++; if (scripts.length) throw new Error("Duplicate script ID"); scripts = [s]; },
    unregisterContentScripts: async () => { calls++; if (!scripts.length) throw new Error("Nonexistent script ID"); scripts = []; }}};
  try {
    assert.deepEqual(await Promise.all([syncHelper(), syncHelper()]), [true, true]); assert.equal(calls, 1);
    allowed = false;
    assert.deepEqual(await Promise.all([syncHelper(), syncHelper()]), [false, false]); assert.equal(calls, 2);
  } finally { delete globalThis.chrome; if (had) Object.defineProperty(globalThis, "navigator", had); else delete globalThis.navigator; }
});

test("reminders: say how you signed in, and skip apps without a website", () => {
  const G = (id, app) => ({id, service: "google.com", name: "Google", subject: "You shared some Google Account data with " + app, date: 1e9, role: "mail"});
  const mail = [G("1", "kite.io"), G("2", "Lanternfish"), {id: "3", service: "fern.com", name: "Fern", subject: "Your account has been deleted", date: 1e9, role: "mail"}, {id: "4", service: "news.com", name: "News", subject: "Deals", date: 1e9, role: "mail"}];
  const s = siteList(buildAccounts(mail, new Model(), [], [{name: "shop.com"}]));
  assert.deepEqual(Object.keys(s).sort(), ["fern.com", "kite.io", "shop.com"]);
  assert.match(reminder(s["kite.io"], "login").text, /signed in with Google/);
  assert.equal(reminder(s["shop.com"], "signup").title, "You already have an account here"); assert.match(reminder(s["shop.com"], "login").text, /try Sign in with Google/);
  assert.equal(reminder(s["fern.com"], "login").title, "You deleted your account here");
  const named = buildAccounts(mail, new Model(), [], [], {"app:lanternfish": "lanternfish.app"}).map(a => a.service);
  assert.ok(named.includes("lanternfish.app") && !named.includes("app:lanternfish"));
});

test("vault: only the right master password opens it, and nothing readable is stored", async () => {
  const v = await newVault("four random words here"), login = {id: "1", host: "kite.io", url: "https://kite.io/login", username: "me@gmail.com", password: "S3CRET-pass"};
  assert.equal(await openVault(v.head, "four random words herE"), null);
  const raw = await openVault(v.head, "four random words here"), a = await seal(raw, login), b = await seal(raw, login);
  assert.deepEqual(await unseal(raw, a), login);
  assert.notEqual(a.data, b.data); // a fresh nonce every time
  assert.doesNotMatch(JSON.stringify([v.head, a]), /S3CRET|gmail|random/);
  await assert.rejects(unseal(raw, {...a, host: "evil.com"})); // cannot be moved to another site
  await assert.rejects(unseal(raw, {...a, data: "A" + a.data.slice(1, -4) + "AAAA"}));
  await assert.rejects(openVault({...v.head, rounds: 1}, "x"));
  const next = await wrapKey(raw, "another good phrase"); // changing the master password keeps the logins
  assert.equal(await openVault(next, "four random words here"), null);
  assert.deepEqual(await unseal(await openVault(next, "another good phrase"), a), login);
});

test("vault: addresses and password rules", () => {
  assert.deepEqual(address("www.Kite.io/login?next=1"), {host: "kite.io", url: "https://www.kite.io/login"});
  assert.equal(address("http://kite.io"), null); assert.equal(address("javascript:alert(1)"), null); assert.equal(address("nonsense"), null);
  assert.ok(weakness("short")); assert.ok(weakness("password12345")); assert.equal(weakness("four random words here"), "");
  const p = makePassword(); assert.equal(p.length, 20); assert.match(p, /[A-Z]/); assert.match(p, /[a-z]/); assert.match(p, /\d/); assert.notEqual(p, makePassword());
});

test("logins: another email is hidden, a plain username is not", async () => {
  const {isMine} = await import("../vault.js");
  assert.ok(isMine("Me.X@gmail.com", "mex@gmail.com")); assert.ok(isMine("mex", "mex@gmail.com")); assert.ok(isMine("me@corp.com", null));
  assert.ok(!isMine("me@corp.com", "mex@gmail.com"));
});
test("sign-in: only a matching, approved answer is accepted", async () => {
  const {readAnswer} = await import("../auth.js"), scope = "https://www.googleapis.com/auth/gmail.readonly";
  const back = o => "https://x.chromiumapp.org/#" + new URLSearchParams({state: "s", access_token: "t", expires_in: "3600", scope, ...o});
  assert.deepEqual(readAnswer(back(), "s", 0), {token: "t", until: 3540000});
  assert.throws(() => readAnswer(back({state: "other"}), "s"), /did not match/);
  assert.throws(() => readAnswer(back({scope: "openid"}), "s"), /not ticked/);
  assert.throws(() => readAnswer(back({expires_in: ""}), "s"), /did not give/);
  assert.throws(() => readAnswer("https://x.chromiumapp.org/#state=s&error=access_denied", "s"), /not approved/);
});
test("sign-in: renews quietly, and opens a window only when asked", async () => {
  const {auth} = await import("../auth.js"), area = d => ({get: async k => ({[k]: d[k]}), set: async o => { Object.assign(d, o); }, remove: async k => { delete d[k]; }});
  const local = {}, session = {}, seen = []; let quiet = true, n = 0;
  globalThis.chrome = {runtime: {getManifest: () => ({oauth2: {client_id: "id"}})}, storage: {local: area(local), session: area(session)}, identity: {
    getRedirectURL: () => "https://x.chromiumapp.org/",
    launchWebAuthFlow: async ({url, interactive}) => {
      const p = new URL(url).searchParams; seen.push([interactive, p.get("prompt"), p.get("login_hint")]);
      return p.get("redirect_uri") + "#" + new URLSearchParams(interactive || quiet ? {state: p.get("state"), access_token: "t" + ++n, expires_in: 3600, scope: p.get("scope")} : {state: p.get("state"), error: "interaction_required"});
    }}};
  try {
    await assert.rejects(auth.token(), /expired/); assert.equal(seen.length, 0);
    assert.equal(await auth.token(true), "t1"); assert.equal(await auth.token(), "t1");
    local.me = "me@gmail.com"; await auth.drop("old"); assert.equal(await auth.token(), "t1");
    await auth.drop("t1"); assert.deepEqual(await Promise.all([auth.token(), auth.token()]), ["t2", "t2"]);
    session.access.until = 0; quiet = false;
    await assert.rejects(auth.token(), /expired/); assert.equal(await auth.token(true), "t3");
    assert.deepEqual(seen, [[true, "select_account", null], [false, "none", "me@gmail.com"], [false, "none", "me@gmail.com"], [false, "none", "me@gmail.com"], [true, null, "me@gmail.com"]]);
  } finally { delete globalThis.chrome; }
});
