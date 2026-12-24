import { getFirebase } from "./firebase-config.js";
import {
  initializeShell,
  requireAuth,
  formatDate,
  escapeHtml,
  safeImageUrl,
  resendVerificationEmail,
} from "./app.js";

await initializeShell();
const user = await requireAuth();
const { db } = await getFirebase();
const { collection, doc, onSnapshot } = await import(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js"
);

document.querySelector("#resend-verification")?.addEventListener("click", async () => {
  await resendVerificationEmail();
});

let contacts = [];
const contactsRef = collection(db, `users/${user.uid}/contacts`);
onSnapshot(contactsRef, (snapshot) => {
  contacts = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
  renderDashboard();
});

onSnapshot(doc(db, `users/${user.uid}/googleConnections/primary`), (snapshot) => {
  const connection = snapshot.exists() ? snapshot.data() : null;
  renderStats(connection);
});

function renderDashboard() {
  const connection = window.__googleConnection || null;
  renderStats(connection);
  const recent = [...contacts]
    .sort((a, b) => (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0))
    .slice(0, 6);
  const container = document.querySelector("#recent-contacts");
  container.innerHTML = recent.length
    ? recent.map(contactCard).join("")
    : '<div class="empty-state">No contacts saved yet.</div>';
}

function renderStats(connection) {
  window.__googleConnection = connection;
  const emergency = contacts.filter((contact) => contact.isEmergency).length;
  const google = contacts.filter((contact) => contact.source === "google").length;
  const latest = contacts.reduce(
    (value, contact) =>
      (contact.updatedAt?.toMillis?.() || 0) > (value?.toMillis?.() || 0)
        ? contact.updatedAt
        : value,
    null
  );
  const connected = connection?.status === "connected";
  const syncDate = connection?.lastSyncAt || latest;
  document.querySelector("#stats").innerHTML = `
    <article class="stat-card"><small>Total saved contacts</small><strong>${contacts.length}</strong></article>
    <article class="stat-card"><small>Emergency contacts</small><strong>${emergency}</strong></article>
    <article class="stat-card"><small>Google contacts</small><strong>${google}</strong></article>
    <article class="stat-card"><small>Google connection</small><strong>${connected ? "Connected" : "Not connected"}</strong><small>Last backup: ${formatDate(syncDate)}</small></article>
  `;
}

function contactCard(contact) {
  const initials = (contact.fullName || "?")
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const picture = safeImageUrl(contact.profilePictureUrl);
  return `
    <article class="contact-card">
      <div class="contact-card-header">${picture ? `<img class="avatar" src="${escapeHtml(picture)}" alt="">` : `<span class="avatar">${escapeHtml(initials)}</span>`}<div><h3>${escapeHtml(contact.fullName)}</h3><small class="muted">${escapeHtml(contact.source || "manual")}</small></div></div>
      <p>${escapeHtml(contact.phoneNumber || "No phone")}</p>
      <p>${escapeHtml(contact.emailAddress || "No email")}</p>
      <a class="small-button" href="add-contact.html?id=${encodeURIComponent(contact.id)}">View / edit</a>
    </article>
  `;
}
