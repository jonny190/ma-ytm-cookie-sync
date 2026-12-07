// Debounce built on browser.alarms so it survives the MV3 event page being
// suspended. Re-creating an alarm with the same name replaces the pending one,
// which gives trailing-edge debounce for free.

export const DEBOUNCE_ALARM = "ma-ytm-debounced-sync";
export const HEARTBEAT_ALARM = "ma-ytm-daily-heartbeat";
export const DEBOUNCE_MS = 60_000;
export const HEARTBEAT_MINUTES = 24 * 60;

/**
 * Schedule (or reschedule) the debounced sync alarm.
 * @param {object} alarms browser.alarms
 * @param {number} now Date.now()
 * @param {number} delayMs
 */
export async function scheduleDebouncedSync(alarms, now = Date.now(), delayMs = DEBOUNCE_MS) {
  await alarms.clear(DEBOUNCE_ALARM);
  await alarms.create(DEBOUNCE_ALARM, { when: now + delayMs });
}

export async function ensureHeartbeat(alarms, periodInMinutes = HEARTBEAT_MINUTES) {
  const existing = await alarms.get(HEARTBEAT_ALARM);
  if (existing) return false;
  await alarms.create(HEARTBEAT_ALARM, { periodInMinutes });
  return true;
}

/**
 * Decide whether a cookies.onChanged event should trigger a debounced sync.
 * @param {{cookie: {domain: string, storeId: string}}} changeInfo
 * @param {string} storeId the configured store id
 * @param {(domain: string) => boolean} isRelevantDomain
 */
export function isRelevantCookieChange(changeInfo, storeId, isRelevantDomain) {
  const cookie = changeInfo?.cookie;
  if (!cookie || !storeId) return false;
  if (cookie.storeId !== storeId) return false;
  return isRelevantDomain(cookie.domain);
}
