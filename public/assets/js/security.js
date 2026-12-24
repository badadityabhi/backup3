import { getFirebase } from "./firebase-config.js";
import {
  initializeShell,
  requireAuth,
  showToast,
  resendVerificationEmail,
} from "./app.js";

await initializeShell();
const user = await requireAuth();
const { auth, functions } = await getFirebase();
const {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  signOut,
} = await import(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js"
);
const { httpsCallable } = await import(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js"
);

document.querySelector("#resend-verification")?.addEventListener("click", resendVerificationEmail);

const passwordForm = document.querySelector("#password-form");
passwordForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const currentPassword = passwordForm.elements.currentPassword.value;
  const newPassword = passwordForm.elements.newPassword.value;
  try {
    const credential = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(auth.currentUser, credential);
    await updatePassword(auth.currentUser, newPassword);
    passwordForm.reset();
    showToast("Password changed.");
  } catch (error) {
    showToast(
      error?.code === "auth/wrong-password"
        ? "Current password is incorrect."
        : "Password could not be changed.",
      "error"
    );
  }
});

document.querySelector("#delete-account").addEventListener("click", async () => {
  const confirmed = window.confirm(
    "Permanently delete this account and every backed-up contact?"
  );
  if (!confirmed) return;
  const second = window.prompt('Type "DELETE" to confirm.');
  if (second !== "DELETE") return;
  const password = window.prompt("Enter your current password to confirm.");
  if (!password) return;
  try {
    const credential = EmailAuthProvider.credential(user.email, password);
    await reauthenticateWithCredential(auth.currentUser, credential);
    await httpsCallable(functions, "deleteUserAccount")({});
    await signOut(auth);
    window.location.replace("index.html");
  } catch (error) {
    showToast(error?.message || "Account could not be deleted.", "error");
  }
});
