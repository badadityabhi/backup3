import { getFirebase } from "./firebase-config.js";
import { showToast } from "./app.js";

const {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  verifyPasswordResetCode,
  confirmPasswordReset,
  applyActionCode,
} = await Promise.all([
  import("https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js"),
]).then(([module]) => module);

const { doc, setDoc, serverTimestamp } = await import(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js"
);

async function handleSignup(form) {
  const { auth, db } = await getFirebase();
  const name = form.elements.name.value.trim();
  const email = form.elements.email.value.trim();
  const password = form.elements.password.value;
  const submit = form.querySelector("[type=submit]");
  submit.disabled = true;
  try {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(credential.user, { displayName: name });
    await setDoc(doc(db, `users/${credential.user.uid}/profile/info`), {
      displayName: name,
      email,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, `users/${credential.user.uid}/preferences/settings`), {
      theme: "light",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await sendEmailVerification(credential.user, {
      url: new URL("verify-email.html", window.location.href).href,
    });
    window.location.replace("dashboard.html");
  } catch (error) {
    showToast(authError(error), "error");
  } finally {
    submit.disabled = false;
  }
}

async function handleLogin(form) {
  const { auth } = await getFirebase();
  const email = form.elements.email.value.trim();
  const password = form.elements.password.value;
  const submit = form.querySelector("[type=submit]");
  submit.disabled = true;
  try {
    await signInWithEmailAndPassword(auth, email, password);
    window.location.replace("dashboard.html");
  } catch (error) {
    showToast(authError(error), "error");
  } finally {
    submit.disabled = false;
  }
}

async function handleForgot(form) {
  const { auth } = await getFirebase();
  const email = form.elements.email.value.trim();
  try {
    await sendPasswordResetEmail(auth, email, {
      url: new URL("reset-password.html", window.location.href).href,
    });
    showToast("If that account exists, a password reset email has been sent.");
  } catch (error) {
    showToast(authError(error), "error");
  }
}

function authError(error) {
  const code = error?.code || "";
  const messages = {
    "auth/email-already-in-use": "That email is already registered.",
    "auth/invalid-email": "Enter a valid email address.",
    "auth/weak-password": "Use a stronger password (at least 6 characters).",
    "auth/user-not-found": "No account was found for that email.",
    "auth/wrong-password": "The email or password is incorrect.",
    "auth/invalid-credential": "The email or password is incorrect.",
    "auth/too-many-requests": "Too many attempts. Please wait and try again.",
    "auth/configuration-not-found":
      "Firebase Authentication is not configured. Enable Email/Password in Firebase Console.",
    "auth/operation-not-allowed":
      "Email/Password sign-in is disabled. Enable it in Firebase Console.",
  };
  return messages[code] || "Authentication failed. Please try again.";
}

const signupForm = document.querySelector("#signup-form");
if (signupForm) {
  signupForm.addEventListener("submit", (event) => {
    event.preventDefault();
    handleSignup(signupForm);
  });
}

const loginForm = document.querySelector("#login-form");
if (loginForm) {
  loginForm.addEventListener("submit", (event) => {
    event.preventDefault();
    handleLogin(loginForm);
  });
}

const forgotForm = document.querySelector("#forgot-form");
if (forgotForm) {
  forgotForm.addEventListener("submit", (event) => {
    event.preventDefault();
    handleForgot(forgotForm);
  });
}

const resetForm = document.querySelector("#reset-form");
if (resetForm) {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("oobCode");
  const { auth } = await getFirebase();
  if (!code) {
    resetForm.hidden = true;
    document.querySelector("#reset-error").hidden = false;
  } else {
    try {
      const email = await verifyPasswordResetCode(auth, code);
      resetForm.elements.email.value = email;
      resetForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const password = resetForm.elements.password.value;
        try {
          await confirmPasswordReset(auth, code, password);
          showToast("Password reset complete. You can now log in.");
          window.setTimeout(() => window.location.replace("login.html"), 1200);
        } catch (error) {
          showToast(authError(error), "error");
        }
      });
    } catch {
      resetForm.hidden = true;
      document.querySelector("#reset-error").hidden = false;
    }
  }
}

const verifyPage = document.querySelector("#verify-email");
if (verifyPage) {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("oobCode");
  const { auth } = await getFirebase();
  if (!code) {
    verifyPage.textContent = "No verification code was provided.";
  } else {
    try {
      await applyActionCode(auth, code);
      verifyPage.textContent = "Email verified. You can now use your account.";
      window.setTimeout(() => window.location.replace("dashboard.html"), 1500);
    } catch {
      verifyPage.textContent = "This verification link is invalid or expired.";
    }
  }
}
