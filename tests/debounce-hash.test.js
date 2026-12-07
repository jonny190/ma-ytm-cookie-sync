import { describe, it, expect } from "vitest";
import { sha256Hex, decideSync } from "../extension/lib/hash.js";
import { scheduleDebouncedSync, ensureHeartbeat, isRelevantCookieChange, DEBOUNCE_ALARM, HEARTBEAT_ALARM } from "../extension/lib/debounce.js";
import { isRelevantDomain } from "../extension/lib/cookies.js";
import { createMockBrowser } from "./helpers/mock-browser.js";

describe("sha256Hex", () => {
  it("hashes deterministically", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(await sha256Hex("abc")).toBe(await sha256Hex("abc"));
    expect(await sha256Hex("abd")).not.toBe(await sha256Hex("abc"));
  });
});

describe("decideSync", () => {
  it("syncs when there is no previous hash", () => {
    expect(decideSync({ currentHash: "a", lastHash: null }).sync).toBe(true);
  });
  it("syncs when the hash changed", () => {
    expect(decideSync({ currentHash: "b", lastHash: "a" })).toEqual({ sync: true, reason: "cookies changed" });
  });
  it("skips when unchanged", () => {
    expect(decideSync({ currentHash: "a", lastHash: "a" }).sync).toBe(false);
  });
  it("force overrides an unchanged hash", () => {
    expect(decideSync({ currentHash: "a", lastHash: "a", force: true })).toEqual({ sync: true, reason: "forced" });
  });
});

describe("scheduleDebouncedSync", () => {
  it("replaces the pending alarm so only the last change counts", async () => {
    const browser = createMockBrowser();
    await scheduleDebouncedSync(browser.alarms, 1000, 60000);
    await scheduleDebouncedSync(browser.alarms, 5000, 60000);
    await scheduleDebouncedSync(browser.alarms, 9000, 60000);
    expect(browser._alarms.size).toBe(1);
    expect((await browser.alarms.get(DEBOUNCE_ALARM)).scheduledTime).toBe(69000);
  });
});

describe("ensureHeartbeat", () => {
  it("creates the daily alarm once", async () => {
    const browser = createMockBrowser();
    expect(await ensureHeartbeat(browser.alarms)).toBe(true);
    expect(await ensureHeartbeat(browser.alarms)).toBe(false);
    expect((await browser.alarms.get(HEARTBEAT_ALARM)).periodInMinutes).toBe(1440);
  });
});

describe("isRelevantCookieChange", () => {
  const storeId = "firefox-container-3";
  it("accepts youtube/google cookies from the chosen store", () => {
    expect(isRelevantCookieChange({ cookie: { domain: ".youtube.com", storeId } }, storeId, isRelevantDomain)).toBe(true);
    expect(isRelevantCookieChange({ cookie: { domain: "accounts.google.com", storeId } }, storeId, isRelevantDomain)).toBe(true);
  });
  it("ignores other stores and other domains", () => {
    expect(isRelevantCookieChange({ cookie: { domain: ".youtube.com", storeId: "firefox-default" } }, storeId, isRelevantDomain)).toBe(false);
    expect(isRelevantCookieChange({ cookie: { domain: ".example.com", storeId } }, storeId, isRelevantDomain)).toBe(false);
    expect(isRelevantCookieChange({ cookie: { domain: ".youtube.com", storeId } }, "", isRelevantDomain)).toBe(false);
    expect(isRelevantCookieChange({}, storeId, isRelevantDomain)).toBe(false);
  });
});
