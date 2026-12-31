// Google has no API for the apps linked to your account, only a page: myaccount.google.com/linkedapps
// When the user opens that page and asks, readLinkedApps() runs once inside it and returns the names shown,
// with the signed-in address from the account button, so a list from another Google Account is refused.
import {flat, tidy} from "./detector.js";

export const LINKED_PAGE = "https://myaccount.google.com/linkedapps";
export const isLinkedPage = url => url.protocol === "https:" && url.hostname === "myaccount.google.com" && /^\/(?:u\/\d+\/)?(?:linkedapps|connections)(?:\/|$)/.test(url.pathname);

/** Runs in Google's page, so it must not use anything outside itself. */
export function readLinkedApps() {
  const first = e => (e.innerText || "").split("\n").map(s => s.trim()).find(s => s.length > 1) || "";
  const area = document.querySelector("main, [role=main]") || document.body;
  const links = [...area.querySelectorAll("a[href]")].filter(a => /\/(?:linkedapps|connections)\/[^?#]+/.test(new URL(a.href, location.href).pathname));
  const items = links.length ? links : [...area.querySelectorAll("li, [role=listitem]")];
  const button = [...document.querySelectorAll("a[aria-label*='@'], button[aria-label*='@'], [role=button][aria-label*='@']")].map(e => e.getAttribute("aria-label").match(/[^\s()<>:,]+@[^\s()<>:,]+\.[a-z]+/i)?.[0]).find(Boolean);
  return {names: items.map(first).filter(Boolean).slice(0, 2000), email: button || null};
}

// Buttons and headings that can appear among the names.
const NOT_APPS = new Set(["signinwithgoogle", "linkedaccount", "linkedaccounts", "linkedapps", "accesstoyourgoogleaccount", "accesstogoogleaccount", "agentaccess", "googleproduct",
  "otheraccountaccess", "seedetails", "learnmore", "help", "filter", "filters", "all", "search", "home", "personalinfo", "security", "privacy", "terms", "about", "back", "more", "showmore",
  "googleaccount", "sortby", "dataandprivacy", "dataprivacy", "peopleandsharing", "peoplesharing", "paymentsandsubscriptions", "paymentssubscriptions"]);
/** Clean names from the page or from pasted text: [{key, name}] */
export function toLinked(names) {
  const out = new Map();
  for (const raw of names) {
    const name = tidy(raw), key = flat(name);
    if (key.length > 1 && name.length <= 60 && !NOT_APPS.has(key) && !/[!?]$|\w{4,}\.$|\bhas (?:some )?access\b|^\d+ /i.test(name)) out.set(key, {key, name});
  }
  return [...out.values()];
}
