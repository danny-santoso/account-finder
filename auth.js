// Signs in to Google in its own window, so Chrome itself does not need a Google account.
// The access token lasts about an hour. It is kept in chrome.storage.session: memory only, invisible to websites, gone when Chrome closes.
const SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const clientId = () => chrome.runtime.getManifest().oauth2.client_id;
export const needsSetup = () => clientId().startsWith("PASTE_");

/** Read Google's answer from the address it sends the window back to. */
export function readAnswer(address, state, now = Date.now()) {
  const url = new URL(address), a = new URLSearchParams(url.hash.slice(1) || url.search);
  if (a.get("state") !== state) throw new Error("The answer did not match the request.");
  if (a.get("error")) throw new Error(a.get("error") === "access_denied" ? "Access was not approved." : `Google answered “${a.get("error").slice(0, 60)}”.`);
  const token = a.get("access_token"), seconds = Number(a.get("expires_in"));
  if (!token || !(seconds > 0)) throw new Error("Google did not give access.");
  if (!(a.get("scope") ?? "").split(" ").includes(SCOPE)) throw new Error("Permission to read Gmail was not ticked.");
  return {token, until: now + (seconds - 60) * 1000};
}

async function ask(interactive, me) {
  const state = crypto.randomUUID(), url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({client_id: clientId(), redirect_uri: chrome.identity.getRedirectURL(), response_type: "token", scope: SCOPE, state,
    ...(me && {login_hint: me}), ...(interactive ? (me ? {} : {prompt: "select_account"}) : {prompt: "none"})});
  const answer = await chrome.identity.launchWebAuthFlow({url: url.href, interactive, ...(!interactive && {abortOnLoadForNonInteractive: false, timeoutMsForNonInteractive: 15000})});
  const access = readAnswer(answer ?? "", state);
  await chrome.storage.session.set({access});
  return access.token;
}

let renewing = null; // requests that find the token expired share one renewal
const renew = me => renewing ??= ask(false, me).finally(() => { renewing = null; });

export const auth = {
  /** A working token. Only an interactive call may open a window. */
  async token(interactive = false) {
    const {access} = await chrome.storage.session.get("access"), {me} = await chrome.storage.local.get("me");
    if (access && Date.now() < access.until) return access.token;
    if (me) try { return await renew(me); } catch { /* Google wants the user to confirm */ }
    if (!interactive) throw new Error("Google sign-in has expired. Scan again to sign in.");
    try { return await ask(true, me); } catch (e) { throw new Error(`Google sign-in did not finish: ${e.message}`); }
  },
  async drop(token) {
    const {access} = await chrome.storage.session.get("access");
    if (access?.token === token) await chrome.storage.session.remove("access"); // not a newer one
  },
};
