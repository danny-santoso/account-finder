import {buildAccounts} from "./accounts.js";
import {auth, needsSetup} from "./auth.js";
import {parseWords, searchFor, sortCategory, suggestSenders, templateFor, TEMPLATES} from "./categories.js";
import {Store} from "./db.js";
import {CATEGORY_LIMIT, findCategory, Gmail, scan} from "./gmail.js";
import {helperOn, ORIGINS, saveSites, setDaily, settings, syncHelper} from "./helper.js";
import {fetchLinked, LINKED_ORIGINS} from "./autolinked.js";
import {LINKED_PAGE, pasted} from "./linked.js";

import {siteOf, tidy} from "./detector.js";
import {isOpen, loginsFor, onVault, openForm, passwordsView, refresh as refreshVault} from "./passwords.js";
import {KINDS, Model, normalise} from "./model.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const KIND = {registered: "Registered", verify: "Verification", signin: "Sign-in", reset: "Password reset", changed: "Password changed",
  closing: "Deletion pending", deleted: "Deleted", unsure: "Not sure", other: "Not about an account"};
const STATUS = {registered: "Registered", check: "Needs checking", deleted: "Deleted", mail: "No account found", ignored: "Hidden"};
const TABS = [
  ["registered", "Registered", "Accounts that look open today. Deleted ones are not listed here."],
  ["check", "Needs checking", "The emails disagree or can't be trusted. Open one and mark what is true."],
  ["resets", "Password resets", "Every account with a “forgot password” email, most recent first."],
  ["deleted", "Deleted", "Accounts with a deletion confirmation and no use since."],
  ["teach", "Unsure", "Tell the app what these are. It learns from each answer and applies it to similar emails."],
  ["mail", "No account", "These senders matched the search, but nothing shows you have an account."],
  ["clean", "Clean up", "Accounts with no email for a year or more, oldest first, and deleted ones still linked to Google. Quiet doesn't always mean unused, so check before you delete."],
  ["cats", "Categories", "Collect any kind of email, such as flight check-ins. Correct it and it learns what belongs."],
  ["vault", "Passwords", ""],
  ["history", "History", ""], ["scans", "Data", ""]];

const SETUP = needsSetup();

let linkedRun = null, store, me = null, labels = [], marks = [], scans = [], linked = [], websites = null, prefs = {}, accounts = [], cats = [], answers = [], extra = new Map();
let cat = null, form = null, dropping = false;
const model = new Model();
let tab = "registered", open = null, histKind = "all", histMax = 200, job = null, gmail = null, said = null, forgetting = false;

const day = t => new Date(t * 1000).toLocaleDateString(undefined, {day: "numeric", month: "short", year: "numeric"});
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? "" : "s"}`;
const compute = () => { accounts = buildAccounts(store.mail.values(), model, marks, linked, websites); saveSites(accounts, me); };
const statuses = () => new Map(accounts.map(a => [a.service, a.status]));

async function load() {
  [labels, marks, scans, linked, cats, answers, me] = await Promise.all([store.all("labels"), store.all("marks"), store.all("scans"), store.all("linked"), store.all("cats"), store.all("answers"), store.meta("me")]);
  websites = await store.meta("websites"); linkedRun = await store.meta("linkedRun") ?? null;
  prefs = {...await settings(), helper: await helperOn()};
  extra = new Map((await store.all("extra")).map(m => [m.id, m]));
  cat = cats[0]?.key ?? null; form = null;
  scans.reverse();
  model.train(labels);
  compute();
  await refreshVault(); // after compute, which stores the connected email
  draw();
}

// ---------- Learning ----------
const labelKey = e => e.service + "|" + normalise(e.subject, e.name);

/** Label emails, retrain, and report what else changed. */
async function teach(emails, kind) {
  const before = new Map(accounts.flatMap(a => a.events.filter(e => e.id).map(e => [e.id, e.kind]))), keys = emails.map(labelKey);
  for (const e of emails) await store.add("labels", {key: labelKey(e), service: e.service, name: e.name, subject: e.subject, kind});
  labels = await store.all("labels");
  model.train(labels);
  compute();
  const also = accounts.flatMap(a => a.events).filter(e => e.id && before.get(e.id) !== e.kind && !keys.includes(labelKey(e))).length;
  said = {text: `Saved as “${KIND[kind]}”.` + (also ? ` ${plural(also, "similar email")} changed too.` : ""), undo: keys};
}
async function unteach(keys) {
  for (const k of keys) await store.remove("labels", k);
  labels = await store.all("labels"); model.train(labels); compute(); said = {text: "Undone."};
}
async function mark(service, kind) {
  const a = accounts.find(x => x.service === service);
  for (const m of marks.filter(m => m.service === service && (kind === "auto" || m.kind === "ignored"))) await store.remove("marks", m.key);
  if (kind !== "auto") {
    await store.add("marks", {service, kind, date: Math.floor(Date.now() / 1000)});
    // The mark also answers a doubt the model had, so learn from that email.
    const lesson = a.unsure.filter(e => e.guess === kind);
    if (lesson.length) await teach(lesson, kind);
  }
  marks = await store.all("marks");
  compute();
}

// ---------- Scanning ----------
async function connect() {
  const token = await auth.token(true);
  gmail = new Gmail(auth);
  const email = (await gmail.profile()).emailAddress.toLowerCase();
  if (me && me !== email) {
    await auth.drop(token); // so the next try can pick another account
    throw new Error(`This browser holds results for ${me}, but you signed in as ${email}. Scan again and pick ${me}, or delete the results under “Data” first.`);
  }
  await store.meta("me", me = email);
  await chrome.storage.local.set({me}); await refreshVault(); // logins for other emails are hidden
}

// ---------- Categories ----------
const stored = id => { const m = store.mail.get(id); return m && !m.skip ? m : extra.get(id); };
const sorted = c => sortCategory(c, c.ids.map(stored).filter(Boolean), answers);
const saveCats = async () => { cats = await store.all("cats"); };

async function fillCategory(c) {
  const {ids, error} = await findCategory(gmail, searchFor(c.words), stored,
    async list => { for (const m of list) { await store.add("extra", m); extra.set(m.id, m); } },
    p => { job = {running: true, pages: 0, ...p, category: c.name}; showJob(); });
  c.ids = [...new Set([...ids, ...c.ids])]; // keep emails found earlier
  c.full = ids.length >= CATEGORY_LIMIT;
  await store.add("cats", c); await saveCats();
  if (error) throw error;
}
async function searchCategory(c) {
  if (job?.running) { said = {text: "Wait for the current scan to finish."}; return draw(); }
  job = {running: true, step: "signin"}; said = null; showJob(); draw();
  let error = null;
  try { await connect(); await fillCategory(c); } catch (e) { error = e.message; }
  job = {running: false, error}; gmail = null; showJob(); draw();
}
async function saveForm() {
  const name = tidy($("cname").value).slice(0, 40), words = parseWords($("cwords").value || name);
  form = {...form, name, words: $("cwords").value};
  form.error = !name ? "Give the category a name." : !words.length ? "Add at least one word to search for." : cats.some(c => c.key !== form.key && c.name.toLowerCase() === name.toLowerCase()) ? "You already have a category with that name." : "";
  if (form.error) { draw(); $("cname").focus(); return; }
  const old = cats.find(c => c.key === form.key);
  const c = {...(old ?? {key: "c" + Date.now(), ids: []}), name, words, template: old?.template ?? templateFor(name)?.name ?? null};
  await store.add("cats", c); await saveCats();
  cat = c.key; form = null;
  await searchCategory(c);
}
async function answer(id, yes) {
  const c = cats.find(x => x.key === cat), m = stored(id), was = new Set(sorted(c).inside.map(x => x.id));
  await store.add("answers", {key: c.key + "|" + id, cat: c.key, id, subject: m.subject, name: m.name, service: m.service, yes});
  answers = await store.all("answers");
  const now = new Set(sorted(c).inside.map(x => x.id)), moved = c.ids.filter(x => x !== id && was.has(x) !== now.has(x)).length;
  said = {text: `${yes ? "Kept in" : "Removed from"} ${c.name}.${moved ? ` ${plural(moved, "similar email")} moved too.` : ""}`, undoAnswer: c.key + "|" + id};
}
async function dropCategory(key) {
  await store.remove("cats", key);
  for (const a of answers.filter(a => a.cat === key)) await store.remove("answers", a.key);
  await saveCats(); answers = await store.all("answers");
  const used = new Set(cats.flatMap(c => c.ids));
  for (const id of [...extra.keys()]) if (!used.has(id)) { await store.remove("extra", id); extra.delete(id); }
  cat = cats[0]?.key ?? null; dropping = false;
}
function formView() {
  return `<div class="sheet card"><h3>${form.key ? "Edit category" : "New category"}</h3>
    ${form.key ? "" : `<p>Start from an idea, or type your own.</p><div class="chips" style="margin-bottom:16px">${TEMPLATES.filter(t => !cats.some(c => c.name === t.name)).map(t => `<button data-idea="${esc(t.name)}">${esc(t.name)}</button>`).join("")}</div>`}
    <label class="fld" for="cname">Name</label><input class="inp" id="cname" maxlength="40" autocomplete="off" value="${esc(form.name)}">
    <label class="fld" for="cwords">Words to look for in the subject</label><textarea class="inp" id="cwords" rows="3" aria-describedby="chelp">${esc(form.words)}</textarea>
    <p id="chelp">Separate them with commas. Add every language you get this mail in. Use from:site.com for everything from one sender.</p>
    <p class="err" role="alert">${esc(form.error ?? "")}</p>
    <div class="acts"><button class="btn main" data-savecat>${form.key ? "Save and search" : "Create and search"}</button><button class="btn" data-cancelcat>Cancel</button></div></div>`;
}
function mailRow(m, button) {
  return `<li class="ev cat"><time>${day(m.date)}</time><div><strong>${esc(m.name)}</strong></div><div>${subjectOf(m)}<em>${WHERE[m.role]}</em></div>${button}</li>`;
}
function catsView() {
  const chips = cats.length ? `<div class="chips" style="margin-bottom:14px">${cats.map(c => `<button data-cat="${esc(c.key)}" aria-pressed="${!form && c.key === cat}">${esc(c.name)} ${sorted(c).inside.length}</button>`).join("")}<button data-newcat aria-pressed="${!!form && !form.key}">New category</button></div>` : "";
  if (form) return chips + formView();
  const c = cats.find(x => x.key === cat);
  if (!c) return blank("Make your first category", "Name it, for example Flights, and the app searches all your mail for it.", `<button class="btn main" data-newcat>New category</button>`);
  const {inside, outside, ask, taught} = sorted(c), more = suggestSenders(c, answers);
  const keep = (m, yes, text, cls = "") => `<button class="${cls}" data-answer="${esc(m.id)}" data-yes="${yes ? 1 : ""}">${text}</button>`;
  return chips + `<div class="sheet card"><h3>${esc(c.name)}</h3><p>Looks for ${esc(c.words.join(", "))}. ${taught ? `Learned from ${plural(taught, "answer")}.` : "Not taught yet."}${c.full ? ` Showing the newest ${CATEGORY_LIMIT.toLocaleString()} matches.` : ""}</p>
    ${more.length ? `<p>Find more by searching everything from a sender you kept:</p><div class="chips">${more.map(s => `<button data-addsender="${esc(s)}">${esc(s)}</button>`).join("")}</div>` : ""}
    <div class="acts">${dropping ? `<span>Delete this category and what it learned? Your email is not touched.</span><button class="btn" data-dropcat>Delete category</button><button class="btn" data-keepcat>Keep</button>` : `<button class="btn" data-refind>Search again</button><button class="btn" data-editcat>Edit</button><button class="btn" data-askdropcat>Delete</button>`}</div></div>
    ${ask.length ? `<div class="note">Least certain. Your answer here teaches it the most.</div><div class="sheet hist"><ol>${ask.map(m => mailRow(m, `<span class="chips">${keep(m, true, "Belongs")}${keep(m, false, "Doesn't")}</span>`)).join("")}</ol></div>` : ""}
    <div class="note">${plural(inside.length, "email")} in ${esc(c.name)}</div>
    ${inside.length ? `<div class="sheet hist"><ol>${inside.slice(0, histMax).map(m => mailRow(m, `<span class="chips">${keep(m, false, "Remove")}</span>`)).join("")}</ol>${inside.length > histMax ? `<div class="acts"><button class="btn" data-morehist>Show older</button></div>` : ""}</div>` : blank("Nothing matched", "Edit the category and add other words these emails use.")}
    ${outside.length ? `<details class="sheet hist"${inside.length ? "" : " open"}><summary>${plural(outside.length, "email")} matched the words but left out</summary><ol>${outside.slice(0, 200).map(m => mailRow(m, `<span class="chips">${keep(m, true, "Add")}</span>`)).join("")}</ol></details>` : ""}`;
}

/** Read the linked apps by itself. A problem here is shown under Data and never stops a scan. */
async function readLinked() {
  const run = {at: Math.floor(Date.now() / 1000), added: 0, error: null}, known = new Set(linked.map(l => l.key));
  job = {running: true, step: "linked"}; showJob();
  try {
    const list = await fetchLinked(me);
    for (const l of list) if (!known.has(l.key)) { await store.add("linked", l); run.added++; }
    run.found = list.length;
  } catch (e) { run.error = e.message; }
  linked = await store.all("linked"); await store.meta("linkedRun", linkedRun = run);
  return run;
}

/** One scan at a time, counting the daily check. */
const start = () => navigator.locks.request("scan", {ifAvailable: true}, lock => {
  if (lock) return fullScan();
  if (!job?.running) { said = {text: "The daily check is running. Try again in a minute."}; draw(); }
});
async function fullScan() {
  if (job?.running) return;
  job = {running: true, step: "signin"}; said = null; showJob(); draw();
  let error = null, stats = null, before = statuses(), drawn = Date.now();
  try {
    await connect();
    stats = await scan(gmail, store, me, p => {
      job = {running: true, ...p}; showJob();
      if (p.step === "read" && Date.now() - drawn > 15000 && !form && !document.activeElement?.closest("#view")) { drawn = Date.now(); compute(); draw(); }
    });
    for (const c of cats) await fillCategory(c);
    if (prefs.autoLinked) await readLinked();
  } catch (e) { error = e.message; }
  compute();
  if (stats || (error && accounts.length)) {
    const changed = s => accounts.filter(a => a.status === s && before.get(a.service) !== s).map(a => a.name);
    await store.add("scans", {date: Math.floor(Date.now() / 1000), read: stats?.read ?? 0, matched: stats?.matched ?? 0, error, registered: changed("registered"), deleted: changed("deleted"), check: changed("check")});
    scans = (await store.all("scans")).reverse();
  }
  job = {running: false, error}; gmail = null; showJob(); draw();
}
window.addEventListener("beforeunload", e => { if (job?.running) e.preventDefault(); });

function showJob() {
  $("scan").disabled = !!job?.running;
  if (!job || (!job.running && !job.error)) { $("job").innerHTML = ""; return; }
  if (job.error) { $("job").innerHTML = `<div class="job bad">${esc(job.error)}</div>`; return; }
  const left = (job.total - job.done) * 20 / 5400, time = left < 1 ? "Less than a minute left" : `About ${plural(Math.ceil(left), "minute")} left`;
  const text = job.step === "linked" ? "Reading your linked apps from Google. A tab opens in the background and closes by itself."
    : job.step === "signin" ? "Waiting for Google sign-in…"
    : job.step === "search" && job.category ? `Searching for ${esc(job.category)}. ${plural(job.found, "matching email")} so far.`
    : job.step === "search" ? `Searching for ${esc(job.name)}. ${plural(job.found, "matching email")} on ${plural(job.pages, "page")} so far.`
    : `Read ${job.done.toLocaleString()} of ${plural(job.total, "email header")}. ${time}. Keep this tab open.`;
  $("job").innerHTML = `<div class="job">${text}<div class="bar"><i style="width:${job.total ? job.done / job.total * 100 : 3}%"></i></div>${job.step === "read" ? `<div class="acts"><button class="btn" data-pause>Pause</button></div>` : ""}</div>`;
}

// ---------- Drawing ----------
function range() {
  const t = accounts.filter(a => a.status !== "mail").flatMap(a => a.periods.map(p => p[0]).concat(a.first)).filter(Boolean);
  const end = Date.now() / 1000, y = new Date((t.length ? t.reduce((m, x) => Math.min(m, x)) : end) * 1000).getFullYear(), from = new Date(y, 0, 1) / 1000;
  return {from, end, pos: t => Math.max(0, Math.min(100, (t - from) / (end - from) * 100))};
}
function axis(r) {
  const y0 = new Date(r.from * 1000).getFullYear(), y1 = new Date().getFullYear(), step = Math.ceil((y1 - y0 + 1) / 8);
  let out = "";
  for (let y = y0; y <= y1; y += step) { const p = r.pos(new Date(y, 0, 1) / 1000); if (p < 95) out += `<span style="left:${p}%">${y}</span>`; }
  return `<div class="axis" aria-hidden="true"><span></span><div class="line">${out}</div><span></span></div>`;
}
function life(a, r) {
  let h = "";
  for (const [s, e] of a.periods) {
    const L = r.pos(s);
    h += `<i class="seg ${e ? "closed" : a.status === "check" ? "unsure" : ""}" style="left:${L}%;width:${r.pos(e ?? r.end) - L}%"></i>`;
    if (e) h += `<i class="m-end" style="left:${r.pos(e)}%"></i>`;
  }
  for (const e of a.events) if (e.role !== "junk") {
    if (e.kind === "registered") h += `<i class="m-start" style="left:${r.pos(e.date)}%"></i>`;
    if (e.kind === "reset") h += `<i class="m-reset" style="left:${r.pos(e.date)}%"></i>`;
  }
  return `<div class="life" aria-hidden="true">${h}</div>`;
}
const LEGEND = `<div class="legend" aria-hidden="true"><span><span class="life"><i class="m-start"></i></span>Registered</span><span><span class="life"><i class="m-reset"></i></span>Password reset</span><span><span class="life"><i class="m-end"></i></span>Deleted</span></div>`;

function side(a, everywhere) {
  const st = everywhere ? `<span class="st st-${a.status}">${STATUS[a.status]}</span>` : "";
  if (tab === "resets" && !everywhere) return `${plural(a.resets.length, "reset")}<small>Last ${day(a.resets.at(-1))}</small>`;
  if (a.status === "deleted") return `${st}<small>${day(a.deletedOn)}</small>`;
  if (a.status === "check" || a.status === "ignored") return st || `<small>${esc(a.reason)}</small>`;
  if (a.status === "mail") return `${st}<small>${plural(a.n, "email")} checked</small>`;
  return `${st}<small>${a.sure ? "Confirmed" : "Likely"}</small><small>${a.last ? `Last seen ${day(a.last)}` : "No emails found"}</small>`;
}
const gmailLink = (q, text) => `<a href="https://mail.google.com/mail/?authuser=${encodeURIComponent(me ?? "")}#search/${encodeURIComponent(q)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`;
const subjectOf = e => e.id ? gmailLink(`in:anywhere from:${e.sso ? "google.com" : e.service} subject:"${e.subject.replace(/"/g, "")}"`, e.subject || "(no subject)") : esc(e.subject || "(no subject)");
const WHERE = {junk: " in Spam", trash: " in Trash", mail: ""};
const BY = {you: "Labelled by you", rule: "Known wording", model: "Learned guess", unsure: "", none: "", sso: "Signed in with Google"};
function event(e) {
  const note = e.hint ?? (e.source === "you" ? "" : BY[e.by]);
  const what = e.source === "you" ? `<span class="k k-${e.kind}">${KIND[e.kind]}</span>` :
    `<select class="pick k-${e.kind}" data-teach="${esc(e.id)}" aria-label="What is this email?">${e.kind === "unsure" ? `<option selected disabled value="">Not sure</option>` : ""}${KINDS.slice(1).concat("other").map(k => `<option value="${k}"${k === e.kind ? " selected" : ""}>${KIND[k]}</option>`).join("")}</select>`;
  return `<li class="ev"><time>${day(e.date)}</time>${what}<div>${subjectOf(e)}<em>${WHERE[e.role]}</em>${note ? `<span class="by">${esc(note)}</span>` : ""}</div></li>`;
}
function detail(a) {
  const spamOnly = a.n > 0 && a.events.every(e => e.role === "junk"), b = (kind, text) => `<button class="btn" data-mark="${kind}" data-service="${esc(a.service)}">${text}</button>`;
  const named = !a.service.startsWith("app:");
  const links = [named && !spamOnly && `<a href="https://${esc(a.service)}" target="_blank" rel="noopener noreferrer">Open ${esc(a.service)}</a>`, named && gmailLink("in:anywhere from:" + a.service, "See all its emails in Gmail"), a.status === "registered" && `<a href="https://www.google.com/search?q=${encodeURIComponent(`how to delete ${a.name} account`)}" target="_blank" rel="noopener noreferrer">How to delete it</a>`].filter(Boolean).join(" &nbsp; ");
  const newest = [...a.events].reverse(), about = newest.filter(e => e.kind !== "other"), rest = newest.filter(e => e.kind === "other");
  const site = named ? "" : `<label class="fld" for="web">Its website, so reminders and emails can be matched</label><div class="acts" style="margin-top:0"><input class="inp" style="width:260px" id="web" placeholder="example.com" autocomplete="off" spellcheck="false"><button class="btn" data-website="${esc(a.service)}">Save website</button></div>`;
  return `<div class="more"><p>${esc(a.reason)} ${links}</p>${site}<ol>${about.slice(0, 60).map(event).join("")}</ol>
    ${rest.length ? `<details${about.length ? "" : " open"}><summary>${plural(rest.length, "email")} not about an account</summary><ol>${rest.slice(0, 40).map(event).join("")}</ol></details>` : ""}
    <div class="acts">${named && a.status !== "deleted" ? `${loginsFor(a.service).map(l => `<button class="btn main" data-vault="open" data-id="${esc(l.id)}">Open and fill ${esc(l.username)}</button>`).join("") || `<button class="btn main" data-opensite="${esc(a.service)}">Open site</button><button class="btn" data-addlogin="${esc(a.service)}">Save its password</button>`}` : ""}${a.status !== "registered" ? b("registered", "Mark as registered") : ""}${a.status !== "deleted" ? b("deleted", "Mark as deleted") : ""}${a.status !== "ignored" ? b("ignored", "Hide") : ""}${a.marked ? b("auto", "Undo my marks") : ""}</div></div>`;
}
function rows(list, everywhere) {
  const r = range();
  return `<div class="sheet">${axis(r)}${list.map(a => { const o = open === a.service;
    return `<div class="item"><button class="row" data-open="${esc(a.service)}" aria-expanded="${o}"><span class="nm"><strong>${esc(a.name)}</strong><small>${esc([a.service.startsWith("app:") ? "" : a.service, a.via.length ? `signed in with ${a.via.join(" and ")}` : "", a.linked && !a.via.includes("Google") ? "linked to Google" : ""].filter(Boolean).join(", "))}</small></span>${life(a, r)}<span class="side">${side(a, everywhere)}</span></button>${o ? detail(a) : ""}</div>`; }).join("")}</div>`;
}
const blank = (h, p, btn = "") => `<div class="sheet empty"><h2>${h}</h2><p>${p}</p>${btn}</div>`;

/** Unsure emails, one card per distinct wording. */
function doubts() {
  const seen = new Map();
  for (const a of accounts) for (const e of a.unsure) { const k = labelKey(e); if (!seen.has(k)) seen.set(k, {e, a, n: 0}); seen.get(k).n++; }
  return [...seen.values()].sort((x, y) => (y.e.guess === "deleted") - (x.e.guess === "deleted") || y.e.date - x.e.date);
}
const YEAR = 365 * 86400;
const stale = () => accounts.filter(a => a.status === "registered" && a.last && a.last < Date.now() / 1000 - YEAR || a.status === "deleted" && a.linked)
  .sort((a, b) => (a.status === "deleted") - (b.status === "deleted") || a.last - b.last);
const pick = t => t === "resets" ? accounts.filter(a => a.resets.length && a.status !== "ignored").sort((a, b) => b.resets.at(-1) - a.resets.at(-1))
  : t === "deleted" ? accounts.filter(a => a.status === t).sort((a, b) => b.deletedOn - a.deletedOn)
  : t === "teach" ? doubts() : t === "clean" ? stale() : t === "cats" ? cats : accounts.filter(a => a.status === t);

function teachView() {
  const list = doubts();
  if (!list.length) return blank("Nothing to sort out", "When the app can't tell what an email means, it asks here.");
  return `<div class="sheet">${list.slice(0, 50).map(({e, a, n}) => `<div class="card"><h3>${subjectOf(e)}</h3><p>${esc(a.name)}, ${day(e.date)}${n > 1 ? `, ${n} like this` : ""}. ${e.hint ? esc(e.hint) : `Best guess: ${KIND[e.guess]}`}.</p>
    <div class="chips">${[e.guess, ...KINDS.slice(1).filter(k => k !== e.guess), "other"].map((k, i) => `<button data-label="${k}" data-id="${esc(e.id)}"${i ? "" : ` class="lead"`}>${KIND[k]}</button>`).join("")}</div></div>`).join("")}</div>`;
}
function history() {
  const groups = {all: "Everything", registered: "Registered", reset: "Password resets", deleted: "Deleted"};
  const fits = {registered: ["registered", "verify"], reset: ["reset", "changed"], deleted: ["deleted", "closing"]};
  const list = accounts.flatMap(a => a.events.filter(e => e.role !== "junk" && !["other", "unsure"].includes(e.kind) && (histKind === "all" ? e.kind !== "signin" : fits[histKind].includes(e.kind))).map(e => ({e, a}))).sort((x, y) => y.e.date - x.e.date);
  let out = "", last = "";
  for (const {e, a} of list.slice(0, histMax)) {
    const m = new Date(e.date * 1000).toLocaleDateString(undefined, {month: "long", year: "numeric"});
    if (m !== last) { out += (last ? "</ol>" : "") + `<h3>${m}</h3><ol>`; last = m; }
    out += `<li class="ev"><time>${day(e.date)}</time><span class="k k-${e.kind}">${KIND[e.kind]}</span><div>${esc(a.name)}</div><div>${subjectOf(e)}<em>${WHERE[e.role]}</em></div></li>`;
  }
  return `<div class="note"><div class="chips">${Object.entries(groups).map(([k, v]) => `<button data-hist="${k}" aria-pressed="${histKind === k}">${v}</button>`).join("")}</div></div>` +
    (list.length ? `<div class="sheet hist">${out}</ol>${list.length > histMax ? `<div class="acts"><button class="btn" data-morehist>Show older</button></div>` : ""}</div>` : blank("Nothing here yet", "Account emails appear here by date once a scan finds them."));
}
function dataView() {
  const say = (l, w) => l?.length ? `<br>${w}: ${esc(l.slice(0, 12).join(", "))}${l.length > 12 ? ` and ${l.length - 12} more` : ""}` : "";
  const ok = (done, name, text) => `<li class="ev look"><span class="k ${done ? "k-registered" : "k-other"}">${done ? "Checked" : "Not yet"}</span><div><strong>${name}</strong><span class="by">${text}</span></div></li>`;
  const out = (url, text) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`, scan = scans.find(s => !s.error);
  const looked = `<div class="note">Where the app has looked. No single place lists every account, so check them all once.</div><div class="sheet hist"><ol>
    ${ok(scan, "Gmail, with Spam and Trash", scan ? `Last scan ${day(scan.date)}` : "Choose Scan again at the top.")}
    ${ok(linked.length, "Apps linked to your Google Account", linked.length ? plural(linked.length, "app") : "Add them below.")}
    <li class="ev look"><span class="k k-other">By hand</span><div><strong>Places the app can't read</strong><span class="by">${out("https://account.apple.com", "Sign in with Apple")}, ${out("https://myaccount.google.com/device-activity", "devices signed in to Google")}, passwords saved in your browser, and any other email addresses you use.</span></div></li></ol></div>
    <div class="note">While you browse</div><div class="sheet card"><h3>Website reminders</h3>
    <p>On login and sign-up pages, shows if you already have an account and how you signed in. Also marks the toolbar icon. Chrome will ask to let the extension read the sites you visit. It uses only the site's name and whether there is a login form, and nothing leaves this browser.</p>
    <div class="acts"><button class="btn${prefs.helper ? "" : " main"}" data-helper="${prefs.helper ? "" : 1}">${prefs.helper ? "Turn off reminders" : "Turn on reminders"}</button>${prefs.muted?.length ? `<button class="btn" data-unmute>Show again on ${plural(prefs.muted.length, "muted site")}</button>` : ""}</div></div>
    <div class="sheet card" style="margin-top:22px"><h3>Daily check</h3><p>Reads new Gmail once a day while Chrome is open, and shows a number on the icon when it finds something.${prefs.daily && !scan ? " It starts after your first full scan." : ""}</p>
    <div class="acts"><button class="btn${prefs.daily ? "" : " main"}" data-daily="${prefs.daily ? "" : 1}">${prefs.daily ? "Turn off daily check" : "Turn on daily check"}</button></div></div>`;
  return looked + `${scans.length ? `<div class="note">Each scan reads only emails it has not read before.</div><div class="sheet hist"><ol>${scans.slice(0, 100).map(s => `<li class="ev" style="grid-template-columns:104px 1fr"><time>${day(s.date)}</time><div><span class="k">${s.error ? "Stopped early" : s.daily ? "Daily check" : "Finished"}</span>${s.error ? ` <em>${esc(s.error)}</em>` : ` <em>${plural(s.read, "new email")} read</em>`}${say(s.registered, "Newly registered")}${say(s.deleted, "Newly deleted")}${say(s.check, "Needs checking")}</div></li>`).join("")}</ol></div>` : ""}
    <div class="note"></div><div class="sheet more" style="padding-top:18px"><strong>Apps linked to your Google Account</strong><p>${linked.length ? `${plural(linked.length, "app")} added.` : "Finds apps where you use Sign in with Google, even if they never emailed you."} Google has no direct way for apps to fetch this list, so it is read from Google's page.</p>
      <p>Turn on automatic reading and every scan opens that page in a background tab, saves the names and closes it. Chrome will ask once to let the extension read myaccount.google.com. Only the app names and the signed-in email are used.</p>
      ${prefs.autoLinked && linkedRun ? `<p role="status">${linkedRun.error ? `Last try, ${day(linkedRun.at)}: ${esc(linkedRun.error)}` : `Last read ${day(linkedRun.at)}: ${plural(linkedRun.found, "app")} on the page, ${linkedRun.added} new.`}</p>` : ""}
      <div class="acts" style="margin-bottom:16px"><button class="btn${prefs.autoLinked ? "" : " main"}" data-autolinked="${prefs.autoLinked ? "" : 1}">${prefs.autoLinked ? "Turn off automatic reading" : "Read them automatically"}</button></div>
      <p>To add them yourself, open <a href="${LINKED_PAGE}" target="_blank" rel="noopener noreferrer">your linked apps</a>, scroll to the end, then click the Account Finder icon in the toolbar and choose Add these apps. If that finds nothing, copy the names and paste them here, one per line.</p>
      <label class="fld" for="paste">Names of linked apps</label><textarea class="inp" id="paste" rows="3"></textarea>
      <div class="acts"><button class="btn" data-addlinked>Add names</button>${linked.length ? `<button class="btn" data-droplinked>Remove linked apps</button>` : ""}</div></div>
    <div class="note"></div><div class="sheet more" style="padding-top:18px"><strong>What the app has learned</strong><p>${labels.length ? `${plural(labels.length, "answer")} from you, kept in this browser.` : "Nothing yet. Label an email to teach it."}</p>${labels.length ? `<button class="btn" data-unlearn>Forget my answers</button>` : ""}</div>
    <div class="note"></div><div class="sheet more" style="padding-top:18px"><strong>${esc(me ?? "Your data")}</strong><p>${forgetting ? "Delete all results, marks and answers, and disconnect from Google? Your email is not touched, and saved passwords stay." : "Results are stored only in this browser."}</p><div class="acts">${forgetting ? `<button class="btn" data-forget>Delete everything</button><button class="btn" data-keep>Keep</button>` : `<button class="btn" data-askforget>Delete results and disconnect</button>`}</div></div>`;
}
function intro() {
  const ready = !SETUP;
  return blank("Find the accounts tied to your Gmail", "The app searches all your mail, including Spam and Trash, for sign-up, sign-in, password reset and account deletion emails.",
    `<ul class="facts"><li>It only reads. It can't send, change or delete email.</li><li>It downloads the sender, subject and date of matching emails, not their text.</li><li>Everything stays in this browser. The app has no server.</li></ul>` +
    (ready ? "" : `<p><strong>Not connected to Google yet.</strong> Add your client ID to manifest.json. The steps are in README.md.</p>`) +
    `<div class="acts"><button class="btn main" data-start${ready ? "" : " disabled"}>Connect Gmail and scan</button></div><p style="margin-top:20px">Only want saved passwords? You can set that up without Gmail.</p><button class="btn" data-vaulttab>Set up passwords</button>`);
}
function draw() {
  const empty = !accounts.length && !scans.length && !["scans", "vault"].includes(tab);
  $("who").textContent = me ?? "";
  $("export").hidden = $("scan").hidden = $("ask").hidden = empty;
  $("said").innerHTML = said ? `<div class="said">${esc(said.text)}${said.undo || said.undoAnswer ? `<button data-undo>Undo</button>` : ""}</div>` : "";
  const view = $("view");
  $("tabs").hidden = empty;
  if (empty) { view.innerHTML = job?.running ? "" : `<div class="note"></div>` + intro(); return; }
  const q = $("q").value.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/.*$/, "");
  $("tabs").innerHTML = TABS.map(([id, name]) => `<button role="tab" aria-selected="${!q && tab === id}" data-tab="${id}">${name}${["history", "scans", "vault"].includes(id) ? "" : `<b>${pick(id).length}</b>`}</button>`).join("");
  if (q) {
    const hit = accounts.filter(a => (a.name + " " + a.service).toLowerCase().includes(q)), of = s => hit.filter(a => a.status === s);
    const names = l => esc(l.slice(0, 4).map(a => a.name).join(", ") + (l.length > 4 ? ` and ${l.length - 4} more` : "")), reg = of("registered"), chk = of("check"), del = of("deleted");
    $("answer").innerHTML = reg.length ? `Yes: ${names(reg)}.` : chk.length ? `Not clear for ${names(chk)}. Open it to see why.` : del.length ? `Not any more. Deleted: ${names(del)}.` : hit.length ? `Probably not. ${names(hit)} emails you, with no sign of an account.` : `No account emails from “${esc(q)}”. ${gmailLink("in:anywhere " + q, "Search Gmail for it")}`;
    view.innerHTML = `<div class="note"></div>` + (hit.length ? rows(hit, true) : ""); return;
  }
  $("answer").textContent = "";
  if (tab === "history") { view.innerHTML = history(); return; }
  if (tab === "vault") { view.innerHTML = `<div class="note"></div>` + passwordsView(); return; }
  if (tab === "scans") { view.innerHTML = dataView(); return; }
  const text = TABS.find(t => t[0] === tab)[2];
  if (tab === "cats") { view.innerHTML = `<div class="note"><span>${text}</span></div>` + catsView(); return; }
  if (tab === "teach") { view.innerHTML = `<div class="note"><span>${text}</span></div>` + teachView(); return; }
  const list = pick(tab), hidden = tab === "mail" ? pick("ignored") : [];
  view.innerHTML = `<div class="note"><span>${text}</span>${tab === "mail" ? "" : LEGEND}</div>` + (list.length ? rows(list, tab === "clean") : blank("None found", "Nothing in the scanned mail matches this view.")) + (hidden.length ? `<div class="note">Hidden by you</div>${rows(hidden, true)}` : "");
}

// ---------- Actions ----------
function exportCsv() {
  const cell = v => { v = String(v ?? ""); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
  const iso = t => t ? new Date(t * 1000).toISOString().slice(0, 10) : "";
  const lines = [["Name", "Website", "Status", "Confidence", "First seen", "Last seen", "Deleted on", "Password resets", "Last reset", "Why"],
    ...accounts.map(a => [a.name, a.service, STATUS[a.status], a.sure ? "Confirmed" : "Likely", iso(a.first), iso(a.last), iso(a.deletedOn), a.resets.length, iso(a.resets.at(-1)), a.reason])];
  const url = URL.createObjectURL(new Blob(["\ufeff" + lines.map(l => l.map(cell).join(",")).join("\r\n")], {type: "text/csv"}));
  Object.assign(document.createElement("a"), {href: url, download: "accounts.csv"}).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function forget() {
  await store.clear();
  await chrome.storage.local.set({sites: {}, muted: [], autoLinked: false}); await setDaily(false); chrome.action.setBadgeText({text: ""});
  if (!SETUP) {
    try {
      const token = await auth.token();
      await fetch("https://oauth2.googleapis.com/revoke", {method: "POST", mode: "no-cors", body: new URLSearchParams({token})});
      await auth.drop(token);
    } catch { /* already signed out */ }
  }
  said = null; forgetting = false; open = null; tab = "registered"; job = null; $("q").value = "";
}
const find = id => accounts.flatMap(a => a.events).find(e => e.id === id);
$("scan").onclick = start;
$("export").onclick = exportCsv;
$("q").oninput = () => { open = null; draw(); };
// Known names fill in their search words, as long as the user has not typed any.
document.addEventListener("input", ev => {
  if (ev.target.id === "cwords") form.typed = true;
  if (ev.target.id === "cname" && form && !form.key && !form.typed) $("cwords").value = templateFor(ev.target.value)?.words.join(", ") ?? "";
});
document.addEventListener("keydown", ev => {
  const go = ev.key === "Enter" && ev.target.dataset?.go;
  if (go) document.querySelector(`[data-vault="${go}"]`)?.click();
});
document.addEventListener("change", async ev => {
  const t = ev.target.closest("[data-teach]"); if (!t) return;
  await teach([find(t.dataset.teach)], t.value); draw();
});
document.addEventListener("click", async ev => {
  const t = ev.target.closest("button[data-tab],[data-open],[data-mark],[data-hist],[data-morehist],[data-start],[data-label],[data-undo],[data-pause],[data-askforget],[data-forget],[data-keep],[data-unlearn],[data-vault],[data-vaulttab],[data-opensite],[data-addlogin],[data-helper],[data-daily],[data-unmute],[data-website],[data-autolinked],[data-addlinked],[data-droplinked],[data-cat],[data-newcat],[data-editcat],[data-idea],[data-savecat],[data-cancelcat],[data-answer],[data-addsender],[data-refind],[data-askdropcat],[data-dropcat],[data-keepcat]"); if (!t) return;
  const d = t.dataset, focus = s => document.querySelector(s)?.focus({preventScroll: true});
  if (d.tab) { tab = d.tab; $("q").value = ""; open = null; said = null; histMax = 200; draw(); focus(`[data-tab="${tab}"]`); }
  else if (d.open) { open = open === d.open ? null : d.open; draw(); focus(`[data-open="${CSS.escape(d.open)}"]`); }
  else if (d.mark) { await mark(d.service, d.mark); draw(); }
  else if (d.label) { await teach([find(d.id)], d.label); draw(); focus(".card .lead"); }
  else if (d.hist) { histKind = d.hist; histMax = 200; draw(); }
  else if (d.cat) { cat = d.cat; form = null; dropping = false; histMax = 200; draw(); focus(`[data-cat="${d.cat}"]`); }
  else if ("newcat" in d) { form = {name: "", words: ""}; dropping = false; draw(); $("cname").focus(); }
  else if ("editcat" in d) { const c = cats.find(x => x.key === cat); form = {key: c.key, name: c.name, words: c.words.join(", ")}; draw(); $("cname").focus(); }
  else if (d.idea) { const t = TEMPLATES.find(x => x.name === d.idea); form = {name: t.name, words: t.words.join(", ")}; draw(); focus("[data-savecat]"); }
  else if ("savecat" in d) await saveForm();
  else if ("cancelcat" in d) { form = null; draw(); }
  else if (d.answer) { await answer(d.answer, !!d.yes); draw(); }
  else if (d.addsender) { const c = cats.find(x => x.key === cat); c.words = [...c.words, "from:" + d.addsender]; await store.add("cats", c); await searchCategory(c); }
  else if ("refind" in d) await searchCategory(cats.find(x => x.key === cat));
  else if ("askdropcat" in d) { dropping = true; draw(); }
  else if ("keepcat" in d) { dropping = false; draw(); }
  else if ("dropcat" in d) { if (job?.running) said = {text: "Wait for the current scan to finish."}; else await dropCategory(cat); draw(); }
  else if (d.vault) { t.disabled = true; let text; try { text = await onVault(d.vault, d.id); } catch (e) { text = e.message; } await refreshVault(); said = text ? {text} : null; draw(); }
  else if ("vaulttab" in d) { tab = "vault"; draw(); }
  else if (d.opensite) await chrome.runtime.sendMessage({type: "open", service: d.opensite});
  else if (d.addlogin) { if (isOpen()) openForm({url: "https://" + d.addlogin}); tab = "vault"; open = null; $("q").value = ""; draw(); }
  else if ("helper" in d) {
    if (d.helper) await chrome.permissions.request({origins: ORIGINS}); else await chrome.permissions.remove({origins: ORIGINS});
    prefs.helper = await syncHelper();
    said = {text: prefs.helper ? "Reminders are on. Tabs that are already open need a reload." : d.helper ? "Chrome did not give permission, so reminders stay off." : "Reminders are off."};
    draw(); focus("[data-helper]");
  }
  else if ("daily" in d) { prefs.daily = !!d.daily; await setDaily(prefs.daily); said = {text: prefs.daily ? "Daily check is on. The first one runs in 24 hours." : "Daily check is off."}; draw(); focus("[data-daily]"); }
  else if ("unmute" in d) { prefs.muted = []; await chrome.storage.local.set({muted: []}); draw(); }
  else if (d.website) {
    let site = null;
    try { site = siteOf(new URL("https://" + $("web").value.trim().replace(/^https?:\/\//, "")).hostname); } catch { /* not an address */ }
    if (site) { websites = {...websites, [d.website]: site.service}; await store.meta("websites", websites); compute(); open = site.service; said = {text: `Matched to ${site.service}.`}; }
    else said = {text: "Type the website's address, such as example.com."};
    draw();
  }
  else if ("autolinked" in d) {
    const on = !!d.autolinked && await chrome.permissions.request({origins: LINKED_ORIGINS}); // first, while the click still counts
    prefs.autoLinked = on; await chrome.storage.local.set({autoLinked: on});
    if (!on && !d.autolinked && !prefs.helper) await chrome.permissions.remove({origins: LINKED_ORIGINS}).catch(() => {});
    said = {text: on ? "Automatic reading is on. It runs with every scan." : d.autolinked ? "Chrome did not give permission, so automatic reading stays off." : "Automatic reading is off. Apps already added stay."};
    if (on && me && !job?.running) {
      const had = accounts.length, run = await readLinked();
      job = null; showJob(); compute();
      said = {text: run.error ?? `${plural(run.found, "app")} read, ${run.added} added, ${plural(accounts.length - had, "new account")} found.`};
    }
    draw(); focus("[data-autolinked]");
  }
  else if ("addlinked" in d) {
    const list = pasted($("paste").value), before = accounts.length;
    for (const l of list) await store.add("linked", l);
    linked = await store.all("linked"); compute();
    said = {text: list.length ? `${plural(list.length, "linked app")} added, ${plural(accounts.length - before, "new account")} found.` : "Paste at least one app name first."};
    draw(); window.scrollTo(0, 0);
  }
  else if ("droplinked" in d) { await store.replace("linked", []); linked = []; compute(); said = {text: "Linked apps removed."}; draw(); window.scrollTo(0, 0); }
  else if ("undo" in d) { if (said.undoAnswer) { await store.remove("answers", said.undoAnswer); answers = await store.all("answers"); said = {text: "Undone."}; } else await unteach(said.undo); draw(); }
  else if ("unlearn" in d) { await unteach(labels.map(l => l.key)); said = {text: "Your answers were forgotten."}; draw(); }
  else if ("morehist" in d) { histMax += 400; draw(); }
  else if ("pause" in d) { if (gmail) gmail.stopped = true; }
  else if ("start" in d) start();
  else if ("askforget" in d) { if (job?.running) { said = {text: "Pause the scan first."}; } else forgetting = true; draw(); }
  else if ("keep" in d) { forgetting = false; draw(); }
  else if ("forget" in d) { await forget(); await load(); showJob(); }
});

/** Follow a request from the popup, such as #tab=deleted&open=kitebox.io or #do=scan. */
async function follow() {
  const to = Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
  history_clear();
  if (to.do === "scan" && !SETUP && !job?.running) return start();
  if (!TABS.some(t => t[0] === to.tab)) return;
  tab = to.tab; open = to.open ?? null; said = null; form = null; $("q").value = ""; draw();
  document.querySelector(open ? `[data-open="${CSS.escape(open)}"]` : `[data-tab="${tab}"]`)?.scrollIntoView({block: "center"});
}
const history_clear = () => window.history.replaceState(null, "", location.pathname);
// The popup can add linked apps while this page is open.
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || !store) return; // not loaded yet
  if (tab === "vault" && !document.activeElement?.matches("input")) { await refreshVault(); draw(); }
  if (form) return;
  if (job?.running) return;
  const now = await store.all("linked"), ran = await store.all("scans");
  if (ran.length !== scans.length || now.length !== linked.length) { // the popup or the daily check changed something
    for (const m of await store.all("mail")) store.mail.set(m.id, m);
    scans = ran.reverse(); linked = now; compute(); draw();
  }
});
// The vault can lock while this page is open, so take the passwords off the screen at once.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "session" || !changes.vaultKey || changes.vaultKey.newValue) return;
  await refreshVault();
  if (tab === "vault" || open) draw();
});
window.addEventListener("hashchange", () => { if (location.hash.length > 1) follow(); });

store = await Store.open();
await load();
if (location.hash.length > 1) await follow();
