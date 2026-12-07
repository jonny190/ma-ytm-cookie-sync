// A small in-memory stand-in for the parts of the Firefox `browser` namespace
// the extension uses. Nothing here talks to a real browser.

export function createMockBrowser({ cookies = [], identities = [], storage = {} } = {}) {
  const store = { ...storage };
  const alarms = new Map();

  return {
    _store: store,
    _alarms: alarms,
    _cookies: cookies,
    storage: {
      local: {
        async get(key) {
          if (key === undefined || key === null) return { ...store };
          if (typeof key === "string") return key in store ? { [key]: store[key] } : {};
          const out = {};
          for (const k of Object.keys(key)) out[k] = k in store ? store[k] : key[k];
          return out;
        },
        async set(items) {
          Object.assign(store, items);
        },
        async remove(keys) {
          for (const k of [].concat(keys)) delete store[k];
        }
      }
    },
    cookies: {
      async getAll({ domain, storeId }) {
        return cookies.filter((c) => {
          const d = c.domain.replace(/^\./, "");
          const matchesDomain = d === domain || d.endsWith(`.${domain}`);
          const matchesStore = storeId ? c.storeId === storeId : true;
          return matchesDomain && matchesStore;
        });
      },
      onChanged: { addListener() {} }
    },
    contextualIdentities: {
      async query() {
        return identities;
      },
      async get(id) {
        const found = identities.find((i) => i.cookieStoreId === id);
        if (!found) throw new Error("not found");
        return found;
      }
    },
    alarms: {
      async create(name, info) {
        alarms.set(name, { name, scheduledTime: info.when ?? Date.now() + (info.delayInMinutes || 0) * 60000, periodInMinutes: info.periodInMinutes });
      },
      async clear(name) {
        return alarms.delete(name);
      },
      async get(name) {
        return alarms.get(name);
      },
      onAlarm: { addListener() {} }
    },
    runtime: {
      onMessage: { addListener() {} },
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} }
    }
  };
}

/**
 * Fake WebSocket that lets a test script the server side. `script` receives
 * every parsed command and returns an array of messages to emit (in order).
 * Server info is emitted automatically on open.
 */
export function createFakeWebSocketClass({ script, serverInfo = { server_version: "2.11.0b1", name: "Fake MA" }, failOpen = false }) {
  const instances = [];
  class FakeWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.sent = [];
      instances.push(this);
      queueMicrotask(() => {
        if (failOpen) {
          this.onerror?.(new Event("error"));
          this.readyState = 3;
          this.onclose?.({});
          return;
        }
        this.readyState = 1;
        this.onopen?.({});
        this.emit(serverInfo);
      });
    }
    emit(message) {
      this.onmessage?.({ data: typeof message === "string" ? message : JSON.stringify(message) });
    }
    send(raw) {
      const message = JSON.parse(raw);
      this.sent.push(message);
      const replies = script(message, this) || [];
      queueMicrotask(() => {
        for (const reply of replies) this.emit(reply);
      });
    }
    close() {
      this.readyState = 3;
      this.onclose?.({});
    }
  }
  FakeWebSocket.instances = instances;
  return FakeWebSocket;
}

export const sampleCookies = (storeId = "firefox-container-3") => [
  { name: "__Secure-3PAPISID", value: "abc/def", domain: ".youtube.com", storeId },
  { name: "SID", value: "yt-sid", domain: ".youtube.com", storeId },
  { name: "SID", value: "google-sid", domain: ".google.com", storeId },
  { name: "__Secure-1PSIDTS", value: "sidts", domain: ".google.com", storeId },
  { name: "NID", value: "nid", domain: ".google.com", storeId },
  { name: "SEARCH_SAMESITE", value: "x", domain: ".google.com", storeId },
  { name: "PREF", value: "f6=8", domain: ".youtube.com", storeId },
  { name: "VISITOR_INFO1_LIVE", value: "vis", domain: ".youtube.com", storeId },
  { name: "session", value: "unrelated", domain: ".example.com", storeId }
];
