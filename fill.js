/** Runs inside a website's own tab after the user asked to open or fill a login. Uses nothing outside itself.
 *  Checks the address again, fills only visible fields of a login form, and never presses the button. */
export function fillLogin(host, username, password, seconds) {
  if (location.protocol !== "https:" || location.hostname.toLowerCase().replace(/^www\./, "") !== host) return;
  const seen = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden" && +getComputedStyle(e).opacity > 0.1 && !e.disabled && !e.readOnly;
  const put = (e, value) => {
    e.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, value); // works with React and similar
    for (const type of ["input", "change"]) e.dispatchEvent(new Event(type, {bubbles: true}));
  };
  const until = Date.now() + seconds * 1000;
  let user = false;
  const step = () => {
    const pw = [...document.querySelectorAll("input[type=password]")].filter(seen), first = pw[0], login = /log[-_]?in|sign[-_]?in|masuk|auth/i.test(location.pathname);
    if (first?.form && /^http:/i.test(first.form.action)) return; // would send the password unencrypted
    if (pw.length < 2 && (first || login)) {
      const area = first?.form ?? document, name = [...area.querySelectorAll("input[autocomplete~=username], input[type=email], input[name*=user i], input[name*=email i], input[name*=login i], input[id*=email i]")].find(e => seen(e) && ["text", "email", "tel", ""].includes(e.type));
      if (name && !user) { if (!name.value) put(name, username); user = true; }
      if (first && password && first.autocomplete !== "new-password") { if (!first.value) put(first, password); return; }
      if (first && !password) return; // Chrome can fill the password it has saved
    }
    if (Date.now() < until) setTimeout(step, 400);
  };
  step();
}
