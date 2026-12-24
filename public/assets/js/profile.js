import { getFirebase } from "./firebase-config.js";
import {
  initializeShell,
  requireAuth,
  showToast,
  resendVerificationEmail,
} from "./app.js";

await initializeShell();
const user = await requireAuth();
const { auth, db } = await getFirebase();
const {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} = await import(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js"
);
const { updateProfile } = await import(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js"
);

document.querySelector("#resend-verification")?.addEventListener("click", resendVerificationEmail);

const form = document.querySelector("#profile-form");
form.elements.email.value = user.email || "";
const profileRef = doc(db, `users/${user.uid}/profile/info`);
const profile = await getDoc(profileRef);
form.elements.displayName.value =
  profile.data()?.displayName || user.displayName || "";

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const displayName = form.elements.displayName.value.trim();
  if (!displayName) {
    showToast("Display name is required.", "error");
    return;
  }
  try {
    await updateProfile(auth.currentUser, { displayName });
    await setDoc(
      profileRef,
      {
        displayName,
        email: user.email,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    document.querySelector("#topbar-name").textContent = displayName;
    showToast("Profile saved.");
  } catch (error) {
    showToast("Profile could not be saved.", "error");
  }
});
