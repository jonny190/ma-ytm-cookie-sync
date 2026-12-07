// Minimal Music Assistant websocket client.
// Replies are matched by message_id, never by order, because the server
// interleaves unrelated "event" messages with command replies.

export class MAError extends Error {
  constructor(errorCode, details) {
    super(details ? `${errorCode}: ${details}` : String(errorCode));
    this.name = "MAError";
    this.errorCode = errorCode;
    this.details = details;
  }
}

/**
 * Pure reply matcher. Holds pending message ids and settles them when a
 * matching message arrives. Event messages and unknown ids are ignored.
 */
export function createMatcher() {
  const pending = new Map();
  return {
    get size() {
      return pending.size;
    },
    register(messageId) {
      return new Promise((resolve, reject) => {
        pending.set(String(messageId), { resolve, reject });
      });
    },
    /** @returns {boolean} true when the message settled a pending call */
    handle(message) {
      if (!message || typeof message !== "object") return false;
      if (message.event !== undefined && message.message_id === undefined) return false;
      const id = message.message_id;
      if (id === undefined || id === null) return false;
      const entry = pending.get(String(id));
      if (!entry) return false;
      pending.delete(String(id));
      if (message.error_code !== undefined && message.error_code !== null) {
        entry.reject(new MAError(message.error_code, message.details));
      } else {
        entry.resolve(message.result);
      }
      return true;
    },
    rejectAll(error) {
      for (const [, entry] of pending) entry.reject(error);
      pending.clear();
    }
  };
}

/** Convert a Music Assistant base URL (http or https) into its websocket URL. */
export function websocketUrlFor(baseUrl) {
  const url = new URL(String(baseUrl).trim());
  if (url.protocol === "https:") url.protocol = "wss:";
  else if (url.protocol === "http:") url.protocol = "ws:";
  else if (url.protocol !== "ws:" && url.protocol !== "wss:") {
    throw new Error(`Unsupported URL scheme: ${url.protocol}`);
  }
  const path = url.pathname.replace(/\/+$/, "");
  url.pathname = path.endsWith("/ws") ? path : path + "/ws";
  url.search = "";
  url.hash = "";
  return url.toString();
}

/** Convert any accepted MA URL into the https(s) base for HTTP requests. */
export function httpBaseFor(baseUrl) {
  const url = new URL(String(baseUrl).trim());
  if (url.protocol === "wss:") url.protocol = "https:";
  else if (url.protocol === "ws:") url.protocol = "http:";
  url.pathname = url.pathname.replace(/\/ws$/, "").replace(/\/+$/, "");
  url.search = "";
  url.hash = "";
  return url.toString().replace(/\/$/, "");
}

export class MAClient {
  /**
   * @param {string} baseUrl MA base URL, e.g. https://music.example.com
   * @param {{WebSocketImpl?: typeof WebSocket, timeoutMs?: number, log?: (msg: string) => void}} options
   */
  constructor(baseUrl, { WebSocketImpl = globalThis.WebSocket, timeoutMs = 15_000, log = () => {} } = {}) {
    this.wsUrl = websocketUrlFor(baseUrl);
    this.WebSocketImpl = WebSocketImpl;
    this.timeoutMs = timeoutMs;
    this.log = log;
    this.socket = null;
    this.serverInfo = null;
    this.matcher = createMatcher();
    this.counter = 0;
  }

  /** Open the socket and wait for the server info message. */
  connect() {
    return new Promise((resolve, reject) => {
      let settled = false;
      const socket = new this.WebSocketImpl(this.wsUrl);
      this.socket = socket;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          socket.close();
        } catch {
          // ignore
        }
        reject(new Error(`Timed out connecting to ${this.wsUrl}`));
      }, this.timeoutMs);

      socket.onmessage = (event) => {
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }
        if (!this.serverInfo && message && message.server_version) {
          this.serverInfo = message;
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(message);
          }
          return;
        }
        this.matcher.handle(message);
      };
      socket.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(`Websocket connection to ${this.wsUrl} failed`));
        }
      };
      socket.onclose = () => {
        this.matcher.rejectAll(new Error("Websocket closed"));
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(`Websocket to ${this.wsUrl} closed before server info arrived`));
        }
      };
    });
  }

  /** Send a command and resolve with its result. */
  call(command, args = {}, timeoutMs = this.timeoutMs) {
    if (!this.socket || this.socket.readyState !== 1) {
      return Promise.reject(new Error("Websocket is not connected"));
    }
    const messageId = `ytm-sync-${Date.now()}-${++this.counter}`;
    const reply = this.matcher.register(messageId);
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        // Drop the pending entry so a late reply is ignored.
        this.matcher.handle({ message_id: messageId, error_code: "timeout", details: `${command} timed out` });
        reject(new Error(`${command} timed out after ${timeoutMs} ms`));
      }, timeoutMs);
    });
    this.socket.send(JSON.stringify({ message_id: messageId, command, args }));
    this.log(`-> ${command}`);
    return Promise.race([reply, timeout]).finally(() => clearTimeout(timer));
  }

  async auth(token) {
    const result = await this.call("auth", { token });
    if (!result || result.authenticated !== true) {
      throw new Error("Music Assistant rejected the token");
    }
    return result;
  }

  close() {
    if (this.socket) {
      try {
        this.socket.close();
      } catch {
        // ignore
      }
      this.socket = null;
    }
  }
}

/**
 * Connect with a few retries. The socket is opened on demand for each sync,
 * so "reconnect" here means retrying the initial handshake with backoff.
 */
export async function connectWithRetry(baseUrl, options = {}, { attempts = 3, backoffMs = 2000, sleep = defaultSleep } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const client = new MAClient(baseUrl, options);
    try {
      await client.connect();
      return client;
    } catch (error) {
      lastError = error;
      client.close();
      if (attempt < attempts) await sleep(backoffMs * attempt);
    }
  }
  throw lastError || new Error("Could not connect to Music Assistant");
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
