import { getFirebase } from "./firebase-config.js";
import {
  initializeShell,
  requireAuth,
  escapeHtml,
  showToast,
  resendVerificationEmail,
} from "./app.js";

await initializeShell();
const user = await requireAuth();
const { db } = await getFirebase();
const {
  collection,
  getDocs,
  doc,
  writeBatch,
  serverTimestamp,
} = await import(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js"
);

document.querySelector("#resend-verification")?.addEventListener("click", resendVerificationEmail);

const fileInput = document.querySelector("#contact-file");
const dropZone = document.querySelector("#drop-zone");
const previewSection = document.querySelector("#preview-section");
const previewBody = document.querySelector("#preview-body");
const previewSummary = document.querySelector("#preview-summary");
const selectAll = document.querySelector("#select-all");
const importButton = document.querySelector("#import-selected");
const progress = document.querySelector("#import-progress");
const progressBar = document.querySelector("#progress-bar");
const progressLabel = document.querySelector("#progress-label");
const summary = document.querySelector("#import-summary");

let parsedContacts = [];

dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropZone.classList.add("dragging");
});
dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragging"));
dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropZone.classList.remove("dragging");
  if (event.dataTransfer.files[0]) loadFile(event.dataTransfer.files[0]);
});
fileInput.addEventListener("change", () => {
  if (fileInput.files[0]) loadFile(fileInput.files[0]);
});

async function loadFile(file) {
  const name = file.name.toLowerCase();
  if (!name.endsWith(".vcf") && !name.endsWith(".vcard") && !name.endsWith(".csv")) {
    showToast("Choose a VCF, vCard, or CSV file.", "error");
    return;
  }
  let text;
  try {
    text = await readFileAsText(file);
  } catch (error) {
    console.error("Contact file read failed:", error);
    showToast("The contact file could not be read.", "error");
    return;
  }

  try {
    parsedContacts =
      name.endsWith(".csv") ? parseCsv(text) : parseVcard(text);
    if (!parsedContacts.length) {
      showToast("No contacts were found in that file.", "error");
      return;
    }
    await markDuplicates();
    renderPreview();
  } catch (error) {
    console.error("Contact file processing failed:", error);
    showToast("The contacts could not be checked for duplicates.", "error");
  }
}

async function readFileAsText(file) {
  if (typeof file.text === "function") {
    try {
      return await file.text();
    } catch {
      // Fall back for browsers that expose file.text but cannot read the file.
    }
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result || "")));
    reader.addEventListener("error", () => reject(reader.error));
    reader.addEventListener("abort", () => reject(new Error("File reading was aborted.")));
    reader.readAsText(file);
  });
}

function cleanValue(value) {
  return String(value || "")
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

function parseVcard(text) {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const unfolded = normalized.replace(/\n[ \t]/g, "");
  const cards = unfolded.split(/END:VCARD/i).filter((card) => /BEGIN:VCARD/i.test(card));
  return cards.map((card) => {
    const fields = {};
    card
      .split("\n")
      .filter((line) => line && !/^BEGIN:VCARD/i.test(line))
      .forEach((line) => {
        const separator = line.indexOf(":");
        if (separator < 0) return;
        const header = line.slice(0, separator).toUpperCase();
        const value = cleanValue(line.slice(separator + 1));
        const key = header.split(";")[0];
        if (!fields[key]) fields[key] = [];
        fields[key].push(value);
      });
    const fullName = fields.FN?.[0] || fields.N?.[0] || "";
    const phone = fields.TEL?.[0] || "";
    const email = fields.EMAIL?.[0] || "";
    const company = fields.ORG?.[0]?.split(";")[0] || "";
    const address = fields.ADR?.[0] || "";
    const notes = fields.NOTE?.[0] || "";
    return {
      fullName,
      phoneNumber: phone,
      emailAddress: email,
      phoneNumbers: fields.TEL || [],
      emailAddresses: fields.EMAIL || [],
      company,
      address,
      notes,
      source: "file_upload",
      selected: true,
      duplicate: false,
    };
  }).filter((contact) => contact.fullName);
}

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      row.push(value);
      value = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(value);
      rows.push(row);
      row = [];
      value = "";
    } else {
      value += char;
    }
  }
  if (value || row.length) {
    row.push(value);
    rows.push(row);
  }
  return rows;
}

function parseCsv(text) {
  const rows = parseCsvRows(text.replace(/^\uFEFF/, ""));
  if (rows.length < 2) return [];
  const headers = rows[0].map((header) => header.trim().toLowerCase());
  const findExact = (...names) =>
    headers.findIndex((header) => names.includes(header));
  const findContains = (...names) =>
    headers.findIndex((header) =>
      names.some((name) => header.includes(name))
    );
  const nameIndex = findExact("full name", "display name", "name");
  const firstIndex = findExact("first name");
  const lastIndex = findExact("last name");
  const phoneIndex =
    findExact("phone", "phone number", "mobile") >= 0
      ? findExact("phone", "phone number", "mobile")
      : findContains("phone", "mobile");
  const emailIndex =
    findExact("email", "email address") >= 0
      ? findExact("email", "email address")
      : findContains("email");
  const companyIndex =
    findExact("company", "organization") >= 0
      ? findExact("company", "organization")
      : findContains("company", "organization");
  const addressIndex =
    findExact("address") >= 0 ? findExact("address") : findContains("address");
  const notesIndex =
    findExact("notes", "note") >= 0
      ? findExact("notes", "note")
      : findContains("notes", "note");
  return rows.slice(1).map((row) => {
    const fullName =
      (nameIndex >= 0 ? row[nameIndex] : "") ||
      [firstIndex >= 0 ? row[firstIndex] : "", lastIndex >= 0 ? row[lastIndex] : ""]
        .filter(Boolean)
        .join(" ")
        .trim();
    const phone = phoneIndex >= 0 ? row[phoneIndex] : "";
    const email = emailIndex >= 0 ? row[emailIndex] : "";
    return {
      fullName: fullName.trim(),
      phoneNumber: phone.trim(),
      emailAddress: email.trim(),
      phoneNumbers: phone ? [phone.trim()] : [],
      emailAddresses: email ? [email.trim()] : [],
      company: companyIndex >= 0 ? row[companyIndex].trim() : "",
      address: addressIndex >= 0 ? row[addressIndex].trim() : "",
      notes: notesIndex >= 0 ? row[notesIndex].trim() : "",
      source: "file_upload",
      selected: true,
      duplicate: false,
    };
  }).filter((contact) => contact.fullName);
}

function normalizeMatch(value) {
  return String(value || "").toLowerCase().replace(/[^\w@.+]/g, "");
}

async function markDuplicates() {
  const snapshot = await getDocs(collection(db, `users/${user.uid}/contacts`));
  const existing = snapshot.docs.map((item) => item.data());
  const phones = new Set(
    existing.map((contact) => normalizeMatch(contact.phoneNumber)).filter(Boolean)
  );
  const emails = new Set(
    existing.map((contact) => normalizeMatch(contact.emailAddress)).filter(Boolean)
  );
  parsedContacts.forEach((contact) => {
    contact.duplicate =
      phones.has(normalizeMatch(contact.phoneNumber)) ||
      emails.has(normalizeMatch(contact.emailAddress));
    contact.selected = !contact.duplicate;
  });
}

function renderPreview() {
  previewSection.hidden = false;
  const duplicates = parsedContacts.filter((contact) => contact.duplicate).length;
  previewSummary.textContent = `${parsedContacts.length} contact(s) found; ${duplicates} possible duplicate(s).`;
  previewBody.innerHTML = parsedContacts
    .map(
      (contact, index) => `
        <tr>
          <td><input type="checkbox" data-index="${index}" ${contact.selected ? "checked" : ""}></td>
          <td>${escapeHtml(contact.fullName)}</td>
          <td>${escapeHtml(contact.phoneNumber)}</td>
          <td>${escapeHtml(contact.emailAddress)}</td>
          <td>${escapeHtml(contact.company)}</td>
          <td>${contact.duplicate ? "<strong>Possible duplicate</strong>" : "No duplicate"}</td>
        </tr>
      `
    )
    .join("");
  previewBody.querySelectorAll("[data-index]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      parsedContacts[Number(checkbox.dataset.index)].selected = checkbox.checked;
    });
  });
}

selectAll.addEventListener("change", () => {
  previewBody.querySelectorAll("[data-index]").forEach((checkbox) => {
    checkbox.checked = selectAll.checked;
    parsedContacts[Number(checkbox.dataset.index)].selected = selectAll.checked;
  });
});

importButton.addEventListener("click", async () => {
  const selected = parsedContacts.filter((contact) => contact.selected);
  if (!selected.length) {
    showToast("Select at least one contact.", "error");
    return;
  }
  importButton.disabled = true;
  progress.hidden = false;
  let imported = 0;
  try {
    for (let index = 0; index < selected.length; index += 450) {
      const chunk = selected.slice(index, index + 450);
      const batch = writeBatch(db);
      chunk.forEach((contact) => {
        const ref = doc(collection(db, `users/${user.uid}/contacts`));
        batch.set(ref, {
          fullName: contact.fullName,
          phoneNumber: contact.phoneNumber,
          emailAddress: contact.emailAddress,
          phoneNumbers: contact.phoneNumbers,
          emailAddresses: contact.emailAddresses,
          company: contact.company,
          address: contact.address,
          notes: contact.notes,
          profilePictureUrl: "",
          source: "file_upload",
          isFavourite: false,
          isEmergency: false,
          priority: "normal",
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      imported += chunk.length;
      const percent = Math.round((imported / selected.length) * 100);
      progressBar.style.width = `${percent}%`;
      progressLabel.textContent = `Imported ${imported} of ${selected.length}`;
    }
    summary.hidden = false;
    summary.textContent = `Import complete: ${imported} contact(s) added.`;
    showToast("Contact import complete.");
  } catch (error) {
    summary.hidden = false;
    summary.textContent = `Import stopped after ${imported} contact(s). Please try again.`;
    showToast("Contact import failed.", "error");
  } finally {
    importButton.disabled = false;
  }
});
