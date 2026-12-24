import { getFirebase } from "./firebase-config.js";

const THEME_STORAGE_KEY = "emergency-backup-theme";

export function applyTheme(theme) {
  const resolvedTheme = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = resolvedTheme;
  document.documentElement.style.colorScheme = resolvedTheme;
  return resolvedTheme;
}

export function initializeTheme() {
  const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
  return applyTheme(savedTheme);
}

function updateThemeToggle(button, theme) {
  const isDark = theme === "dark";
  button.textContent = isDark ? "☀️" : "🌙";
  button.setAttribute(
    "aria-label",
    isDark ? "Switch to light theme" : "Switch to dark theme"
  );
  button.title = isDark ? "Light theme" : "Dark theme";
}

export function showToast(message, type = "success") {
  let toast = document.querySelector(".toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.className = "toast";
    document.body.append(toast);
  }
  toast.textContent = message;
  toast.dataset.type = type;
  toast.classList.add("is-visible");
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.remove("is-visible"), 3800);
}

export function formatDate(value) {
  if (!value) return "Never";
  const date =
    value?.toDate?.() ||
    (typeof value === "string" ? new Date(value) : value);
  return Number.isNaN(date.getTime())
    ? "Never"
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function phoneHref(value) {
  return `tel:${String(value || "").replace(/[^\d+]/g, "")}`;
}

export function safeImageUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

export function mailHref(value) {
  return `mailto:${encodeURIComponent(String(value || ""))}`;
}

export async function requireAuth() {
  const { auth } = await getFirebase();
  const { onAuthStateChanged } = await import(
    "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js"
  );
  return new Promise((resolve, reject) => {
    let unsubscribe = () => {};
    unsubscribe = onAuthStateChanged(auth, (user) => {
      unsubscribe();
      if (!user) {
        window.location.replace("login.html");
        reject(new Error("Authentication required."));
        return;
      }
      resolve(user);
    });
  });
}

export async function initializeShell() {
  initializeTheme();
  const { auth } = await getFirebase();
  const { signOut } = await import(
    "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js"
  );
  const sidebar = document.querySelector("#sidebar");
  const topbar = document.querySelector("#topbar");
  if (!sidebar || !topbar) return;

  const page = document.body.dataset.page;
  const navItems = [
    ["dashboard", "Dashboard", "dashboard.html", "grid"],
    ["contacts", "All Contacts", "contacts.html", "users"],
    ["emergency", "Emergency", "emergency.html", "shield"],
    ["import", "Import Contacts", "import.html", "upload"],
    ["google", "Google Sync", "google-sync.html", "sync"],
    ["profile", "Profile", "profile.html", "user"],
    ["security", "Security", "security.html", "lock"],
  ];

  sidebar.innerHTML = `
    <a class="brand" href="dashboard.html">
      <span class="brand-mark">EC</span>
      <span>Emergency Backup</span>
    </a>
    <button class="sidebar-close" aria-label="Close navigation">&times;</button>
    <nav aria-label="Primary navigation">
      ${navItems
        .map(
          ([key, label, href, icon]) =>
            `<a href="${href}" class="nav-link ${page === key ? "active" : ""}" data-icon="${icon}">
              <span>${label}</span>
            </a>`
        )
        .join("")}
    </nav>
    <button class="button button-ghost logout-button">Log out</button>
  `;

  topbar.innerHTML = `
    <button class="menu-button" aria-label="Open navigation">☰</button>
    <div>
      <strong id="topbar-name">My account</strong>
      <small id="topbar-email"></small>
    </div>
    <button class="theme-toggle" type="button"></button>
  `;

  const user = await requireAuth();
  document.querySelector("#topbar-name").textContent =
    user.displayName || "My account";
  document.querySelector("#topbar-email").textContent = user.email || "";

  const verificationBanner = document.querySelector("#verification-banner");
  if (verificationBanner && !user.emailVerified) {
    verificationBanner.hidden = false;
  }

  sidebar.querySelector(".sidebar-close").addEventListener("click", () =>
    document.body.classList.remove("nav-open")
  );
  topbar.querySelector(".menu-button").addEventListener("click", () =>
    document.body.classList.add("nav-open")
  );
  const themeToggle = topbar.querySelector(".theme-toggle");
  updateThemeToggle(themeToggle, document.documentElement.dataset.theme);
  themeToggle.addEventListener("click", () => {
    const nextTheme =
      document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(nextTheme);
    window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    updateThemeToggle(themeToggle, nextTheme);
  });
  sidebar.querySelector(".logout-button").addEventListener("click", async () => {
    await signOut(auth);
    window.location.replace("login.html");
  });
}

export async function resendVerificationEmail() {
  const { auth } = await getFirebase();
  const { sendEmailVerification } = await import(
    `https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js`
  );
  await sendEmailVerification(auth.currentUser, {
    url: new URL("verify-email.html", window.location.href).href,
  });
  showToast("Verification email sent.");
}
