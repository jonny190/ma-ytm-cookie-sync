import { DEFAULT_SETTINGS, loadSettings } from "./lib/sync.js";
import { containerOptions, DEFAULT_STORE_ID, isContainerStore } from "./lib/store.js";
import { httpBaseFor } from "./lib/ma-client.js";

const $ = (id) => document.getElementById(id);
const statusBox = $("status");

function showStatus(message, ok) {
  statusBox.hidden = false;
  statusBox.textContent = message;
  statusBox.classList.toggle("ok", ok === true);
  statusBox.classList.toggle("bad", ok === false);
}

function readForm() {
  return {
    maUrl: $("maUrl").value.trim().replace(/\/+$/, ""),
    token: $("token").value.trim(),
    cookieStoreId: $("container").value,
    allowDefaultStore: $("allowDefaultStore").checked,
    usernameOverride: $("usernameOverride").value.trim(),
    instanceId: $("instanceId").value.trim(),
    poTokenServerUrl: $("poTokenServerUrl").value.trim(),
    previewItemId: $("previewItemId").value.trim() || DEFAULT_SETTINGS.previewItemId
  };
}

function validate(settings) {
  if (!settings.maUrl) return "Enter the Music Assistant URL.";
  try {
    httpBaseFor(settings.maUrl);
  } catch {
    return "The Music Assistant URL is not a valid http or https URL.";
  }
  if (!settings.token) return "Paste the long-lived API token.";
  if (!isContainerStore(settings.cookieStoreId) && !settings.allowDefaultStore) {
    return "Choose a dedicated container, or tick the override if you really want the default store.";
  }
  return null;
}

async function populateContainers(selected) {
  const select = $("container");
  select.textContent = "";
  let identities = [];
  try {
    identities = await browser.contextualIdentities.query({});
  } catch (error) {
    showStatus(`Could not list containers: ${error.message}. Container tabs may be disabled in Firefox.`, false);
  }
  for (const option of containerOptions(identities)) {
    const el = document.createElement("option");
    el.value = option.storeId;
    el.textContent = option.label;
    select.appendChild(el);
  }
  select.value = selected && [...select.options].some((o) => o.value === selected) ? selected : DEFAULT_STORE_ID;
}

// Must be called synchronously inside a click handler, before any await:
// Firefox only allows permissions.request while the user gesture is live.
// Firefox returns true without prompting when the origins are already granted,
// so no separate permissions.contains check is needed (that await would lose
// the gesture).
function requestHostPermission(maUrl) {
  const origin = new URL(httpBaseFor(maUrl)).origin + "/*";
  const origins = [origin, "*://*.youtube.com/*", "*://*.google.com/*"];
  return browser.permissions.request({ origins });
}

async function load() {
  const settings = await loadSettings(browser.storage.local);
  $("maUrl").value = settings.maUrl || "";
  $("token").value = settings.token || "";
  $("allowDefaultStore").checked = settings.allowDefaultStore === true;
  $("usernameOverride").value = settings.usernameOverride || "";
  $("instanceId").value = settings.instanceId || "";
  $("poTokenServerUrl").value = settings.poTokenServerUrl || "";
  $("previewItemId").value = settings.previewItemId || DEFAULT_SETTINGS.previewItemId;
  await populateContainers(settings.cookieStoreId);
}

$("save").addEventListener("click", async () => {
  const settings = readForm();
  const problem = validate(settings);
  if (problem) return showStatus(problem, false);
  // Kick off the permission request synchronously, while the click gesture is still valid.
  let permissionPromise;
  try {
    permissionPromise = requestHostPermission(settings.maUrl);
  } catch (error) {
    return showStatus(`Permission request failed: ${error.message}`, false);
  }
  let granted = false;
  try {
    granted = await permissionPromise;
  } catch (error) {
    return showStatus(`Permission request failed: ${error.message}`, false);
  }
  await browser.storage.local.set({ settings });
  showStatus(
    granted
      ? "Saved."
      : "Saved, but Firefox did not grant access to the Music Assistant host, YouTube or Google. The preview check and cookie reading will fail until you allow them under Add-ons, this extension, Permissions.",
    granted
  );
});

$("test").addEventListener("click", async () => {
  const settings = readForm();
  const problem = validate({ ...settings, cookieStoreId: "firefox-container-0" });
  if (problem) return showStatus(problem, false);
  // Start the permission request before anything is awaited so the click gesture still counts.
  const permissionPromise = requestHostPermission(settings.maUrl);
  $("test").disabled = true;
  showStatus("Testing connection and streaming a preview through yt-dlp, this can take up to a minute...", null);
  try {
    const granted = await permissionPromise;
    if (!granted) return showStatus("Firefox did not grant access to the Music Assistant host.", false);
    const result = await browser.runtime.sendMessage({ type: "test-connection", settings });
    showStatus(result.message, result.ok);
  } catch (error) {
    showStatus(`Test failed: ${error.message}`, false);
  } finally {
    $("test").disabled = false;
  }
});

$("syncNow").addEventListener("click", async () => {
  $("syncNow").disabled = true;
  showStatus("Syncing...", null);
  try {
    const result = await browser.runtime.sendMessage({ type: "sync-now", force: true });
    showStatus(result.message, result.ok);
  } catch (error) {
    showStatus(`Sync failed: ${error.message}`, false);
  } finally {
    $("syncNow").disabled = false;
  }
});

load().catch((error) => showStatus(`Could not load settings: ${error.message}`, false));
