"use strict";

const crypto = require("crypto");
const admin = require("firebase-admin");
const { getFirestore, Timestamp, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { defineSecret } = require("firebase-functions/params");
const { google } = require("googleapis");

admin.initializeApp();

const db = getFirestore();
const GOOGLE_CLIENT_ID = defineSecret("GOOGLE_OAUTH_CLIENT_ID");
const GOOGLE_CLIENT_SECRET = defineSecret("GOOGLE_OAUTH_CLIENT_SECRET");
const TOKEN_ENCRYPTION_KEY = defineSecret("TOKEN_ENCRYPTION_KEY");

const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/contacts.readonly",
];

const PERSON_FIELDS =
  "names,phoneNumbers,emailAddresses,photos,organizations,addresses,userDefined,biographies,memberships";

function projectId() {
  return process.env.GCLOUD_PROJECT || admin.app().options.projectId;
}

function appUrl() {
  return (process.env.GOOGLE_APP_URL || `https://${projectId()}.web.app`).replace(/\/$/, "");
}

function redirectUri() {
  return (
    process.env.GOOGLE_OAUTH_REDIRECT_URI ||
    `${appUrl()}/googleOAuthCallback`
  );
}

function oauthClient() {
  return new google.auth.OAuth2(
    GOOGLE_CLIENT_ID.value(),
    GOOGLE_CLIENT_SECRET.value(),
    redirectUri()
  );
}

function encryptionKey() {
  const raw = TOKEN_ENCRYPTION_KEY.value();
  const base64 = Buffer.from(raw, "base64");
  if (base64.length === 32) return base64;
  const hex = Buffer.from(raw, "hex");
  if (hex.length === 32) return hex;
  return crypto.createHash("sha256").update(raw).digest();
}

function encryptSecret(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return JSON.stringify({
    iv: iv.toString("base64"),
    content: encrypted.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  });
}

function decryptSecret(payload) {
  const parsed = JSON.parse(payload);
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(parsed.iv, "base64")
  );
  decipher.setAuthTag(Buffer.from(parsed.tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(parsed.content, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

function requireAuth(request) {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError("unauthenticated", "Authentication is required.");
  }
  return request.auth.uid;
}

exports.resolveUserId = onCall(async (request) => {
  const userId = String(request.data?.userId || "").trim().toLowerCase();
  if (!/^[a-z0-9_]{3,30}$/.test(userId)) {
    throw new HttpsError("invalid-argument", "A valid User ID is required.");
  }

  const reservation = await db.doc(`userIds/${userId}`).get();
  if (!reservation.exists) {
    throw new HttpsError("not-found", "User ID was not found.");
  }

  const uid = reservation.data()?.uid;
  if (!uid) {
    throw new HttpsError("not-found", "User ID was not found.");
  }

  const user = await getAuth().getUser(uid);
  if (!user.email) {
    throw new HttpsError("failed-precondition", "This account has no email.");
  }

  return { email: user.email };
});

async function checkRateLimit(uid, action, limit, windowMs) {
  const ref = db.doc(`rateLimits/${uid}_${action}`);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const now = Date.now();
    const data = snapshot.exists ? snapshot.data() : {};
    const startedAt = data.startedAt?.toMillis?.() || 0;
    let count = data.count || 0;
    if (!startedAt || now - startedAt >= windowMs) {
      count = 1;
      transaction.set(ref, {
        uid,
        startedAt: Timestamp.fromMillis(now),
        count,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return;
    }
    if (count >= limit) {
      throw new HttpsError(
        "resource-exhausted",
        "Too many attempts. Please wait before trying again."
      );
    }
    transaction.set(
      ref,
      {
        uid,
        count: count + 1,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  });
}

function googleResourceId(resourceName) {
  return `google_${crypto.createHash("sha256").update(resourceName).digest("hex")}`;
}

function contactData(person) {
  const name = person.names?.[0];
  const primaryPhone = person.phoneNumbers?.[0];
  const primaryEmail = person.emailAddresses?.[0];
  const organization = person.organizations?.[0];
  const address = person.addresses?.[0];
  const photo = person.photos?.[0];
  const biography = person.biographies?.[0];

  return {
    fullName: name?.displayName || name?.unstructuredName || "Unnamed contact",
    phoneNumber: primaryPhone?.value || "",
    emailAddress: primaryEmail?.value || "",
    phoneNumbers: (person.phoneNumbers || []).map((item) => item.value).filter(Boolean),
    emailAddresses: (person.emailAddresses || []).map((item) => item.value).filter(Boolean),
    profilePictureUrl: photo?.url || "",
    company: organization?.name || "",
    jobTitle: organization?.title || "",
    address: address?.formattedValue || "",
    notes: biography?.value || "",
    source: "google",
    googleResourceName: person.resourceName,
    googleEtag: person.etag || "",
    isDeletedFromGoogle: false,
    isFavourite: false,
    isEmergency: false,
    priority: "normal",
  };
}

async function deleteCollection(collectionRef) {
  const snapshot = await collectionRef.limit(400).get();
  if (snapshot.empty) return;
  const batch = db.batch();
  snapshot.docs.forEach((doc) => batch.delete(doc.ref));
  await batch.commit();
  await deleteCollection(collectionRef);
}

async function deleteUserData(uid) {
  const userRef = db.doc(`users/${uid}`);
  const subcollections = ["contacts", "googleConnections", "googleSecrets", "profile", "preferences"];
  for (const name of subcollections) {
    await deleteCollection(userRef.collection(name));
  }
  await userRef.delete();
  const states = await db.collection("googleOAuthStates").where("uid", "==", uid).get();
  const batch = db.batch();
  states.docs.forEach((doc) => batch.delete(doc.ref));
  if (!states.empty) await batch.commit();
  const rateLimits = await db.collection("rateLimits").where("uid", "==", uid).get();
  const rateBatch = db.batch();
  rateLimits.docs.forEach((doc) => rateBatch.delete(doc.ref));
  if (!rateLimits.empty) await rateBatch.commit();
}

async function revokeGoogleToken(uid) {
  const secretDoc = await db.doc(`users/${uid}/googleSecrets/primary`).get();
  if (!secretDoc.exists) return;
  const secret = secretDoc.data();
  if (!secret.refreshTokenEncrypted) return;
  const refreshToken = decryptSecret(secret.refreshTokenEncrypted);
  const client = oauthClient();
  await client.revokeToken(refreshToken).catch(() => undefined);
}

exports.googleAuthUrl = onCall(
  { secrets: [GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET] },
  async (request) => {
    const uid = requireAuth(request);
    await checkRateLimit(uid, "googleAuthUrl", 5, 60 * 60 * 1000);
    const state = crypto.randomBytes(32).toString("hex");
    await db.doc(`googleOAuthStates/${state}`).set({
      uid,
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + 10 * 60 * 1000),
      used: false,
    });
    const client = oauthClient();
    return {
      url: client.generateAuthUrl({
        access_type: "offline",
        prompt: "consent",
        scope: GOOGLE_SCOPES,
        include_granted_scopes: true,
        state,
      }),
    };
  }
);

exports.googleOAuthCallback = onRequest(
  { secrets: [GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY] },
  async (req, res) => {
    const state = String(req.query.state || "");
    const code = String(req.query.code || "");
    const error = String(req.query.error || "");
    const redirect = (status) => {
      res.redirect(302, `${appUrl()}/google-sync.html?google=${status}`);
    };

    if (error || !state || !code) {
      redirect("error");
      return;
    }

    const stateRef = db.doc(`googleOAuthStates/${state}`);
    let uid;
    try {
      uid = await db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(stateRef);
        if (!snapshot.exists) throw new Error("invalid_state");
        const data = snapshot.data();
        if (
          data.used ||
          !data.uid ||
          !data.expiresAt ||
          data.expiresAt.toMillis() < Date.now()
        ) {
          throw new Error("invalid_state");
        }
        transaction.update(stateRef, {
          used: true,
          usedAt: FieldValue.serverTimestamp(),
        });
        return data.uid;
      });

      const client = oauthClient();
      const tokenResponse = await client.getToken(code);
      const tokens = tokenResponse.tokens;
      if (!tokens.refresh_token) {
        throw new Error("missing_refresh_token");
      }
      client.setCredentials(tokens);
      const oauth2 = google.oauth2({ version: "v2", auth: client });
      const userInfo = await oauth2.userinfo.get();
      const accountEmail = userInfo.data.email || "";

      await db.runTransaction(async (transaction) => {
        transaction.set(
          db.doc(`users/${uid}/googleSecrets/primary`),
          {
            refreshTokenEncrypted: encryptSecret(tokens.refresh_token),
            accessTokenEncrypted: encryptSecret(tokens.access_token || ""),
            tokenExpiresAt: tokens.expiry_date
              ? Timestamp.fromMillis(tokens.expiry_date)
              : null,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        transaction.set(
          db.doc(`users/${uid}/googleConnections/primary`),
          {
            provider: "google",
            accountEmail,
            status: "connected",
            connectedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
            lastSyncStatus: "not_run",
          },
          { merge: true }
        );
      });
      redirect("connected");
    } catch (err) {
      console.error("Google OAuth callback failed", err);
      redirect("error");
    }
  }
);

async function synchronizeGoogleContacts(uid) {
  const connectionRef = db.doc(`users/${uid}/googleConnections/primary`);
  const secretRef = db.doc(`users/${uid}/googleSecrets/primary`);
  const [connectionDoc, secretDoc] = await Promise.all([
    connectionRef.get(),
    secretRef.get(),
  ]);
  if (!connectionDoc.exists || !secretDoc.exists) {
    throw new HttpsError(
      "failed-precondition",
      "Connect a Google account before synchronizing."
    );
  }

  const connection = connectionDoc.data();
  const secret = secretDoc.data();
  const client = oauthClient();
  client.setCredentials({
    refresh_token: decryptSecret(secret.refreshTokenEncrypted),
    access_token: secret.accessTokenEncrypted
      ? decryptSecret(secret.accessTokenEncrypted)
      : undefined,
    expiry_date: secret.tokenExpiresAt?.toMillis?.(),
  });

  try {
    await client.getAccessToken();
    const credentials = client.credentials;
    await secretRef.set(
      {
        accessTokenEncrypted: encryptSecret(credentials.access_token || ""),
        tokenExpiresAt: credentials.expiry_date
          ? Timestamp.fromMillis(credentials.expiry_date)
          : null,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    const people = google.people({ version: "v1", auth: client });
    let syncToken = connection.syncToken || undefined;
    let pageToken;
    let nextSyncToken;
    let retryFullSync = false;
    let contactsCreated = 0;
    let contactsUpdated = 0;
    let contactsDeleted = 0;
    let processed = 0;
    const persons = [];

    do {
      retryFullSync = false;
      let response;
      try {
        response = await people.people.connections.list({
          resourceName: "people/me",
          pageSize: 1000,
          pageToken,
          personFields: PERSON_FIELDS,
          requestSyncToken: true,
          syncToken,
        });
      } catch (error) {
        if (
          syncToken &&
          (error.code === 410 || error.response?.status === 410)
        ) {
          syncToken = undefined;
          pageToken = undefined;
          nextSyncToken = undefined;
          persons.length = 0;
          retryFullSync = true;
          continue;
        }
        throw error;
      }
      const data = response.data || {};
      (data.connections || []).forEach((person) => persons.push(person));
      pageToken = data.nextPageToken;
      nextSyncToken = data.nextSyncToken || nextSyncToken;
    } while (pageToken || retryFullSync);

    for (let index = 0; index < persons.length; index += 450) {
      const chunk = persons.slice(index, index + 450);
      const refs = chunk.map((person) =>
        db.doc(`users/${uid}/contacts/${googleResourceId(person.resourceName)}`)
      );
      const snapshots = await db.getAll(...refs);
      const batch = db.batch();
      chunk.forEach((person, position) => {
        const snapshot = snapshots[position];
        const ref = refs[position];
        const deleted = person.metadata?.deleted;
        if (deleted) {
          batch.set(
            ref,
            {
              isDeletedFromGoogle: true,
              googleDeletedAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
          contactsDeleted += 1;
        } else {
          const data = contactData(person);
          if (snapshot.exists) {
            batch.set(
              ref,
              {
                ...data,
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            );
            contactsUpdated += 1;
          } else {
            batch.set(ref, {
              ...data,
              createdAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            });
            contactsCreated += 1;
          }
        }
        processed += 1;
      });
      await batch.commit();
    }

    await connectionRef.set(
      {
        status: "connected",
        syncToken: nextSyncToken || connection.syncToken || null,
        lastSyncAt: FieldValue.serverTimestamp(),
        lastSyncStatus: "success",
        lastSyncError: null,
        lastSyncCounts: {
          created: contactsCreated,
          updated: contactsUpdated,
          deleted: contactsDeleted,
        },
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    return {
      success: true,
      processed,
      created: contactsCreated,
      updated: contactsUpdated,
      deleted: contactsDeleted,
    };
  } catch (error) {
    await connectionRef.set(
      {
        lastSyncStatus: "error",
        lastSyncError: "Google synchronization failed.",
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    console.error("Google contact sync failed", error);
    throw new HttpsError(
      "internal",
      "Google synchronization failed. Reconnect your account if the problem continues."
    );
  }
}

exports.syncGoogleContacts = onCall(
  { secrets: [GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY] },
  async (request) => {
    const uid = requireAuth(request);
    await checkRateLimit(uid, "syncGoogleContacts", 12, 60 * 60 * 1000);
    return synchronizeGoogleContacts(uid);
  }
);

exports.scheduledGoogleSync = onSchedule(
  {
    schedule: "every 6 hours",
    timeZone: "Etc/UTC",
    timeoutSeconds: 540,
    secrets: [GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY],
  },
  async () => {
    const snapshot = await db
      .collectionGroup("googleConnections")
      .where("status", "==", "connected")
      .get();
    const uids = [
      ...new Set(
        snapshot.docs
          .map((document) => document.ref.parent.parent?.id)
          .filter(Boolean)
      ),
    ];
    for (let index = 0; index < uids.length; index += 10) {
      const chunk = uids.slice(index, index + 10);
      await Promise.allSettled(
        chunk.map((uid) => synchronizeGoogleContacts(uid))
      );
    }
  }
);

exports.disconnectGoogle = onCall(
  { secrets: [GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY] },
  async (request) => {
    const uid = requireAuth(request);
    await checkRateLimit(uid, "disconnectGoogle", 5, 60 * 60 * 1000);
    await revokeGoogleToken(uid);
    await db.doc(`users/${uid}/googleSecrets/primary`).delete();
    await db.doc(`users/${uid}/googleConnections/primary`).set(
      {
        status: "disconnected",
        disconnectedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        syncToken: FieldValue.delete(),
      },
      { merge: true }
    );
    return { success: true };
  }
);

exports.deleteUserAccount = onCall(
  { secrets: [GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY] },
  async (request) => {
    const uid = requireAuth(request);
    await checkRateLimit(uid, "deleteUserAccount", 3, 60 * 60 * 1000);
    await revokeGoogleToken(uid);
    await deleteUserData(uid);
    await getAuth().deleteUser(uid);
    return { success: true };
  }
);
