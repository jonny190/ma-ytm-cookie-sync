import { describe, it, expect } from "vitest";
import { createMatcher, MAError, MAClient, websocketUrlFor, httpBaseFor, connectWithRetry } from "../extension/lib/ma-client.js";
import { createFakeWebSocketClass } from "./helpers/mock-browser.js";

describe("createMatcher", () => {
  it("matches replies by message_id regardless of order and ignores events", async () => {
    const m = createMatcher();
    const a = m.register("a");
    const b = m.register("b");
    expect(m.handle({ event: "player_updated", data: {} })).toBe(false);
    expect(m.handle({ message_id: "b", result: "B" })).toBe(true);
    expect(m.handle({ message_id: "zzz", result: "unknown" })).toBe(false);
    expect(m.handle({ message_id: "a", result: "A" })).toBe(true);
    await expect(a).resolves.toBe("A");
    await expect(b).resolves.toBe("B");
    expect(m.size).toBe(0);
  });

  it("rejects with MAError on error_code", async () => {
    const m = createMatcher();
    const p = m.register("1");
    m.handle({ message_id: "1", error_code: "InvalidDataError", details: "cookie missing" });
    await expect(p).rejects.toBeInstanceOf(MAError);
    await expect(p).rejects.toThrow(/InvalidDataError: cookie missing/);
  });

  it("does not settle the same id twice", async () => {
    const m = createMatcher();
    const p = m.register("1");
    expect(m.handle({ message_id: "1", result: 1 })).toBe(true);
    expect(m.handle({ message_id: "1", result: 2 })).toBe(false);
    await expect(p).resolves.toBe(1);
  });

  it("rejectAll fails every pending call", async () => {
    const m = createMatcher();
    const p = m.register("1");
    m.rejectAll(new Error("closed"));
    await expect(p).rejects.toThrow("closed");
  });
});

describe("URL helpers", () => {
  it("derives the websocket URL from the https base", () => {
    expect(websocketUrlFor("https://music.example.com")).toBe("wss://music.example.com/ws");
    expect(websocketUrlFor("http://10.0.0.5:8095/")).toBe("ws://10.0.0.5:8095/ws");
    expect(websocketUrlFor("wss://music.example.com/ws")).toBe("wss://music.example.com/ws");
  });
  it("derives the http base from any accepted form", () => {
    expect(httpBaseFor("wss://music.example.com/ws")).toBe("https://music.example.com");
    expect(httpBaseFor("https://music.example.com/")).toBe("https://music.example.com");
  });
  it("rejects unsupported schemes", () => {
    expect(() => websocketUrlFor("ftp://x")).toThrow(/Unsupported/);
  });
});

describe("MAClient", () => {
  it("waits for server info, then matches command replies with interleaved events", async () => {
    const FakeWS = createFakeWebSocketClass({
      script: (msg) => {
        if (msg.command === "auth") {
          return [
            { event: "queue_updated", data: {} },
            { message_id: msg.message_id, result: { authenticated: true, user: { username: "listener" } } },
            { event: "player_updated", data: {} }
          ];
        }
        return [{ message_id: msg.message_id, result: `ok:${msg.command}` }];
      }
    });
    const client = new MAClient("https://music.example", { WebSocketImpl: FakeWS });
    const info = await client.connect();
    expect(info.server_version).toBe("2.11.0b1");
    const auth = await client.auth("secret");
    expect(auth.user.username).toBe("listener");
    expect(await client.call("ping")).toBe("ok:ping");
    expect(FakeWS.instances[0].sent[0]).toMatchObject({ command: "auth", args: { token: "secret" } });
    client.close();
  });

  it("surfaces server errors as MAError", async () => {
    const FakeWS = createFakeWebSocketClass({
      script: (msg) => [{ message_id: msg.message_id, error_code: "InvalidCommand", details: "nope" }]
    });
    const client = new MAClient("https://music.example", { WebSocketImpl: FakeWS });
    await client.connect();
    await expect(client.call("bogus")).rejects.toThrow(/InvalidCommand/);
    client.close();
  });

  it("times out a call that never gets a reply", async () => {
    const FakeWS = createFakeWebSocketClass({ script: () => [] });
    const client = new MAClient("https://music.example", { WebSocketImpl: FakeWS });
    await client.connect();
    await expect(client.call("slow", {}, 20)).rejects.toThrow(/timed out/);
    client.close();
  });

  it("connectWithRetry retries a failed handshake and then gives up", async () => {
    const FakeWS = createFakeWebSocketClass({ script: () => [], failOpen: true });
    const sleeps = [];
    await expect(
      connectWithRetry("https://music.example", { WebSocketImpl: FakeWS }, { attempts: 3, backoffMs: 10, sleep: async (ms) => sleeps.push(ms) })
    ).rejects.toThrow(/failed/);
    expect(FakeWS.instances.length).toBe(3);
    expect(sleeps).toEqual([10, 20]);
  });
});
