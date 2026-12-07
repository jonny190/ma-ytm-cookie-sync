// Cookie store selection rules. The whole point of this extension is to read
// from a dedicated container, never from the store the user browses YouTube in.

export const DEFAULT_STORE_ID = "firefox-default";

export class StoreRefusedError extends Error {
  constructor(message) {
    super(message);
    this.name = "StoreRefusedError";
  }
}

export function isContainerStore(storeId) {
  return typeof storeId === "string" && storeId.startsWith("firefox-container-");
}

/**
 * Decide which cookie store a sync may read from.
 *
 * @param {{cookieStoreId?: string, allowDefaultStore?: boolean}} settings
 * @returns {string} the store id to use
 * @throws {StoreRefusedError} when no container is chosen and the override is off
 */
export function resolveStoreId(settings) {
  const storeId = settings?.cookieStoreId;
  if (!storeId) {
    throw new StoreRefusedError(
      "No Firefox container selected. Choose the dedicated YouTube container in the options page."
    );
  }
  if (isContainerStore(storeId)) return storeId;
  if (storeId === DEFAULT_STORE_ID || !storeId.startsWith("firefox-container-")) {
    if (settings.allowDefaultStore === true) return storeId;
    throw new StoreRefusedError(
      "Refusing to sync from the default cookie store. Syncing the session you browse with makes Google rotate it and breaks Music Assistant again. Pick a dedicated container, or tick the override in the options page if you really mean it."
    );
  }
  return storeId;
}

/**
 * Map contextualIdentities entries to <select> friendly options.
 * The first entry is always the default store, marked as not recommended.
 */
export function containerOptions(identities) {
  const options = [
    { storeId: DEFAULT_STORE_ID, label: "No container (default store, not recommended)", isDefault: true }
  ];
  for (const id of identities || []) {
    options.push({ storeId: id.cookieStoreId, label: id.name, isDefault: false, colour: id.color, icon: id.icon });
  }
  return options;
}
