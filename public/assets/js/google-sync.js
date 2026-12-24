import { getFirebase } from "./firebase-config.js";
import {
  initializeShell,
  requireAuth,
  formatDate,
  showToast,
  resendVerificationEmail,
} from "./app.js";

await initializeShell();
const user = await requireAuth();
const { db, functions } = await getFirebase();
const {
  doc,
  onSnapshot,
} = await import(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js"
);
const { httpsCallable } = await import(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js"
);

document.querySelector("#resend-verification")?.addEventListener("click", resendVerificationEmail);

const status = document.querySelector("#connection-status");
const accountEmail = document.querySelector("#account-email");
const lastSync = document.querySelector("#last-sync");
const syncError = document.querySelector("#sync-error");
const connectButton = document.querySelector("#connect-google");
const syncButton = document.querySelector("#sync-now");
const disconnectButton = document.querySelector("#disconnect-google");
const progress = document.querySelector("#sync-progress");
const progressBar = document.querySelector("#sync-progress-bar");
const progressLabel = document.querySelector("#sync-progress-label");

const params = new URLSearchParams(window.location.search);
if (params.get("google") === "connected") {
  showToast("Google account connected.");
}
if (params.get("google") === "error") {
  showToast("Google connection failed. Please try again.", "error");
}

onSnapshot(doc(db, `users/${user.uid}/googleConnections/primary`), (snapshot) => {
  const connection = snapshot.exists() ? snapshot.data() : null;
  const connected = connection?.status === "connected";
  status.innerHTML = `<span class="status-dot ${connected ? "success" : ""}"></span>${connected ? "Connected" : "Not connected"}`;
  accountEmail.textContent = connected
    ? `Google account: ${connection.accountEmail || "Connected"}`
    : "No Google account is connected.";
  lastSync.textContent = `Last synchronization: ${formatDate(connection?.lastSyncAt)}`;
  syncError.textContent =
    connection?.lastSyncStatus === "error"
      ? connection.lastSyncError || "The last synchronization failed."
      : "";
  connectButton.textContent = connected ? "Reconnect Google Account" : "Connect Google Account";
  syncButton.disabled = !connected;
  disconnectButton.disabled = !connected;
});

connectButton.addEventListener("click", async () => {
  connectButton.disabled = true;
  try {
    const result = await httpsCallable(functions, "googleAuthUrl")({});
    if (!result.data?.url) throw new Error("No authorization URL");
    window.location.assign(result.data.url);
  } catch (error) {
    showToast("Google authorization could not be started.", "error");
  } finally {
    connectButton.disabled = false;
  }
});

syncButton.addEventListener("click", async () => {
  syncButton.disabled = true;
  progress.hidden = false;
  progressBar.style.width = "35%";
  progressLabel.textContent = "Fetching Google Contacts changes...";
  try {
    const result = await httpsCallable(functions, "syncGoogleContacts")({});
    const data = result.data || {};
    progressBar.style.width = "100%";
    progressLabel.textContent = `Synchronized ${data.processed || 0} contact(s): ${data.created || 0} added, ${data.updated || 0} updated, ${data.deleted || 0} deleted from Google.`;
    showToast("Google Contacts synchronization complete.");
  } catch (error) {
    showToast(error?.message || "Google synchronization failed.", "error");
  } finally {
    syncButton.disabled = false;
  }
});

disconnectButton.addEventListener("click", async () => {
  if (!window.confirm("Disconnect Google Account? Imported contacts remain in your backup.")) return;
  disconnectButton.disabled = true;
  try {
    await httpsCallable(functions, "disconnectGoogle")({});
    showToast("Google account disconnected. Backup contacts were retained.");
  } catch (error) {
    showToast("Google account could not be disconnected.", "error");
  } finally {
    disconnectButton.disabled = false;
  }
});
