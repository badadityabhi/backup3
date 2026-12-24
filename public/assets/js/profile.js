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
  runTransaction,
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
const currentUserId = profile.data()?.userId || "";
form.elements.displayName.value =
  profile.data()?.displayName || user.displayName || "";
form.elements.userId.value = currentUserId;
form.elements.userId.readOnly = Boolean(currentUserId);
if (!currentUserId) {
  form.elements.userId.placeholder = "Choose a unique User ID";
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const displayName = form.elements.displayName.value.trim();
  const userId = form.elements.userId.value.trim().toLowerCase();
  if (!displayName) {
    showToast("Display name is required.", "error");
    return;
  }
  if (!currentUserId && !/^[a-z0-9_]{3,30}$/.test(userId)) {
    showToast("Use 3-30 lowercase letters, numbers, or underscores for the User ID.", "error");
    return;
  }
  try {
    await updateProfile(auth.currentUser, { displayName });
    if (currentUserId) {
      await setDoc(
        profileRef,
        {
          displayName,
          email: user.email,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } else {
      const userIdRef = doc(db, `userIds/${userId}`);
      await runTransaction(db, async (transaction) => {
        const reservation = await transaction.get(userIdRef);
        if (reservation.exists() && reservation.data()?.uid !== user.uid) {
          const error = new Error("User ID is already in use.");
          error.code = "user-id/already-in-use";
          throw error;
        }
        if (!reservation.exists()) {
          transaction.set(userIdRef, {
            uid: user.uid,
            createdAt: serverTimestamp(),
          });
        }
        transaction.set(
          profileRef,
          {
            displayName,
            userId,
            email: user.email,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      });
      form.elements.userId.readOnly = true;
      form.elements.userId.placeholder = "";
    }
    document.querySelector("#topbar-name").textContent = displayName;
    showToast("Profile saved.");
  } catch (error) {
    showToast(
      error?.code === "user-id/already-in-use"
        ? "That User ID is already in use."
        : "Profile could not be saved.",
      "error"
    );
  }
});
