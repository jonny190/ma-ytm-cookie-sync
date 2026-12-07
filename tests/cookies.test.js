import { describe, it, expect } from "vitest";
import { buildCookieString, selectCookies, hasRequiredCookie, readCookieString, isRelevantDomain } from "../extension/lib/cookies.js";
import { createMockBrowser, sampleCookies } from "./helpers/mock-browser.js";

describe("selectCookies", () => {
  it("keeps every youtube.com cookie and only the session family from google.com", () => {
    const names = selectCookies(sampleCookies()).map((c) => c.name).sort();
    expect(names).toEqual(["NID", "PREF", "SID", "VISITOR_INFO1_LIVE", "__Secure-1PSIDTS", "__Secure-3PAPISID"]);
  });

  it("prefers the youtube.com copy when a name exists on both domains", () => {
    const sid = selectCookies(sampleCookies()).find((c) => c.name === "SID");
    expect(sid.value).toBe("yt-sid");
  });

  it("ignores unrelated domains and malformed entries", () => {
    const out = selectCookies([{ name: "x", value: "1", domain: ".example.com" }, null, { value: "no-name", domain: ".youtube.com" }]);
    expect(out).toEqual([]);
  });
});

describe("buildCookieString", () => {
  it("produces a single Cookie header line sorted by name", () => {
    const str = buildCookieString(sampleCookies());
    expect(str).toBe(
      "NID=nid; PREF=f6=8; SID=yt-sid; VISITOR_INFO1_LIVE=vis; __Secure-1PSIDTS=sidts; __Secure-3PAPISID=abc/def"
    );
  });

  it("is order independent", () => {
    const a = buildCookieString(sampleCookies());
    const b = buildCookieString(sampleCookies().slice().reverse());
    expect(a).toBe(b);
  });

  it("returns an empty string for no cookies", () => {
    expect(buildCookieString([])).toBe("");
  });
});

describe("hasRequiredCookie", () => {
  it("detects __Secure-3PAPISID", () => {
    expect(hasRequiredCookie("A=1; __Secure-3PAPISID=x; B=2")).toBe(true);
    expect(hasRequiredCookie("__Secure-3PAPISID=x")).toBe(true);
  });
  it("rejects strings without it, including look-alikes", () => {
    expect(hasRequiredCookie("A=1; __Secure-1PAPISID=x")).toBe(false);
    expect(hasRequiredCookie("__Secure-3PAPISIDX=x")).toBe(false);
    expect(hasRequiredCookie("")).toBe(false);
  });
});

describe("readCookieString", () => {
  it("reads only from the requested store", async () => {
    const browser = createMockBrowser({ cookies: [...sampleCookies("firefox-container-3"), ...sampleCookies("firefox-default").map((c) => ({ ...c, value: "DEFAULT" }))] });
    const str = await readCookieString(browser.cookies, "firefox-container-3");
    expect(str).not.toContain("DEFAULT");
    expect(hasRequiredCookie(str)).toBe(true);
  });
});

describe("isRelevantDomain", () => {
  it("matches youtube and google apex and subdomains only", () => {
    expect(isRelevantDomain(".youtube.com")).toBe(true);
    expect(isRelevantDomain("accounts.google.com")).toBe(true);
    expect(isRelevantDomain("notyoutube.com")).toBe(false);
    expect(isRelevantDomain("google.com.evil.example")).toBe(false);
  });
});
