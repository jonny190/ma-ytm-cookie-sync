// MV3 event page. Nothing long-lived here: every sync opens its own websocket,
// timers go through browser.alarms, and state lives in storage.local.

import { runSync, testConnection, loadSettings, loadState } from "./lib/sync.js";
import { isRelevantDomain } from "./lib/cookies.js";
import {
  DEBOUNCE_ALARM,
  HEARTBEAT_ALARM,
  scheduleDebouncedSync,
  ensureHeartbeat,
  isRelevantCookieChange
} from "./lib/debounce.js";

const log = (message) => console.debug(`[ma-ytm-cookie-sync] ${message}`);

let inFlight = null;

function sync(options) {
  if (inFlight) return inFlight;
  inFlight = runSync({ browser, log }, options).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

browser.runtime.onInstalled.addListener(async () => {
  await ensureHeartbeat(browser.alarms);
});

browser.runtime.onStartup.addListener(async () => {
  await ensureHeartbeat(browser.alarms);
});

browser.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === DEBOUNCE_ALARM) {
    log("debounced cookie change fired");
    await sync({ trigger: "cookie-change" });
  } else if (alarm.name === HEARTBEAT_ALARM) {
    log("daily heartbeat fired");
    await sync({ trigger: "heartbeat" });
  }
});

browser.cookies.onChanged.addListener(async (changeInfo) => {
  const settings = await loadSettings(browser.storage.local);
  if (!settings.cookieStoreId) return;
  if (!isRelevantCookieChange(changeInfo, settings.cookieStoreId, isRelevantDomain)) return;
  await scheduleDebouncedSync(browser.alarms);
});

browser.runtime.onMessage.addListener((message) => {
  switch (message?.type) {
    case "sync-now":
      return sync({ trigger: "manual", force: message.force === true });
    case "get-status":
      return getStatus();
    case "test-connection":
      return testConnection({ log }, message.settings);
    default:
      return undefined;
  }
});

async function getStatus() {
  const settings = await loadSettings(browser.storage.local);
  const state = await loadState(browser.storage.local);
  let containerName = null;
  if (settings.cookieStoreId && settings.cookieStoreId.startsWith("firefox-container-")) {
    try {
      const identity = await browser.contextualIdentities.get(settings.cookieStoreId);
      containerName = identity?.name || null;
    } catch {
      containerName = "(container no longer exists)";
    }
  } else if (settings.cookieStoreId) {
    containerName = "Default store (override)";
  }
  const heartbeat = await browser.alarms.get(HEARTBEAT_ALARM);
  const pending = await browser.alarms.get(DEBOUNCE_ALARM);
  return {
    configured: Boolean(settings.maUrl && settings.token && settings.cookieStoreId),
    maUrl: settings.maUrl,
    containerName,
    state,
    syncing: Boolean(inFlight),
    nextHeartbeat: heartbeat?.scheduledTime || null,
    pendingDebounce: pending?.scheduledTime || null
  };
}

ensureHeartbeat(browser.alarms).catch((error) => log(`could not ensure heartbeat: ${error.message}`));
