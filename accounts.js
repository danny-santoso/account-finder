// Combines stored mail, linked apps, the model and the user's own marks into the list of accounts.
import {appFor, assess, flat, ssoApp, welcomesElsewhere} from "./detector.js";

export function buildAccounts(mail, model, marks, linked = [], websites = null) {
  const groups = new Map(), list = [], sites = new Map(), moved = new Map();
  for (const m of mail) {
    if (m.skip) continue;
    const app = ssoApp(m.service, m.subject);
    if (app) list.push({...m, ...app, sso: true});
    else { list.push(m); sites.set(flat(m.name), m.service); sites.set(flat(m.service.split(".")[0]), m.service); }
  }
  for (const [app, site] of Object.entries(websites ?? {})) sites.set(app.slice(4), site); // the user told us the website
  const group = (service, name) => {
    let g = groups.get(service);
    if (!g) groups.set(service, g = {service, names: new Map(), emails: [], linked: false, marks: [], hidden: false});
    g.names.set(name, (g.names.get(name) ?? 0) + 1);
    return g;
  };
  for (const m of list) {
    // "Kitebox" in a Google notice and mail from kitebox.io are the same account.
    const site = m.service.startsWith("app:") && sites.get(m.service.slice(4));
    if (site) { moved.set(m.service, site); m.service = site; }
    group(m.service, m.name).emails.push(m);
  }
  for (const l of linked) {
    const app = appFor(l.name), site = app.service.startsWith("app:") && sites.get(app.service.slice(4));
    if (site) moved.set(app.service, site);
    group(site || app.service, app.name).linked = true;
  }
  for (const k of marks) {
    const g = groups.get(moved.get(k.service) ?? k.service);
    if (!g) continue;
    if (k.kind === "ignored") g.hidden = true;
    else g.marks.push({kind: k.kind, date: k.date, role: "mail", source: "you", subject: "You marked this as " + k.kind});
  }
  const out = [];
  for (const g of groups.values()) {
    const name = [...g.names].sort((a, b) => b[1] - a[1])[0][0];
    const events = g.emails.map(m => {
      const c = model.classify(m.subject, m.service, m.name), e = {...m, ...c, source: "email"};
      if (m.sso && c.by !== "you") Object.assign(e, {kind: "signin", by: "sso"});
      // The body search found a deletion phrase, but the subject does not say so.
      if (m.body && c.by !== "you" && ["other", "unsure", "closing"].includes(c.kind)) Object.assign(e, {kind: "unsure", by: "unsure", guess: "deleted", hint: "Mentions a deleted account in the text"});
      if (e.kind === "registered" && c.by !== "you" && welcomesElsewhere(m.subject, g.service, name)) e.weak = true;
      return e;
    }).concat(g.marks).sort((a, b) => a.date - b.date);
    // A course or group welcome is not a sign-up. Only the first one counts, as a hint, when there is no real sign-up
    // email and nothing before it says the account was closed. So it never reopens a deleted account.
    const mail = events.filter(e => e.role !== "junk"), firstWeak = mail.find(e => e.weak) ?? events.find(e => e.weak);
    const keep = firstWeak && !mail.some(e => e.kind === "registered" && !e.weak || e.date <= firstWeak.date && (["deleted", "closing"].includes(e.kind) || e.guess === "deleted" && e.kind === "unsure"));
    for (const e of events) if (e.weak && !(keep && e === firstWeak)) Object.assign(e, {kind: "other", hint: "Welcomes you to something on the site, not a new account"});
    const real = events.filter(e => e.kind !== "other" && e.kind !== "unsure");
    const doubt = events.filter(e => e.kind === "unsure"), trustedDoubt = doubt.filter(e => e.role !== "junk");
    const evidence = real.concat(trustedDoubt.filter(e => e.guess === "deleted").map(e => ({...e, kind: "maybe_deleted"})));
    let a;
    if (evidence.length) a = assess(evidence);
    else if (doubt.length) a = {status: "check", sure: false, periods: [], reason: trustedDoubt.length ? "An email may be about an account. Label it below." : "Only found in Spam. Could be phishing, so check before clicking anything."};
    else a = {status: "mail", sure: true, periods: [], reason: "Sends you email. No sign of an account."};
    const via = [...new Set(events.filter(e => e.via && e.role !== "junk").map(e => e.via))];
    if (via.length && a.status === "registered" && !a.sure) Object.assign(a, {sure: true, reason: `You signed in with ${via.join(" and ")}.`});
    // Google's list has no dates and a link can outlive the account, so it never reopens a deleted one.
    if (g.linked) {
      if (a.status === "mail") a = {status: "registered", sure: false, periods: [], reason: "Listed among the apps linked to your Google Account."};
      else if (a.status === "deleted") a.reason += " It is still linked to your Google Account, so you can remove it there.";
      else if (a.status === "registered" && !a.sure) Object.assign(a, g.emails.length ? {sure: true, reason: "Account emails received, and it is linked to your Google Account."} : {});
    }
    if (g.hidden) a.status = "ignored";
    out.push({...a, via, linked: g.linked, service: g.service, name, events, first: g.emails.length ? events[0].date : 0, last: g.emails.reduce((m, e) => Math.max(m, e.date), 0),
      n: g.emails.length, unsure: g.hidden ? [] : trustedDoubt, resets: real.filter(e => e.kind === "reset" && e.role !== "junk").map(e => e.date),
      marked: g.hidden || g.marks.length > 0, deletedOn: a.status === "deleted" ? a.periods.at(-1)[1] : null});
  }
  return out.sort((x, y) => x.name.localeCompare(y.name));
}
