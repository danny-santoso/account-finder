// Google has no API for the apps linked to your account, only a page: myaccount.google.com/linkedapps
// When the user opens that page and asks, readLinkedApps() runs once inside it and returns the names shown,
// with the signed-in address from the account button, so a list from another Google Account is refused.
import {flat, tidy} from "./detector.js";

export const LINKED_PAGE = "https://myaccount.google.com/linkedapps";
export const isLinkedPage = url => url.protocol === "https:" && url.hostname === "myaccount.google.com" && /^\/(?:u\/\d+\/)?(?:linkedapps|connections)(?:\/|$)/.test(url.pathname);

/** Runs in Google's page, so it must not use anything outside itself. Google changes this page often and keeps hidden
 *  copies of earlier pages in it, so only visible text counts, and there is more than one way to find the rows. */
export function readLinkedApps() {
  const shown = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
  const lines = e => (e.innerText || "").split("\n").map(s => s.trim()).filter(s => s.length > 1 && !/^[a-z]+(?:_[a-z]+)+$/.test(s)); // arrow_back is an icon
  const frame = "header, nav, footer, [role=banner], [role=navigation], [role=contentinfo]";
  const all = (area, what) => [...area.querySelectorAll(what)].filter(e => shown(e) && !e.closest(frame));
  const button = [...document.querySelectorAll("a[aria-label*='@'], button[aria-label*='@'], [role=button][aria-label*='@']")].map(e => e.getAttribute("aria-label").match(/[^\s()<>:,]+@[^\s()<>:,]+\.[a-z]+/i)?.[0]).find(Boolean);
  const mains = all(document, "main, [role=main]").filter(e => lines(e).length), areas = mains.length ? mains : [document.body];
  // text is a last resort: every line on the page. The user picks the apps before anything is saved.
  // sure holds only names found by their link or logo. Those can be saved without asking.
  const answer = (names, sure) => ({sure, names: [...new Set(names.filter(Boolean))].slice(0, 2000), text: lines(mains.length ? mains.find(e => lines(e).length > 3) ?? mains[0] : document.body).slice(0, 2000), email: button || null});

  const links = all(document, "a[href]").filter(a => /\/(?:linkedapps|connections)\/[^?#]+/.test(a.pathname)).map(a => lines(a)[0]).filter(Boolean);
  if (links.length) return answer(links, links);
  const rows = areas.flatMap(a => all(a, "li, [role=listitem], a, button, [role=button], [role=link]")).filter(e => lines(e).length <= 3).map(e => lines(e)[0]);
  // A logo with a name next to it, whatever the row is made of.
  const logos = areas.flatMap(a => all(a, "img, svg, [role=img]")).map(e => {
    let row = e.parentElement;
    while (row && row !== document.body && !lines(row).length) row = row.parentElement;
    return row && row !== document.body && lines(row).length <= 3 ? lines(row)[0] : null;
  });
  return answer([...logos, ...rows], logos.filter(Boolean));
}

/** Pasted names: one per line, or separated by commas on a single line. */
export const pasted = text => toLinked(/\n/.test(text.trim()) ? text.split("\n") : text.split(/[,;\t]/));

// Buttons and headings that can appear among the names.
const NOT_APPS = new Set(["signinwithgoogle", "linkedaccount", "linkedaccounts", "linkedapps", "accesstoyourgoogleaccount", "accesstogoogleaccount", "agentaccess", "googleproduct",
  "otheraccountaccess", "seedetails", "learnmore", "help", "filter", "filters", "all", "search", "home", "personalinfo", "security", "privacy", "terms", "about", "back", "more", "showmore",
  "googleaccount", "sortby", "skiptomaincontent", "menu", "mainmenu", "googleapps", "account", "feedback", "sendfeedback", "dataandprivacy", "dataprivacy", "peopleandsharing", "peoplesharing", "paymentsandsubscriptions", "paymentssubscriptions"]);
/** Clean names from the page or from pasted text: [{key, name}] */
export function toLinked(names) {
  const out = new Map();
  for (const raw of names) {
    const name = tidy(raw), key = flat(name);
    if (key.length > 1 && name.length <= 60 && !NOT_APPS.has(key) && !/[!?]$|\w{4,}\.$|\bhas (?:some )?access\b|^\d+ /i.test(name)) out.set(key, {key, name});
  }
  return [...out.values()];
}
