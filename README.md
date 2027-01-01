# Account Finder

A Chrome extension that finds every account registered to your Gmail, including the ones you deleted or forgot about.
It can also save your logins and fill them in.

Everything runs in your browser. There is no server, and it only reads your Gmail: it can't send, change or delete email.

![The account list in light and dark mode](docs/full-view.png)

> **Status:** early version. It has been tested with made-up data and simulated websites, not yet with a real mailbox.
> The password manager has had no independent security review, so try it with unimportant passwords only.

## What it does

| Feature | What you get |
| --- | --- |
| **Find accounts** | Searches all your mail, including Spam and Trash, for sign-up, sign-in, password and deletion emails |
| **Know their status** | Registered, deleted, or needs checking, with the emails that prove it. An account you registered and then deleted is listed only as deleted |
| **Password resets and history** | Every "forgot password" email, and a month-by-month history |
| **Learns from you** | Asks about emails it isn't sure of, and applies your answer to similar ones |
| **Quiet accounts** | Lists open accounts with no email for a year or more, so you can clean up |
| **Newsletters** (optional) | Lists who sends you newsletters and opens their unsubscribe page |
| **Website reminders** (optional) | On login and sign-up pages, says if you already have an account and how you signed in |
| **Passwords** (optional) | Saves logins encrypted, then opens a site and fills them in |
| **Daily check** (optional) | Reads new Gmail once a day while Chrome is open |

<img src="docs/popup.png" width="520" alt="The popup in light and dark mode">

## Set it up

You need Google Chrome. There is nothing to build or install.

### 1. Load the extension

1. Download this repository (**Code**, then **Download ZIP**) and unzip it, or clone it. Keep the folder where it is,
   because Chrome loads the extension from there.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the folder that contains `manifest.json`.
4. Click the puzzle icon in the toolbar and pin **Account Finder**.

### 2. Connect your Gmail

Google requires every app that reads Gmail to be registered, so you create a client ID once. It takes about 10 minutes.

1. In [Google Cloud Console](https://console.cloud.google.com), create a project, then search for **Gmail API** and enable it.
2. Open **Google Auth Platform**, and fill in the app name and your email. Choose **External** as the audience.
3. Under **Audience**, keep the status as **Testing** and add your Gmail address as a test user.
4. Under **Clients**, create a client of type **Web application** and add this under **Authorized redirect URIs**:
   ```
   https://ogdfdmlgamogdojljipdagnaomecoofa.chromiumapp.org/
   ```
5. In `manifest.json`, replace `PASTE_YOUR_WEB_CLIENT_ID.apps.googleusercontent.com` with your client ID. Never add the
   client secret; the extension does not use it.
6. Click reload on Account Finder in `chrome://extensions`.
7. Open it, choose **Connect Gmail and scan**, pick your Gmail in the Google window, and approve. Chrome itself does not
   need to be signed in. A warning that the app is unverified is normal here.

Keep the tab open during the scan. Allow about 4 minutes for every 1,000 matching emails. You can pause and continue.

While the project is in **Testing**, only the test users you added can connect (up to 100), and Google asks them to approve
again every seven days.

Google gives access for about an hour at a time. The extension renews it by itself while you are signed in to that Gmail on
Google's own websites in this browser. Otherwise the daily check stops until you scan again.

**Switching from the older sign-in?** Up to version 1.9.0 the client type was **Chrome Extension**, which no longer works here:

1. In the same Google Cloud project, do steps 4 to 6 above to create and add the new client ID.
2. Choose **Scan again** and pick the same Gmail as before. Your results and saved passwords stay.
3. Once that works, you can delete the old **Chrome Extension** client. Don't delete the project.

If Google shows `redirect_uri_mismatch`, the redirect URI is not exactly the one in step 4, including the final `/`. The ID in it must
also match the one shown for Account Finder in `chrome://extensions`.

### 3. Optional extras

| To use | Do this |
| --- | --- |
| Apps where you use Sign in with Google | Open [your linked apps](https://myaccount.google.com/linkedapps), click the extension icon, then **Add these apps**. Or choose **Paste names instead**, or paste them under **Data**. To skip this, turn on **Read them automatically** under **Data**, and every scan reads the page for you |
| Website reminders, daily check | Turn them on under **Data** |
| Passwords | Create a master password under **Passwords**, then turn on **Offer to save** |

Reminders and **Offer to save** need permission to read the https sites you visit. Chrome asks when you turn them on.

### Updating

Save your client ID, replace the files in the same folder, paste the ID back, and click reload. Your results stay.
Removing the extension deletes everything, including saved passwords, so download the encrypted backup first.

## How it works

```mermaid
flowchart TD
  G[Your Gmail] -->|read-only| S[Search for account emails, page by page]
  S --> H[Read sender, subject and date]
  H --> C{What is this email?}
  C -->|you labelled it before| E[Event: registered, reset, deleted...]
  C -->|a wording rule matches| E
  C -->|the model is fairly sure| E
  C -->|not sure| Q[Ask you] --> E
  L[Apps linked to Google] --> A
  E --> A[One account per website]
  A --> R[Registered]
  A --> D[Deleted]
  A --> N[Needs checking]
```

### Finding emails

Google allows about 300 emails a minute, too few to read a whole mailbox. So the extension asks Gmail's own search for
likely emails, follows every result page, then reads only those headers. Only the newest 500 sign-in and code emails are read.

### Working out what an email means

1. **Your answer** always wins, and retrains the model.
2. **Rules** match known wording in English and Indonesian.
3. **A small model** handles wording the rules miss. It is a softmax regression text classifier, not an LLM. It trains in
   the browser in well under a second, from the examples in `examples.js` plus your own answers.
4. If the model isn't sure, it asks you under **To check**.

### Deciding the status

A welcome to a course or group on a site is not counted as a new sign-up. The newest reliable email wins. A deletion closes an account, and only a later sign-up, sign-in or password change opens it
again. Emails in Spam never open or close one, because fake "account closed" emails are common.

### Protecting passwords

![Offering to save a login, and filling it later](docs/save-and-fill.png)

- Passwords are **encrypted, not hashed**. A hash can't be turned back into a password, so it couldn't be filled in.
- Each login is encrypted with AES-256-GCM under a random key. That key is locked with your master password
  (PBKDF2-SHA-256, 600,000 rounds).
- The master password is never stored and can't be reset. If you forget it, the saved passwords are lost.
- While unlocked, the key is in memory only. It locks after 15 minutes without use and when Chrome closes.
- A shown password is hidden again after 30 seconds, or as soon as the vault locks.
- A login you were offered to save is kept in memory only, and erased after 5 minutes if you don't save it.
- The addresses of saved sites are not encrypted. The usernames and passwords are.
- A login is filled only after you click, only on the exact https site it was saved for, only in visible fields. It never
  presses the login button.

## Limits

- It can't find accounts that never emailed you, or whose emails are permanently gone.
- Gmail and Google Chrome only, one Gmail at a time. Use a separate Chrome profile for each Gmail.
- Two accounts on the same website are shown as one.
- Google has no API for the list of linked apps, so the extension reads it from Google's page. Automatic reading works only while you are signed in to that Gmail in this browser, and can stop if Google changes the page.
- Google's "You shared some Google Account data with..." notice is recognised in English only.
- An app known only by name needs its website before reminders work. Open it in the list and save the address.
- Extensions can't read passwords already saved in Chrome.

## For developers

Plain JavaScript modules, with no build step and no dependencies. Run the tests with Node 22 or newer:

```
node --test
```

| File | What it does |
| --- | --- |
| `popup.*`, `app.*`, `passwords.js` | The popup, the full view and its Passwords tab |
| `auth.js` | Google sign-in and renewing access |
| `gmail.js` | Gmail search, paging, rate limits and retries |
| `detector.js`, `model.js`, `examples.js` | Wording rules, account status and the model |
| `accounts.js`, `linked.js`, `autolinked.js`, `newsletters.js` | Building the account list, linked apps, newsletters |
| `background.js`, `site.js`, `helper.js`, `daily.js` | Icon badge, website cards and the daily check |
| `crypt.js`, `vault.js`, `fill.js` | Encryption, password storage and filling |
| `db.js`, `session.js` | Browser storage, opening the full view |

To recognise more wording, add patterns to `RULES` in `detector.js` or examples to `examples.js`.

Planning to publish it? Read [docs/publishing.md](docs/publishing.md) first. The privacy policy draft is in
[PRIVACY.md](PRIVACY.md).

The font is Nunito, under the SIL Open Font License (`fonts/OFL.txt`).
