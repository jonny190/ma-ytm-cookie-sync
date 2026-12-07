import { describe, it, expect } from "vitest";
import { runSync, pushCookie, loadSettings, resolveInstanceId, DEFAULT_SETTINGS } from "../extension/lib/sync.js";
import { MAClient } from "../extension/lib/ma-client.js";
import { createMockBrowser, createFakeWebSocketClass, sampleCookies } from "./helpers/mock-browser.js";

const settings = (over = {}) => ({
  ...DEFAULT_SETTINGS,
  maUrl: "https://music.example",
  token: "tok",
  cookieStoreId: "firefox-container-3",
  ...over
});

const ytProvider = (instance_id, enabled = true) => ({ type: "music", domain: "ytmusic", instance_id, enabled, name: "YouTube Music" });

function maScript({ rejectCookie = false, username = "listener@example.com", providers = [ytProvider("ytmusic--Auto1234")] } = {}) {
  const calls = [];
  const script = (msg) => {
    calls.push(msg);
    const id = msg.message_id;
    switch (msg.command) {
      case "auth":
        return [{ message_id: id, result: { authenticated: true, user: { username: "listener" } } }];
      case "config/providers":
        return [{ message_id: id, result: providers }];
      case "config/providers/reconfigure":
        return [
          {
            message_id: id,
            result: {
              flow_id: "flow1",
              step_id: "user",
              type: "form",
              entries: [
                { key: "username", value: username, default_value: null },
                { key: "cookie", value: null, default_value: null },
                { key: "po_token_server_url", value: "http://10.0.0.5:4416", default_value: "http://127.0.0.1:4416" }
              ],
              errors: {}
            }
          }
        ];
      case "config/flows/submit":
        if (rejectCookie) {
          return [{ message_id: id, result: { flow_id: "flow1", type: "form", entries: [], errors: { cookie: "Missing __Secure-3PAPISID" } } }];
        }
        return [{ message_id: id, result: { flow_id: "flow1", type: "finish", result: {} } }];
      case "config/flows/abort":
        return [{ message_id: id, result: null }];
      case "music/tracks/preview":
        return [{ message_id: id, result: "/preview?token=abc" }];
      default:
        return [{ message_id: id, error_code: "InvalidCommand", details: msg.command }];
    }
  };
  return { script, calls };
}

const okFetch = async () => ({ ok: true, status: 200, headers: new Map([["content-type", "audio/aac"]]), arrayBuffer: async () => new ArrayBuffer(16) });

describe("pushCookie", () => {
  it("pre-fills username and PO token URL from the flow and submits the cookie", async () => {
    const { script, calls } = maScript();
    const client = new MAClient("https://music.example", { WebSocketImpl: createFakeWebSocketClass({ script }) });
    await client.connect();
    const out = await pushCookie(client, settings(), "__Secure-3PAPISID=x");
    expect(out.username).toBe("listener@example.com");
    const submit = calls.find((c) => c.command === "config/flows/submit");
    expect(submit.args).toEqual({
      flow_id: "flow1",
      values: { username: "listener@example.com", cookie: "__Secure-3PAPISID=x", po_token_server_url: "http://10.0.0.5:4416" }
    });
    client.close();
  });

  it("uses the configured username only when the flow has none", async () => {
    const { script, calls } = maScript({ username: null });
    const client = new MAClient("https://music.example", { WebSocketImpl: createFakeWebSocketClass({ script }) });
    await client.connect();
    await pushCookie(client, settings({ usernameOverride: "me@example.com", poTokenServerUrl: "http://127.0.0.1:4416" }), "c=1");
    const submit = calls.find((c) => c.command === "config/flows/submit");
    expect(submit.args.values.username).toBe("me@example.com");
    expect(submit.args.values.po_token_server_url).toBe("http://127.0.0.1:4416");
    client.close();
  });

  it("surfaces validation errors and aborts the flow", async () => {
    const { script, calls } = maScript({ rejectCookie: true });
    const client = new MAClient("https://music.example", { WebSocketImpl: createFakeWebSocketClass({ script }) });
    await client.connect();
    await expect(pushCookie(client, settings(), "c=1")).rejects.toThrow(/Missing __Secure-3PAPISID/);
    expect(calls.some((c) => c.command === "config/flows/abort" && c.args.flow_id === "flow1")).toBe(true);
    client.close();
  });
});

describe("runSync", () => {
  it("refuses the default store without the override and records the result", async () => {
    const browser = createMockBrowser({ cookies: sampleCookies("firefox-default"), storage: { settings: settings({ cookieStoreId: "firefox-default" }) } });
    const result = await runSync({ browser, WebSocketImpl: createFakeWebSocketClass(maScript()), fetchImpl: okFetch });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/Refusing to sync from the default cookie store/);
    expect(browser._store.state.lastResult.ok).toBe(false);
    expect(browser._store.state.lastHash).toBeNull();
  });

  it("skips when the required cookie is missing", async () => {
    const cookies = sampleCookies().filter((c) => c.name !== "__Secure-3PAPISID");
    const browser = createMockBrowser({ cookies, storage: { settings: settings() } });
    const result = await runSync({ browser, WebSocketImpl: createFakeWebSocketClass(maScript()), fetchImpl: okFetch });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/__Secure-3PAPISID not found/);
  });

  it("pushes on first run, then skips while the hash is unchanged, then pushes again when forced", async () => {
    const { script, calls } = maScript();
    const FakeWS = createFakeWebSocketClass({ script });
    const browser = createMockBrowser({ cookies: sampleCookies(), storage: { settings: settings() } });
    let t = 1000;
    const deps = { browser, WebSocketImpl: FakeWS, fetchImpl: okFetch, now: () => (t += 1) };

    const first = await runSync(deps, { trigger: "heartbeat" });
    expect(first.ok).toBe(true);
    expect(first.message).toMatch(/Cookie pushed for listener@example.com/);
    expect(first.message).toMatch(/Preview check passed/);
    expect(browser._store.state.lastHash).toMatch(/^[0-9a-f]{64}$/);
    expect(browser._store.state.lastPushAt).toBeGreaterThan(0);
    const submits = () => calls.filter((c) => c.command === "config/flows/submit").length;
    expect(submits()).toBe(1);

    const second = await runSync(deps, { trigger: "heartbeat" });
    expect(second.skipped).toBe(true);
    expect(submits()).toBe(1);

    const third = await runSync(deps, { trigger: "manual", force: true });
    expect(third.ok).toBe(true);
    expect(submits()).toBe(2);
  });

  it("never writes the cookie string or token into state", async () => {
    const browser = createMockBrowser({ cookies: sampleCookies(), storage: { settings: settings({ token: "SECRET-TOKEN" }) } });
    await runSync({ browser, WebSocketImpl: createFakeWebSocketClass(maScript()), fetchImpl: okFetch });
    const stateJson = JSON.stringify(browser._store.state);
    expect(stateJson).not.toContain("abc/def");
    expect(stateJson).not.toContain("SECRET-TOKEN");
  });

  it("reports MA rejection of the cookie without updating the hash", async () => {
    const browser = createMockBrowser({ cookies: sampleCookies(), storage: { settings: settings() } });
    const result = await runSync({ browser, WebSocketImpl: createFakeWebSocketClass(maScript({ rejectCookie: true })), fetchImpl: okFetch });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/rejected the cookie/);
    expect(browser._store.state.lastHash).toBeNull();
  });

  it("reports when not configured", async () => {
    const browser = createMockBrowser();
    const result = await runSync({ browser });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/Not configured/);
    expect(await loadSettings(browser.storage.local)).toMatchObject({ instanceId: "" });
  });

  it("targets the auto-detected provider when no instance id is set", async () => {
    const { script, calls } = maScript();
    const browser = createMockBrowser({ cookies: sampleCookies(), storage: { settings: settings() } });
    const result = await runSync({ browser, WebSocketImpl: createFakeWebSocketClass({ script }), fetchImpl: okFetch });
    expect(result.ok).toBe(true);
    expect(calls.find((c) => c.command === "config/providers/reconfigure").args).toEqual({ instance_id: "ytmusic--Auto1234" });
    expect(calls.find((c) => c.command === "music/tracks/preview").args.provider_instance_id_or_domain).toBe("ytmusic--Auto1234");
  });
});

describe("resolveInstanceId", () => {
  async function clientWith(providers) {
    const { script, calls } = maScript({ providers });
    const client = new MAClient("https://music.example", { WebSocketImpl: createFakeWebSocketClass({ script }) });
    await client.connect();
    return { client, calls };
  }

  it("uses the configured id without asking Music Assistant", async () => {
    const { client, calls } = await clientWith([]);
    expect(await resolveInstanceId(client, { instanceId: "ytmusic--Mine" })).toBe("ytmusic--Mine");
    expect(calls.some((c) => c.command === "config/providers")).toBe(false);
    client.close();
  });

  it("asks for ytmusic providers and picks the only enabled one", async () => {
    const { client, calls } = await clientWith([ytProvider("ytmusic--Old", false), ytProvider("ytmusic--Live")]);
    expect(await resolveInstanceId(client, { instanceId: "" })).toBe("ytmusic--Live");
    expect(calls.find((c) => c.command === "config/providers").args).toEqual({ provider_domain: "ytmusic" });
    client.close();
  });

  it("explains when there is no provider", async () => {
    const { client } = await clientWith([]);
    await expect(resolveInstanceId(client, { instanceId: "" })).rejects.toThrow(/No enabled YouTube Music provider/);
    client.close();
  });

  it("asks the user to choose when there are several", async () => {
    const { client } = await clientWith([ytProvider("ytmusic--A"), ytProvider("ytmusic--B")]);
    await expect(resolveInstanceId(client, { instanceId: "" })).rejects.toThrow(/2 YouTube Music providers \(ytmusic--A, ytmusic--B\)/);
    client.close();
  });
});
