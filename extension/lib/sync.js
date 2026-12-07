// Orchestration of one sync: read cookies, decide, push through the provider
// reconfigure flow, record the outcome. Browser APIs are passed in so this can
// be tested with mocks.

import { readCookieString, hasRequiredCookie, REQUIRED_COOKIE } from "./cookies.js";
import { resolveStoreId } from "./store.js";
import { sha256Hex, decideSync } from "./hash.js";
import { connectWithRetry, httpBaseFor } from "./ma-client.js";

export const DEFAULT_SETTINGS = {
  maUrl: "",
  token: "",
  cookieStoreId: "",
  allowDefaultStore: false,
  usernameOverride: "",
  instanceId: "",
  poTokenServerUrl: "",
  previewItemId: "dQw4w9WgXcQ"
};

export async function loadSettings(storage) {
  const stored = await storage.get("settings");
  return { ...DEFAULT_SETTINGS, ...(stored?.settings || {}) };
}

export async function loadState(storage) {
  const stored = await storage.get("state");
  return { lastHash: null, lastPushAt: null, lastAttemptAt: null, lastResult: null, ...(stored?.state || {}) };
}

export async function saveState(storage, patch) {
  const state = await loadState(storage);
  const next = { ...state, ...patch };
  await storage.set({ state: next });
  return next;
}

export const PROVIDER_DOMAIN = "ytmusic";

/**
 * Work out which YouTube Music provider instance to update. A configured id
 * wins; otherwise ask Music Assistant and use its only enabled instance.
 * @param {import("./ma-client.js").MAClient} client connected and authenticated
 * @param {{instanceId?: string}} settings
 * @returns {Promise<string>}
 */
export async function resolveInstanceId(client, settings) {
  if (settings.instanceId) return settings.instanceId;
  const configs = await client.call("config/providers", { provider_domain: PROVIDER_DOMAIN });
  const ids = (Array.isArray(configs) ? configs : [])
    .filter((c) => c && c.domain === PROVIDER_DOMAIN && c.enabled !== false && c.instance_id)
    .map((c) => c.instance_id);
  if (ids.length === 1) return ids[0];
  if (ids.length === 0) {
    throw new Error("No enabled YouTube Music provider found in Music Assistant. Add one there first, or set the provider instance id in options.");
  }
  throw new Error(`Music Assistant has ${ids.length} YouTube Music providers (${ids.join(", ")}). Set the provider instance id in options to pick one.`);
}

function entryValue(step, key) {
  const entry = (step?.entries || []).find((e) => e.key === key);
  if (!entry) return undefined;
  if (entry.value !== null && entry.value !== undefined && entry.value !== "") return entry.value;
  if (entry.default_value !== null && entry.default_value !== undefined) return entry.default_value;
  return undefined;
}

function formatErrors(errors) {
  if (!errors) return "";
  if (typeof errors === "string") return errors;
  return Object.entries(errors)
    .map(([key, value]) => `${key}: ${value}`)
    .join("; ");
}

/**
 * Run the reconfigure flow for the YouTube Music provider with a new cookie.
 * @param {import("./ma-client.js").MAClient} client connected and authenticated
 * @param {{instanceId: string, usernameOverride?: string, poTokenServerUrl?: string}} settings
 * @param {string} cookieString
 * @returns {Promise<{username: string, poTokenServerUrl: string}>}
 */
export async function pushCookie(client, settings, cookieString) {
  const step = await client.call("config/providers/reconfigure", { instance_id: settings.instanceId });
  if (!step || !step.flow_id) throw new Error("Music Assistant did not return a setup flow");
  if (step.type !== "form") {
    await abortQuietly(client, step.flow_id);
    throw new Error(`Unexpected first flow step type "${step.type}"`);
  }

  const username = entryValue(step, "username") || settings.usernameOverride || "";
  if (!username) {
    await abortQuietly(client, step.flow_id);
    throw new Error("No username available. Music Assistant did not return one and none is configured in options.");
  }
  const poTokenServerUrl = settings.poTokenServerUrl || entryValue(step, "po_token_server_url") || "";

  const values = { username, cookie: cookieString };
  if (poTokenServerUrl) values.po_token_server_url = poTokenServerUrl;

  const result = await client.call("config/flows/submit", { flow_id: step.flow_id, values }, 60_000);
  if (result && result.type === "form") {
    const errors = formatErrors(result.errors);
    await abortQuietly(client, step.flow_id);
    throw new Error(errors ? `Music Assistant rejected the cookie: ${errors}` : "Music Assistant returned the form again without saving");
  }
  if (result && result.type === "abort") {
    throw new Error(`Music Assistant aborted the flow${result.reason ? `: ${result.reason}` : ""}`);
  }
  return { username, poTokenServerUrl };
}

async function abortQuietly(client, flowId) {
  try {
    await client.call("config/flows/abort", { flow_id: flowId });
  } catch {
    // best effort
  }
}

/**
 * Ask MA for a preview URL and fetch it. Proves yt-dlp can stream with the
 * cookie MA currently holds.
 */
export async function verifyPreview(client, settings, fetchImpl = globalThis.fetch) {
  const relative = await client.call(
    "music/tracks/preview",
    { provider_instance_id_or_domain: settings.instanceId, item_id: settings.previewItemId || DEFAULT_SETTINGS.previewItemId },
    60_000
  );
  if (typeof relative !== "string" || !relative.startsWith("/")) {
    throw new Error("Music Assistant did not return a preview URL");
  }
  const url = httpBaseFor(settings.maUrl) + relative;
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 90_000) : null;
  try {
    const response = await fetchImpl(url, { signal: controller?.signal, cache: "no-store" });
    if (!response.ok) throw new Error(`Preview request returned HTTP ${response.status}`);
    const contentType = response.headers.get("content-type") || "";
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength === 0) throw new Error("Preview returned no audio bytes");
    return { status: response.status, contentType, bytes: buffer.byteLength };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Full sync. Never logs or stores the cookie or the token.
 *
 * @param {object} deps
 * @param {object} deps.browser mocked or real browser namespace (cookies, storage.local)
 * @param {{force?: boolean, trigger?: string, verify?: boolean}} options
 * @returns {Promise<{ok: boolean, skipped?: boolean, message: string}>}
 */
export async function runSync(deps, { force = false, trigger = "manual", verify = true } = {}) {
  const { browser, WebSocketImpl, fetchImpl, now = () => Date.now(), log = () => {} } = deps;
  const storage = browser.storage.local;
  const settings = await loadSettings(storage);
  const startedAt = now();

  const finish = async (result, extra = {}) => {
    await saveState(storage, { lastAttemptAt: startedAt, lastResult: { ...result, trigger, at: startedAt }, ...extra });
    return result;
  };

  if (!settings.maUrl || !settings.token) {
    return finish({ ok: false, message: "Not configured: set the Music Assistant URL and token in options." });
  }

  let storeId;
  try {
    storeId = resolveStoreId(settings);
  } catch (error) {
    return finish({ ok: false, message: error.message });
  }

  const cookieString = await readCookieString(browser.cookies, storeId);
  if (!hasRequiredCookie(cookieString)) {
    return finish({
      ok: false,
      message: `Cookie ${REQUIRED_COOKIE} not found in the selected container. Open YouTube in that container and sign in, then try again.`
    });
  }

  const currentHash = await sha256Hex(cookieString);
  const state = await loadState(storage);
  const decision = decideSync({ currentHash, lastHash: state.lastHash, force });
  if (!decision.sync) {
    return finish({ ok: true, skipped: true, message: `Skipped: ${decision.reason}.` });
  }

  let client;
  try {
    client = await connectWithRetry(settings.maUrl, { WebSocketImpl, log });
    await client.auth(settings.token);
    const target = { ...settings, instanceId: await resolveInstanceId(client, settings) };
    const pushed = await pushCookie(client, target, cookieString);
    let verification = "";
    if (verify) {
      try {
        const preview = await verifyPreview(client, target, fetchImpl);
        verification = ` Preview check passed (${preview.contentType || "audio"}, ${preview.bytes} bytes).`;
      } catch (error) {
        verification = ` Cookie saved but the preview check failed: ${error.message}`;
      }
    }
    return finish(
      { ok: true, message: `Cookie pushed for ${pushed.username} (${decision.reason}).${verification}` },
      { lastHash: currentHash, lastPushAt: now() }
    );
  } catch (error) {
    return finish({ ok: false, message: error.message || String(error) });
  } finally {
    if (client) client.close();
  }
}

/** Options page "Test connection": authenticate and run the preview check only. */
export async function testConnection(deps, settings) {
  const { WebSocketImpl, fetchImpl, log = () => {} } = deps;
  let client;
  try {
    client = await connectWithRetry(settings.maUrl, { WebSocketImpl, log }, { attempts: 1 });
    const info = client.serverInfo || {};
    const auth = await client.auth(settings.token);
    const instanceId = await resolveInstanceId(client, settings);
    const preview = await verifyPreview(client, { ...settings, instanceId }, fetchImpl);
    return {
      ok: true,
      message: `Connected to ${info.name || "Music Assistant"} ${info.server_version || ""} as ${auth.user?.username || "unknown"}, provider ${instanceId}. Preview check passed (${preview.contentType || "audio"}, ${preview.bytes} bytes).`
    };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  } finally {
    if (client) client.close();
  }
}
