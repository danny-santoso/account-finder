// Runs on websites only after the user turns reminders on. It looks for a login or sign-up form and, if there is one,
// asks the extension whether the user has an account on this site. It reads a login form only when the user has turned on
// "Offer to save logins", and only at the moment the form is sent. Nothing goes anywhere except to this extension.
(() => {
  if (window !== top || window.__accountFinder) return;
  window.__accountFinder = true;
  const SIGNUP = /sign[-_]?up|register|registration|create[-_]?(?:an[-_]?)?account|\bjoin\b|daftar/i, LOGIN = /log[-_]?in|sign[-_]?in|masuk|\bauth/i;
  const seen = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";

  function kind() {
    const path = location.pathname + location.hash, pw = [...document.querySelectorAll("input[type=password]")].filter(seen);
    if (/reset|forgot|change[-_]?password|lupa/i.test(path) || pw.length > 2 || (pw.length > 1 && pw.some(p => p.autocomplete === "current-password"))) return null;
    if (pw.length === 2 || pw.some(p => p.autocomplete === "new-password")) return "signup";
    if (pw.length) {
      const button = pw[0].form && [...pw[0].form.querySelectorAll("button, input[type=submit]")].filter(seen).map(b => b.textContent || b.value).join(" ");
      return SIGNUP.test(path) || /sign ?up|create (?:an )?account|register|daftar/i.test(button || "") && !/log ?in|sign ?in|masuk/i.test(button || "") ? "signup" : "login";
    }
    if (![...document.querySelectorAll("input[type=email], input[autocomplete~=username], input[name*=user i], input[name*=email i]")].some(seen)) return null;
    return SIGNUP.test(path) ? "signup" : LOGIN.test(path) ? "login" : null;
  }

  // ---------- Offer to save ----------
  let saving = false, card = null;
  function grab() {
    const pw = [...document.querySelectorAll("input[type=password]")].filter(e => seen(e) && e.value);
    if (pw.length > 2 || (pw.length === 2 && pw[0].value !== pw[1].value)) return; // changing a password: cannot tell which is new
    const area = pw[0]?.form ?? document, name = [...area.querySelectorAll("input[autocomplete~=username], input[type=email], input[name*=user i], input[name*=email i], input[name*=login i], input[id*=email i]")].find(e => e.value && e.type !== "password");
    if (!pw.length && !(name && kind())) return;
    chrome.runtime.sendMessage({type: "typed", username: name?.value ?? "", password: pw[0]?.value ?? ""}).catch(() => {});
  }
  function startSaving() {
    if (saving) return;
    saving = true;
    addEventListener("submit", grab, true);
    addEventListener("click", e => { if (e.isTrusted && e.target.closest?.("button, input[type=submit], [role=button]")) grab(); }, true);
    addEventListener("keydown", e => { if (e.isTrusted && e.key === "Enter" && e.target.matches?.("input")) grab(); }, true);
  }
  let offered = false;
  async function offer() {
    if (offered) return;
    const o = await chrome.runtime.sendMessage({type: "offer"});
    if (!o || offered || kind()) return; // a login form that is still there usually means the login failed
    offered = true;
    const say = type => chrome.runtime.sendMessage({type});
    card?.remove();
    card = show({...o, tone: "live", text: o.text, buttons: [
      [o.locked ? "Unlock and save" : "Save", async (c, line) => { const r = await say("save"); line.textContent = r?.done ? "Saved." : r?.locked ? "Click the Account Finder icon to unlock and save." : "Too much time has passed. Log in again to save."; if (r?.done) setTimeout(() => c.remove(), 1500); return true; }, "main"],
      ["Not now", c => { say("skip"); c.remove(); }], ["Never here", c => { say("never"); c.remove(); }]]});
  }

  function show({title, text, tone, fill, buttons}) {
    const host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;top:16px;right:16px;z-index:2147483647";
    const root = host.attachShadow({mode: "closed"}), style = document.createElement("style");
    style.textContent = `.c{--g:#e6eaf2;--i:#252b40;--s:#545d78;--h:#fff;--l:#a9b4ca;--f:#3450c4;--t:#0a6852;color-scheme:light dark;box-sizing:border-box;width:312px;max-width:calc(100vw - 32px);padding:16px 18px;border-radius:22px;background:var(--g);color:var(--i);box-shadow:0 10px 30px rgb(20 25 45/.28),inset 1px 1px 1px var(--h);font:500 14px/1.45 system-ui,sans-serif}
      .check{--t:#6538b0}.gone{--t:#56607a}
      @media(prefers-color-scheme:dark){.c{--g:#262b3b;--i:#eceffa;--s:#aab2cb;--h:#3d455e;--l:#151823;--f:#a8baff;--t:#63d6b4}.check{--t:#c6adff}.gone{--t:#a7b1ca}}
      strong{display:block;font-size:15px;font-weight:700;color:var(--t);padding-right:28px}p{margin:4px 0 0}small{display:block;margin-top:10px;color:var(--s);font-size:12px}
      button{all:unset;cursor:pointer;color:var(--f);font-weight:600}button:focus-visible{outline:2px solid var(--f);outline-offset:2px;border-radius:4px}
      .row{display:flex;gap:16px;margin-top:12px;align-items:center}.main{background:var(--f);color:var(--g);padding:7px 14px;border-radius:12px}
      .x{position:absolute;top:12px;right:16px;font-size:20px;line-height:1;padding:4px}`;
    const make = (tag, content, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = content; return e; };
    const card = make("div", "", "c " + tone), close = make("button", "×", "x"), foot = make("small", "Account Finder. "), mute = make("button", "Don't show on this site");
    card.setAttribute("role", "status");
    close.setAttribute("aria-label", "Close");
    close.onclick = () => { host.remove(); chrome.runtime.sendMessage({type: "later"}); };
    mute.onclick = () => { host.remove(); chrome.runtime.sendMessage({type: "mute"}); };
    foot.append(mute);
    const line = make("p", text || ""), row = make("div", "", "row");
    if (fill) buttons = [["Fill", c => { chrome.runtime.sendMessage({type: "fill"}); c.remove(); }, "main"]];
    for (const [name, act, cls] of buttons ?? []) { const b = make("button", name, cls || ""); b.onclick = async e => { if (e.isTrusted && await act(host, line)) row.remove(); }; row.append(b); }
    if (buttons && !fill) close.onclick = () => { host.remove(); chrome.runtime.sendMessage({type: "skip"}); };
    card.append(make("strong", title), ...(text ? [line] : []), ...(buttons ? [row] : []), ...(buttons && !fill ? [] : [foot]), close);
    root.append(style, card);
    document.documentElement.append(host);
    return host;
  }

  let asked = null, timer = null;
  async function check() {
    timer = null;
    const page = kind();
    if (!page) {
      if (!offered) { card?.remove(); card = null; }
      asked = null;
      try { await offer(); } catch { watch.disconnect(); }
      return;
    }
    if (page === asked) return;
    asked = page;
    card?.remove();
    card = null;
    try { const answer = await chrome.runtime.sendMessage({type: "page", page}); if (answer?.save) startSaving(); if (answer?.title && asked === page) card = show(answer); }
    catch { watch.disconnect(); } // the extension was updated or removed
  }
  const watch = new MutationObserver(() => { timer ??= setTimeout(check, 700); });
  watch.observe(document.documentElement, {childList: true, subtree: true});
  check();
})();
