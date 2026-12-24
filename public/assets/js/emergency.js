import { getFirebase } from "./firebase-config.js";
import {
  initializeShell,
  requireAuth,
  escapeHtml,
  safeImageUrl,
  phoneHref,
  mailHref,
  showToast,
  resendVerificationEmail,
} from "./app.js";

await initializeShell();
const user = await requireAuth();
const { db } = await getFirebase();
const { collection, onSnapshot } = await import(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js"
);

document.querySelector("#resend-verification")?.addEventListener("click", resendVerificationEmail);

const grid = document.querySelector("#emergency-grid");
onSnapshot(collection(db, `users/${user.uid}/contacts`), (snapshot) => {
  const contacts = snapshot.docs
    .map((item) => ({ id: item.id, ...item.data() }))
    .filter((contact) => contact.isEmergency)
    .sort((a, b) => {
      const priority = { critical: 4, high: 3, normal: 2, low: 1 };
      return (priority[b.priority] || 0) - (priority[a.priority] || 0);
    });
  grid.innerHTML = contacts.length
    ? contacts.map(contactCard).join("")
    : '<div class="empty-state">No emergency contacts have been marked yet.</div>';
});

function contactCard(contact) {
  const phone = contact.phoneNumber || "";
  const email = contact.emailAddress || "";
  const message = `Emergency: please contact me. My emergency contact is ${contact.fullName || "a saved contact"}.`;
  const picture = safeImageUrl(contact.profilePictureUrl);
  return `
    <article class="contact-card">
      <div class="contact-card-header">${picture ? `<img class="avatar" src="${escapeHtml(picture)}" alt="">` : `<span class="avatar">${escapeHtml((contact.fullName || "?")[0])}</span>`}<div><h3>${escapeHtml(contact.fullName)}</h3><small class="muted">${escapeHtml(contact.priority || "normal")} priority</small></div></div>
      <p>${escapeHtml(phone || "No phone")}</p>
      <p>${escapeHtml(email || "No email")}</p>
      <div class="contact-actions">
        ${phone ? `<a class="small-button" href="${phoneHref(phone)}">Call</a><a class="small-button" href="sms:${encodeURIComponent(phone)}?body=${encodeURIComponent(message)}">Prepare message</a><button class="small-button" data-copy="${escapeHtml(phone)}">Copy phone</button>` : ""}
        ${email ? `<a class="small-button" href="${mailHref(email)}?subject=${encodeURIComponent("Emergency contact")}&body=${encodeURIComponent(message)}">Email</a>` : ""}
      </div>
    </article>
  `;
}

grid.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-copy]");
  if (!button) return;
  try {
    await navigator.clipboard.writeText(button.dataset.copy);
    showToast("Phone number copied.");
  } catch {
    showToast("Copying is not available in this browser.", "error");
  }
});
