// Cookie selection and Cookie-header building.
// Pure functions: no browser API access here so they can be unit tested.

export const REQUIRED_COOKIE = "__Secure-3PAPISID";

// Google account session cookies that also live on .google.com and are needed
// by yt-dlp alongside the youtube.com set.
const GOOGLE_SESSION_COOKIES = new Set([
  "SID",
  "HSID",
  "SSID",
  "APISID",
  "SAPISID",
  "SIDCC",
  "LOGIN_INFO",
  "NID",
  "__Secure-1PSID",
  "__Secure-3PSID",
  "__Secure-1PAPISID",
  "__Secure-3PAPISID",
  "__Secure-1PSIDTS",
  "__Secure-3PSIDTS",
  "__Secure-1PSIDCC",
  "__Secure-3PSIDCC"
]);

function normaliseDomain(domain) {
  return String(domain || "").toLowerCase().replace(/^\./, "");
}

export function isYouTubeDomain(domain) {
  const d = normaliseDomain(domain);
  return d === "youtube.com" || d.endsWith(".youtube.com");
}

export function isGoogleDomain(domain) {
  const d = normaliseDomain(domain);
  return d === "google.com" || d.endsWith(".google.com");
}

export function isRelevantDomain(domain) {
  return isYouTubeDomain(domain) || isGoogleDomain(domain);
}

/**
 * Pick the cookies worth sending to Music Assistant.
 * Everything on youtube.com is kept. On google.com only the account session
 * family is kept. When the same name exists on both, the youtube.com copy wins.
 *
 * @param {Array<{name: string, value: string, domain: string}>} cookies
 * @returns {Array<{name: string, value: string, domain: string}>}
 */
export function selectCookies(cookies) {
  const byName = new Map();
  const yt = [];
  const google = [];
  for (const c of cookies || []) {
    if (!c || typeof c.name !== "string") continue;
    if (isYouTubeDomain(c.domain)) yt.push(c);
    else if (isGoogleDomain(c.domain) && GOOGLE_SESSION_COOKIES.has(c.name)) google.push(c);
  }
  for (const c of [...yt, ...google]) {
    if (!byName.has(c.name)) byName.set(c.name, c);
  }
  return [...byName.values()];
}

/**
 * Build a single HTTP Cookie header line: "name=value; name2=value2".
 * Cookies are sorted by name so the output (and its hash) is stable regardless
 * of the order the browser returned them in.
 */
export function buildCookieString(cookies) {
  const selected = selectCookies(cookies)
    .slice()
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return selected.map((c) => `${c.name}=${c.value ?? ""}`).join("; ");
}

export function hasRequiredCookie(cookieString) {
  return String(cookieString || "")
    .split(";")
    .map((part) => part.trim().split("=")[0])
    .includes(REQUIRED_COOKIE);
}

/**
 * Convenience wrapper used by the background script: read every cookie for
 * youtube.com and google.com in one store and build the header line.
 *
 * @param {object} cookiesApi browser.cookies
 * @param {string} storeId cookie store id, e.g. "firefox-container-3"
 */
export async function readCookieString(cookiesApi, storeId) {
  const [yt, google] = await Promise.all([
    cookiesApi.getAll({ domain: "youtube.com", storeId }),
    cookiesApi.getAll({ domain: "google.com", storeId })
  ]);
  return buildCookieString([...(yt || []), ...(google || [])]);
}
