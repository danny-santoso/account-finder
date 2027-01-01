// Turns an email's subject and sender into an account event, and events into an account status.
// Step 1 of 2: hand-written wording rules (English and Indonesian). Step 2 is model.js.

const FREE_MAIL = new Set(("gmail.com googlemail.com yahoo.com yahoo.co.id ymail.com hotmail.com outlook.com live.com msn.com " +
  "icloud.com me.com mac.com aol.com proton.me protonmail.com fastmail.com gmx.com zoho.com").split(" "));
// Domains where every subdomain is a different company.
const SHARED_HOSTS = ["firebaseapp.com", "web.app", "herokuapp.com", "zendesk.com", "myshopify.com", "substack.com",
  "onmicrosoft.com", "freshdesk.com", "supabase.co", "vercel.app"];
// Sending domains that belong to a better known one.
const ALIASES = {"facebookmail.com": "facebook.com", "github.net": "github.com", "redditmail.com": "reddit.com",
  "accountprotection.microsoft.com": "microsoft.com", "twitter.com": "x.com", "discordapp.com": "discord.com",
  "amazonaws.com": "aws.amazon.com"};
const SECOND_LEVEL = new Set("co com net org gov go ac edu or web my sch ne biz".split(" "));
const AUTOMATED = /no[-_.]?reply|do[-_.]?not[-_.]?reply|notif|account|security|support|hello|info|team|welcome|verif|service|mailer|auto|news|update|alert|confirm|member|register|signup|admin|help|care|password/i;

const R = String.raw;
const ACC = R`(?:account|profile|membership|user ?id|\bid\b)`;
const AT = R`(?:\s+(?:at|on|with|for|in)\s+.{1,40}?)?`;
const AKUN = R`akun(?:\s+\S+){0,4}?`;
const DONE = R`(?:deleted|closed|removed|terminated|erased|cancell?ed)`;
const ADV = R`(?:\s+(?:permanently|successfully|now|officially))*`;

// Order matters: the first matching kind wins.
const RULES = [
  ["deleted", [
    R`\b${ACC}${AT}\s+(?:has|have)(?:\s+now)?\s+been${ADV}\s+${DONE}`,
    R`\b${ACC}${AT}\s+(?:was|is|is now)${ADV}\s+${DONE}`,
    R`\b${ACC}${ADV}\s+${DONE}\s*(?:$|[.!:,|-])`,
    R`\b(?:we(?:'ve| have)?|you(?:'ve| have)?)${ADV}\s+(?:deleted|closed)\s+your\s+(?:\S+\s+){0,3}${ACC}`,
    R`\b${ACC}\s+(?:deletion|closure|removal|cancell?ation)(?:\s+request)?(?:\s+(?:is|has been|was))?\s+(?:complete|completed|successful|confirmation|confirmed|processed)\b(?!\s+(?:code|link|required))`,
    R`\bconfirmation of (?:your )?(?:\S+\s+)?${ACC} (?:deletion|closure|removal)`,
    R`\b${AKUN}\s+(?:telah|sudah|berhasil)(?:\s+(?:berhasil|resmi|permanen))?\s+(?:dihapus|ditutup)`,
    R`\b(?:penghapusan|penutupan) akun(?:\s+\S+){0,3}?\s+(?:telah |sudah )?(?:berhasil|selesai)`]],
  ["closing", [
    R`\b${ACC}\s+(?:deletion|closure|removal|deactivation)\b`,
    R`\b(?:delete|deleting|close|closing|deactivate)\s+(?:your|my)\s+(?:\S+\s+){0,3}${ACC}`,
    R`\b${ACC}${AT}\s+(?:will be|is about to be|is going to be)\s+(?:permanently\s+)?(?:deleted|closed|removed|deactivated)`,
    R`\b${ACC}\b.{0,30}\bscheduled (?:for deletion|to be deleted)`,
    R`\b${ACC}${AT}\s+(?:has been|was|is)(?:\s+now)?\s+deactivated`,
    R`\b(?:penghapusan|penutupan) akun\b|\bhapus akun\b`,
    R`\b${AKUN}\s+akan\s+(?:segera\s+)?(?:dihapus|ditutup|dinonaktifkan)`]],
  ["changed", [
    R`\bpassword\s+(?:\S+\s+){0,4}?(?:(?:has|have)\s+been|was|is|successfully)\s+(?:successfully\s+)?(?:changed|updated|reset)\b`,
    R`\bpassword (?:changed|updated|change (?:confirmation|successful)|reset (?:successful|complete|confirmation))\b`,
    R`\byou(?:'ve| have)? (?:changed|updated|reset) your (?:\S+\s+)?password`,
    R`\b(?:kata sandi|password|sandi)\s+(?:\S+\s+){0,4}?(?:diubah|diperbarui|diganti)`]],
  ["reset", [
    R`\breset (?:\S+\s+){0,4}?password\b`, R`\bpassword (?:\S+ )?(?:reset|recovery|assistance|help)\b`,
    R`\bforg[oe]t(?:ten)? (?:your |my )?(?:\S+ )?password`, R`\bpassword change request\b`,
    R`\b(?:recover|regain access to) your (?:\S+ )?account\b|\baccount recovery\b(?! (?:phone|e-?mail|number|info|option))`,
    R`\b(?:atur ulang|reset|setel ulang|ubah) (?:\S+ )?(?:kata sandi|sandi|password)\b`,
    R`\blupa (?:kata sandi|sandi|password)\b`]],
  ["registered", [
    R`\bwelcome to (?!the team|our team|our newsletter|the newsletter|our mailing|day |week |january|february|march|april|may |june|july|august|september|october|november|december)`,
    R`^\W*welcome\W*(?:$|,|aboard)`, R`\bwelcome aboard\b`,
    R`\bthank(?:s| you) for (?:signing up|registering(?! for)|joining (?!us (?:at|for|on))|creating)`,
    R`\b(?:${ACC}|registration)\s+(?:has been\s+|was\s+|is\s+)?(?:successfully\s+)?(?:created|activated|successful|complete|completed)\b`,
    R`\byou(?:'ve| have)? (?:successfully )?(?:created|registered) (?:your|an?) (?:\S+\s+){0,3}${ACC}`,
    R`\byour new (?:\S+\s+){1,3}?account\b(?! statement)`,
    R`\bselamat datang (?:di|ke)\b`, R`\bterima ?kasih (?:telah|sudah) (?:mendaftar|bergabung|membuat akun)`,
    R`\b(?:pendaftaran|registrasi)(?:\s+\S+){0,3}?\s+berhasil`, R`\b${AKUN}\s+(?:telah|sudah|berhasil)\s+(?:dibuat|aktif|terdaftar|diaktifkan)`]],
  ["verify", [
    R`\b(?:verify|confirm|validate|activate) (?:your|the) (?:\S+\s+){0,3}?(?:e-?mail|account|registration|sign[- ]?up|address)\b`,
    R`\b(?:e-?mail|account) (?:address )?(?:verification|activation|confirmation)\b(?! code)`,
    R`\b(?:complete|finish) (?:your |the )?(?:registration|sign(?:ing)?[- ]?up|(?:\S+ )?account)\b`,
    R`\b(?:verifikasi|konfirmasi|aktivasi|aktifkan) (?:alamat )?(?:e-?mail|akun|pendaftaran)`]],
  ["signin", [
    R`\bnew (?:sign|log)[- ]?in\b`, R`\b(?:sign|log)[- ]?in (?:code|attempt|link|alert|from|detected|verification|notification|on)\b`,
    R`\b(?:verification|security|login|authentication|access|one[- ]time|confirmation) (?:code|passcode|password|pin)\b`,
    R`\botp\b`, R`\bsecurity alert\b`, R`\bnew device\b`, R`\btwo[- ](?:factor|step)\b`,
    R`\bkode (?:verifikasi|otp|masuk|keamanan|login)\b`, R`\b(?:login|masuk) (?:baru|dari perangkat)\b`]],
].map(([kind, list]) => [kind, list.map(p => new RegExp(p, "i"))]);
const NOT_AN_ACCOUNT = /\b(?:webinar|newsletter|conference|workshop|event|meetup|hackathon|webcast|summit)\b/i;
const HYPOTHETICAL = /\b(?:if|unless|when|before|how to|why|jika|apabila|bila)\b|\?/i;

export const tidy = s => String(s ?? "").replace(/\s+/g, " ").replace(/\u2019/g, "'").trim();
export const isReply = s => /^(?:re|fwd?|aw|bls|trs)\s*:/i.test(tidy(s));

/** The kind a wording rule finds, or "other". */
export function applyRules(subject) {
  const s = tidy(subject);
  if (!s || isReply(s)) return "other";
  for (const [kind, patterns] of RULES) {
    if (!patterns.some(p => p.test(s))) continue;
    if ((kind === "deleted" || kind === "closing") && HYPOTHETICAL.test(s))
      return /\b(?:confirm|request)/i.test(s) ? "closing" : "other";
    if ((kind === "registered" || kind === "verify") && NOT_AN_ACCOUNT.test(s)) return "other";
    return kind;
  }
  return "other";
}

const WELCOME = /\b(?:welcome to|thank(?:s| you) for joining|get(?:ting)? started with|selamat datang (?:di|ke)|terima ?kasih (?:telah|sudah) bergabung(?: (?:di|dengan|ke))?)\s+(.+)$/i;
const THE_SITE = new RegExp(R`^(?:us\b|our\b|kami\b|(?:the |keluarga |komunitas )?(?:family|community|club|kami)\b|(?:your|an?) (?:\S+\s+){0,3}?${ACC}\b|akun\b)`, "i");

/** True when a welcome names something other than the site, such as a course or a group: "Welcome to Python Basics" from udemy.com. */
export function welcomesElsewhere(subject, service, name = "") {
  const s = tidy(subject), m = s.match(WELCOME);
  if (!m || applyRules(s.slice(0, m.index)) === "registered") return false; // "Your account is created. Welcome to ..."
  const what = m[1].replace(/^the\s+(?!family|community|club)/i, "").split(/[,!:|(]|\.(?:\s|$)|\s[-\u2013\u2014]\s/)[0].trim();
  if (!what || THE_SITE.test(what)) return false;
  const brands = [name, ...service.split(".").slice(0, -1)].map(flat).filter(Boolean), words = what.replace(/['\u2019]s\b/g, "").split(/\s+/);
  if (flat(what).length > 2 && brands.some(b => b.includes(flat(what)))) return false; // "Kite" from getkite.io
  return !words.some((_, i) => brands.includes(flat(words.slice(0, i + 1).join("")))) && !brands.includes(flat(words[0].split(".")[0]));
}

const capital = s => s.charAt(0).toUpperCase() + s.slice(1);

/** Apple's Hide My Email rewrites senders: noreply_at_kitebox_io_x7k2p@privaterelay.appleid.com is noreply@kitebox.io */
const APPLE_RELAY = /^(.+?)_at_(.+)_[a-z0-9]+@(?:privaterelay\.appleid|private\.icloud|icloud)\.com$/i;
export function unhide(address) {
  const m = address.match(APPLE_RELAY);
  return m ? `${m[1]}@${m[2].replace(/_/g, ".")}` : address;
}

/** Single sign-on. Google names the app in the subject, so the notice belongs to that app, not to Google. */
export function ssoApp(service, subject) {
  const m = service === "google.com" && tidy(subject).match(/^You shared some Google Account data with (.+?)\.?$/i);
  return m ? {...appFor(m[1]), via: "Google"} : null;
}
/** "Kitebox Inc." or "kitebox.io", as Google names an app, to {service, name}. */
export function appFor(label) {
  const site = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(label) && siteOf(label);
  if (site) return site;
  const name = label.replace(/,?\s+(?:inc|llc|ltd|limited|gmbh|corp|corporation|pte\.? ltd|pt)\.?$/i, "");
  return {service: "app:" + flat(name), name};
}
export const flat = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Map a sender to {service, name}, or null for people. */
export function serviceOf(address, display = "") {
  const site = siteOf(unhide(address).split("@")[1] || "", display);
  return site && !FREE_MAIL.has(site.service) ? site : null;
}

/** Map a host name to {service, name}, or null when it is not a public website. */
export function siteOf(hostname, display = "") {
  const host = hostname.toLowerCase().replace(/[.> ]+$/, ""), labels = host.split(".");
  if (labels.length < 2 || !/^[a-z0-9.-]+\.(?:[a-z]{2,}|xn--[a-z0-9-]+)$/.test(host) || /\.(?:local|localhost|test|internal|lan|home)$/.test(host)) return null;
  display = tidy(display).replace(/^["' ]+|["' ]+$/g, "");
  if (SHARED_HOSTS.some(h => host.endsWith("." + h))) return {service: host, name: display || labels[0]};
  const n = labels.length > 2 && labels.at(-1).length === 2 && SECOND_LEVEL.has(labels.at(-2)) ? 3 : 2;
  let domain = labels.slice(-n).join(".");
  for (const [alias, real] of Object.entries(ALIASES)) if (host === alias || host.endsWith("." + alias)) domain = real;
  const label = domain.split(".")[0], plain = display.toLowerCase().replace(/[^a-z0-9]/g, "");
  return {service: domain, name: plain && plain === label.replace(/-/g, "") ? display : capital(label)};
}

/** Split 'Name <a@b.c>' into its parts. */
export function parseFrom(value) {
  const s = tidy(value), m = s.match(/^(.*?)<([^<>]+@[^<>]+)>\s*$/);
  return m ? {display: m[1].trim().replace(/^"|"$/g, ""), address: m[2].trim().toLowerCase()} : {display: "", address: s.toLowerCase()};
}

/** The same mailbox? Gmail ignores dots, and anything after a plus is only a tag. */
export function sameEmail(a, b) {
  const clean = x => {
    const [user, host, extra] = tidy(x).toLowerCase().split("@"), gmail = host === "gmail.com" || host === "googlemail.com";
    if (!user || !host || extra !== undefined) return null;
    return user.split("+")[0].replace(gmail ? /\./g : /$^/, "") + "@" + (gmail ? "gmail.com" : host);
  };
  return clean(a) !== null && clean(a) === clean(b);
}

/** True when the sender is a system or a mailing, not a person. */
export const isAutomated = (address, bulk) => bulk || AUTOMATED.test(address.split("@")[0]);

const REOPENS = new Set(["registered", "verify", "signin", "changed"]);
const GRACE = 600; // seconds: codes and receipts that arrive around the deletion itself

/** events: [{kind, date (seconds), role, source, weak}]. The newest evidence decides: a deletion closes the
 *  account, and only a later sign-up, sign-in or password change opens it again. */
export function assess(all) {
  const events = [...all].sort((a, b) => a.date - b.date), trusted = events.filter(e => e.role !== "junk");
  if (!trusted.length) return {status: "check", sure: false, periods: [], reason: "Only found in Spam. Could be phishing, so check before clicking anything."};
  let opened = null, closed = null, pending = null, oddReset = null, hint = null, kinds = new Set();
  const periods = [];
  for (const {kind, date, source, weak} of trusted) {
    if (kind === "deleted") {
      if (opened !== null) periods.push([opened, date]); else if (closed === null) periods.push([date, date]);
      closed = date; opened = pending = hint = oddReset = null; kinds = new Set();
    } else if (kind === "maybe_deleted") hint = date;
    else if (closed !== null && opened === null) {
      if (REOPENS.has(kind) && (source === "you" || date > closed + GRACE)) { opened = date; kinds = new Set([kind]); }
      else if (kind === "reset" && date > closed + GRACE) oddReset = date;
    } else {
      opened ??= date;
      if (kind === "closing") { pending = date; continue; }
      kinds.add(weak ? "weak" : kind);
      if (REOPENS.has(kind)) {
        if (pending !== null && date > pending + GRACE) pending = null;
        if (hint !== null && date > hint + GRACE) hint = null;
      }
    }
  }
  if (opened !== null) periods.push([opened, null]);
  const out = (status, reason, sure = true) => ({status, reason, sure, periods});
  if (opened === null) {
    if (oddReset) return out("check", "Deleted, but a password reset arrived afterwards.", false);
    if (closed !== null) return out("deleted", "A deletion confirmation is the latest account email.");
    return out("check", "An email may say the account was deleted. Label it below.", false);
  }
  if (hint) return out("check", "An email may say the account was deleted. Label it below.", false);
  if (pending) return out("check", "Deletion was requested or announced, with no confirmation since.", false);
  if (closed !== null) return out("registered", "Deleted once, then used or registered again.");
  if (kinds.has("registered") || kinds.has("changed")) return out("registered", "Sign-up or password change confirmed by email.");
  if (kinds.has("signin")) return out("registered", "Sign-in emails received. No welcome email found.", false);
  if (kinds.has("verify")) return out("registered", "Verification email received. Sign-up may be unfinished.", false);
  if (kinds.has("weak")) return out("registered", "Welcome email received, but it may be for something on the site, such as a course.", false);
  return out("registered", "Password reset requested, so an account probably exists.", false);
}
