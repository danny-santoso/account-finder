# Publishing

## Before anything else

**Do not publish the password manager without an independent security review.** A mistake there exposes people's passwords.
Consider releasing account finding first and leaving out `passwords.js`, `vault.js`, `crypt.js` and `fill.js`.

## Steps

1. Remove the `key` line from `manifest.json` and upload a zip to the Chrome Web Store. The store gives it a new item ID.
2. Create a second OAuth client of type **Web application** with the redirect URI `https://<new item ID>.chromiumapp.org/`, and put
   its client ID in `manifest.json`.
3. Host a privacy policy (`PRIVACY.md` is a draft) on a domain you own.
4. In the store form, explain the optional access to all sites. Broad access usually means a longer review.
5. Submit the consent screen for **restricted scope verification**. Until it is approved, only test users can connect.
6. Ask the reviewer whether a security assessment applies. Google's verification page ties it to data reaching a server,
   which this extension does not have, but other Google pages are stricter.
7. Check current Gmail API usage limits and billing. Google has announced changes from April 1, 2027.

Do not collect users' answers to improve a shared model. Google's rules allow training on Gmail data only for that
user's own model. To improve it for everyone, add hand-written lines to `examples.js`.
