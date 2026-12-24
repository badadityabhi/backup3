# Emergency Contact Backup & Cloud Sync

A responsive Firebase website for securely backing up, searching, and accessing personal contacts from any device. It includes email/password authentication with unique custom User IDs, private per-user Firestore storage, manual contact management, VCF/CSV import, Google People API OAuth sync, emergency contact actions, account deletion, and secure password recovery.

## Project structure

```text
public/
  index.html                 Landing page
  signup.html                Registration and email verification
  login.html                 Login
  forgot-password.html       Password reset request
  reset-password.html        Firebase reset action handler
  verify-email.html          Firebase email verification handler
  dashboard.html             Emergency dashboard
  contacts.html              Search/filter/sort contacts
  emergency.html             Emergency contact actions
  add-contact.html           Add/edit contact
  import.html                VCF/CSV preview and import
  google-sync.html           Google OAuth and sync settings
  profile.html               Profile settings
  security.html              Password/account security
  assets/css/styles.css      Responsive application theme
  assets/js/firebase-config.js
  assets/js/app.js           Shared shell/auth helpers
  assets/js/auth.js          Registration/login/reset/verification
  assets/js/dashboard.js
  assets/js/contacts.js
  assets/js/emergency.js
  assets/js/contact-form.js
  assets/js/import.js
  assets/js/google-sync.js
  assets/js/profile.js
  assets/js/security.js
  firebase-config.example.json

functions/
  index.js                   OAuth, sync, disconnect, account deletion
  package.json
  .env.example

firestore.rules               Per-user Firestore security
firebase.json                 Hosting, Functions, and rewrites
.firebaserc.example           Firebase project alias example
scripts/setup-config.ps1      Creates public/firebase-config.json
```

## Development phases

1. **Project structure and UI:** `public/` contains separate responsive HTML/CSS files and reusable JavaScript modules.
2. **Firebase configuration:** `firebase-config.example.json`, `scripts/setup-config.ps1`, and `firebase.json`.
3. **Authentication:** `auth.js` implements registration with a unique custom User ID, login with either email or User ID, email verification, password reset, persistent browser login, and secure logout. Existing accounts can set a User ID once from Profile Settings.
4. **Contact database:** `firestore.rules` isolates every user's contacts. Contacts live at `users/{uid}/contacts/{contactId}`.
5. **Manual contact management:** `contacts.js` and `contact-form.js` implement search, sort, filters, add/edit/delete, delete-all confirmation with password reauthentication, favourites, emergency flags, and priority.
6. **Google OAuth:** `functions/index.js` creates OAuth URLs, validates one-time state, exchanges authorization codes, and stores encrypted tokens in `users/{uid}/googleSecrets/primary`.
7. **Initial import:** `syncGoogleContacts` performs a full People API connection list on first sync.
8. **Automatic/manual synchronization:** `scheduledGoogleSync` runs every six hours and uses the same incremental sync logic as Sync Now. Google API does not provide a universally applicable real-time notification mechanism, so the app does not claim instant sync.
9. **VCF/CSV import:** `import.js` previews contacts, detects likely duplicates, lets the user select records, and imports in batched writes.
10. **Emergency dashboard:** `dashboard.js` and `emergency.js` show backup statistics and user-initiated call/email/copy/SMS actions.
11. **Security:** `firestore.rules`, server-side token encryption, rate limiting, auth checks, reauthentication for password/account deletion, and server-only token documents.
12. **Hosting/deployment:** `firebase.json` serves static files and rewrites `/googleOAuthCallback` to the backend callback.
13. **User ID login:** `resolveUserId` is an unauthenticated callable function that resolves a reserved User ID to the account email so Firebase Authentication can complete the password login.

## Prerequisites

- Node.js 20
- Firebase CLI: `npm install -g firebase-tools`
- A Firebase project with billing enabled for Cloud Functions external network access
- A Google Cloud project linked to the Firebase project

## 1. Create the Firebase project

1. Create a Firebase project.
2. In Firebase Console, enable **Authentication -> Sign-in method -> Email/Password**.
3. Create a **Firestore Database**.
4. Add a Firebase **Web App**.
5. Copy the web app configuration.

Copy the project alias:

```powershell
Copy-Item .firebaserc.example .firebaserc
```

Edit `.firebaserc` and replace `YOUR_FIREBASE_PROJECT_ID`.

Create `public/firebase-config.json`:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-config.ps1
```

The script asks for the Firebase web app values. It does not write service-account credentials or OAuth secrets.

## 2. Configure Google OAuth

1. Open Google Cloud Console for the linked project.
2. Enable the **Google People API**.
3. Configure the OAuth consent screen. Add your email as a test user while the app is in testing mode.
4. Create an OAuth 2.0 **Web application** client.
5. Add this authorized redirect URI:

```text
https://YOUR_FIREBASE_PROJECT_ID.web.app/googleOAuthCallback
```

If you use a custom domain, use `https://YOUR_DOMAIN/googleOAuthCallback` and add that exact URI to the OAuth client.

Create `functions/.env` from the example:

```powershell
Copy-Item functions\.env.example functions\.env
```

Replace `YOUR_FIREBASE_PROJECT_ID` in `GOOGLE_OAUTH_REDIRECT_URI` and `GOOGLE_APP_URL`.

Set these secret values:

```powershell
firebase functions:secrets:set GOOGLE_OAUTH_CLIENT_ID
firebase functions:secrets:set GOOGLE_OAUTH_CLIENT_SECRET
firebase functions:secrets:set TOKEN_ENCRYPTION_KEY
```

`TOKEN_ENCRYPTION_KEY` must be a random 32-byte value. Generate a base64 key with:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Use the output as the secret. The backend derives a 32-byte key and encrypts OAuth tokens with AES-256-GCM. The frontend never receives OAuth tokens.

## 3. Install and deploy

```powershell
cd functions
npm install
cd ..
firebase login
firebase use YOUR_FIREBASE_PROJECT_ID
firebase deploy --only firestore:rules,functions,hosting
```

The first Functions deployment may require a Blaze billing account. Google People API calls require outbound networking. Firebase Hosting, Authentication, and limited Firestore usage may remain within free-tier quotas, but usage beyond quotas requires billing.

## 4. Test the application

### Authentication

1. Open `https://YOUR_PROJECT_ID.web.app/signup.html`.
2. Register a new account.
3. Confirm the verification email.
4. Log out and log back in.
5. Use Forgot Password and verify the reset link.
6. Change the password in Security Settings.

### Contacts

1. Add a contact manually.
2. Search by name, phone, email, or company.
3. Mark it favourite/emergency and verify filters.
4. Edit and delete it.
5. Import a small VCF and CSV file, review duplicates, and import selected records.

### Google sync

1. Open Google Sync.
2. Connect Google Account and complete Google's OAuth screen.
3. Return to the page and click Sync Now.
4. Add/change/delete a contact in Google Contacts, then click Sync Now again.
5. Confirm deleted Google contacts remain in the backup and are marked as deleted from Google.
6. Disconnect Google and confirm backup contacts remain.

### Security

1. Create two accounts and verify that account A cannot see account B's contacts.
2. Confirm `users/{uid}/googleSecrets/primary` is not readable through the browser.
3. Try an invalid/expired OAuth state and confirm the callback redirects safely.
4. Test account deletion and confirm auth, contacts, profile, preferences, connection, and secrets are removed.

## Data model

```text
users/{uid}
users/{uid}/profile/info
users/{uid}/preferences/settings
users/{uid}/contacts/{contactId}
users/{uid}/googleConnections/primary
users/{uid}/googleSecrets/primary              server-only
userIds/{customUserId}                          uid reservation
googleOAuthStates/{state}                       server-only
rateLimits/{uid_action}                         server-only
```

Google connection status is readable only by its owning authenticated user. OAuth token secrets are denied by Firestore rules. Cloud Functions use the Firebase Admin SDK and never expose refresh/access tokens to frontend code.

## Synchronization behavior

- First sync: full People API list and a stored `syncToken`.
- Later sync: incremental People API request using the stored token.
- Expired incremental sync token: the backend clears it and automatically performs a full synchronization.
- Automatic sync: `scheduledGoogleSync` runs every six hours on Cloud Scheduler.
- Created/changed contacts: created or updated in the user's private contacts collection.
- Deleted contacts: marked `isDeletedFromGoogle=true`; the backup record is retained.
- Google API change notifications are not universally available for all account changes, so the scheduled job is periodic and manual Sync Now remains available.

## Operational notes

- Firebase Hosting serves HTTPS.
- Cloud Functions enforce authentication and per-user rate limits.
- `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, and `TOKEN_ENCRYPTION_KEY` are deployed as secrets, not frontend configuration.
- The Firebase web configuration is public by design and is not a private credential.
- Do not commit `public/firebase-config.json`, `.firebaserc`, `functions/.env`, or secret values.
- Google OAuth test-mode applications require test users until the consent screen is published.
