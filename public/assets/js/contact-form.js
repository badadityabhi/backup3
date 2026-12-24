import { getFirebase } from "./firebase-config.js";
import {
  initializeShell,
  requireAuth,
  showToast,
  resendVerificationEmail,
} from "./app.js";

await initializeShell();
const user = await requireAuth();
const { db } = await getFirebase();
const {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp,
} = await import(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js"
);

document.querySelector("#resend-verification")?.addEventListener("click", resendVerificationEmail);

const form = document.querySelector("#contact-form");
const params = new URLSearchParams(window.location.search);
const contactId = params.get("id");
let existingContact = null;

if (contactId) {
  const snapshot = await getDoc(doc(db, `users/${user.uid}/contacts/${contactId}`));
  if (snapshot.exists()) {
    existingContact = snapshot.data();
    document.querySelector("#form-title").textContent = "Edit Contact";
    Object.entries(existingContact).forEach(([key, value]) => {
      const field = form.elements[key];
      if (!field) return;
      if (field.type === "checkbox") field.checked = Boolean(value);
      else field.value = value ?? "";
    });
  } else {
    showToast("The contact could not be found.", "error");
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = {
    fullName: form.elements.fullName.value.trim(),
    phoneNumber: form.elements.phoneNumber.value.trim(),
    emailAddress: form.elements.emailAddress.value.trim(),
    profilePictureUrl: form.elements.profilePictureUrl.value.trim(),
    company: form.elements.company.value.trim(),
    address: form.elements.address.value.trim(),
    notes: form.elements.notes.value.trim(),
    priority: form.elements.priority.value,
    isFavourite: form.elements.isFavourite.checked,
    isEmergency: form.elements.isEmergency.checked,
    updatedAt: serverTimestamp(),
  };
  if (!data.fullName) {
    showToast("Full name is required.", "error");
    return;
  }
  const submit = form.querySelector("[type=submit]");
  submit.disabled = true;
  try {
    if (contactId && existingContact) {
      await updateDoc(doc(db, `users/${user.uid}/contacts/${contactId}`), data);
    } else {
      const ref = doc(db, `users/${user.uid}/contacts/${crypto.randomUUID()}`);
      await setDoc(ref, {
        ...data,
        source: "manual",
        createdAt: serverTimestamp(),
        phoneNumbers: data.phoneNumber ? [data.phoneNumber] : [],
        emailAddresses: data.emailAddress ? [data.emailAddress] : [],
        profilePictureUrl: data.profilePictureUrl,
      });
    }
    showToast("Contact saved.");
    window.setTimeout(() => window.location.replace("contacts.html"), 600);
  } catch (error) {
    console.error("Contact save failed:", error);
    const detail = error?.code
      ? ` (${error.code})`
      : error?.message
        ? ` (${error.message})`
        : "";
    showToast(`The contact could not be saved${detail}.`, "error");
  } finally {
    submit.disabled = false;
  }
});
