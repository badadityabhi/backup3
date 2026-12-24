import { getFirebase } from "./firebase-config.js";
import {
  initializeShell,
  requireAuth,
  escapeHtml,
  safeImageUrl,
  showToast,
  resendVerificationEmail,
} from "./app.js";

await initializeShell();
const user = await requireAuth();
const { db } = await getFirebase();
const {
  collection,
  onSnapshot,
  doc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} = await import(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js"
);

document.querySelector("#resend-verification")?.addEventListener("click", resendVerificationEmail);

let contacts = [];
const grid = document.querySelector("#contact-grid");
const search = document.querySelector("#contact-search");
const filter = document.querySelector("#contact-filter");
const sort = document.querySelector("#contact-sort");

onSnapshot(collection(db, `users/${user.uid}/contacts`), (snapshot) => {
  contacts = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
  render();
});

function normalized(value) {
  return String(value || "").toLowerCase();
}

function render() {
  const query = normalized(search.value);
  const selectedFilter = filter.value;
  let filtered = contacts.filter((contact) => {
    const matchesSearch =
      !query ||
      [contact.fullName, contact.phoneNumber, contact.emailAddress, contact.company]
        .some((value) => normalized(value).includes(query));
    const matchesFilter =
      selectedFilter === "all" ||
      (selectedFilter === "emergency" && contact.isEmergency) ||
      (selectedFilter === "favorite" && contact.isFavourite) ||
      (selectedFilter === "google" && contact.source === "google") ||
      (selectedFilter === "manual" &&
        (!contact.source || contact.source === "manual"));
    return matchesSearch && matchesFilter;
  });

  filtered.sort((a, b) => {
    if (sort.value === "recent") {
      return (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);
    }
    if (sort.value === "updated") {
      return (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0);
    }
    return (a.fullName || "").localeCompare(b.fullName || "");
  });

  grid.innerHTML = filtered.length
    ? filtered.map(contactCard).join("")
    : '<div class="empty-state">No contacts match this view.</div>';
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
    <article class="contact-card" data-id="${escapeHtml(contact.id)}">
      <div class="contact-card-header">
        ${picture ? `<img class="avatar" src="${escapeHtml(picture)}" alt="">` : `<span class="avatar">${escapeHtml(initials)}</span>`}
        <div><h3>${escapeHtml(contact.fullName)}</h3><small class="muted">${escapeHtml(contact.source || "manual")} &middot; ${escapeHtml(contact.priority || "normal")}</small></div>
      </div>
      <p>${escapeHtml(contact.phoneNumber || "No phone")}</p>
      <p>${escapeHtml(contact.emailAddress || "No email")}</p>
      <p>${escapeHtml(contact.company || "")}</p>
      ${contact.isDeletedFromGoogle ? '<p><strong>Deleted from Google; retained in backup</strong></p>' : ""}
      <div class="contact-actions">
        <button class="icon-button ${contact.isFavourite ? "active" : ""}" data-action="favorite">${contact.isFavourite ? "Favourite" : "Favourite"}</button>
        <button class="icon-button ${contact.isEmergency ? "active" : ""}" data-action="emergency">${contact.isEmergency ? "Emergency" : "Mark emergency"}</button>
        <a class="small-button" href="add-contact.html?id=${encodeURIComponent(contact.id)}">Edit</a>
        <button class="small-button" data-action="delete">Delete</button>
      </div>
    </article>
  `;
}

grid.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  const card = event.target.closest("[data-id]");
  if (!button || !card) return;
  const contact = contacts.find((item) => item.id === card.dataset.id);
  if (!contact) return;
  const ref = doc(db, `users/${user.uid}/contacts/${contact.id}`);
  try {
    if (button.dataset.action === "favorite") {
      await updateDoc(ref, {
        isFavourite: !contact.isFavourite,
        updatedAt: serverTimestamp(),
      });
    } else if (button.dataset.action === "emergency") {
      await updateDoc(ref, {
        isEmergency: !contact.isEmergency,
        updatedAt: serverTimestamp(),
      });
    } else if (button.dataset.action === "delete") {
      if (!window.confirm(`Delete ${contact.fullName}?`)) return;
      await deleteDoc(ref);
      showToast("Contact deleted.");
    }
  } catch (error) {
    showToast("The contact could not be updated.", "error");
  }
});

[search, filter, sort].forEach((element) => element.addEventListener("input", render));
