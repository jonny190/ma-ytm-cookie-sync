import { describe, it, expect } from "vitest";
import { resolveStoreId, StoreRefusedError, containerOptions, isContainerStore } from "../extension/lib/store.js";

describe("resolveStoreId", () => {
  it("accepts a container store", () => {
    expect(resolveStoreId({ cookieStoreId: "firefox-container-3" })).toBe("firefox-container-3");
  });

  it("refuses the default store when the override is off", () => {
    expect(() => resolveStoreId({ cookieStoreId: "firefox-default" })).toThrow(StoreRefusedError);
    expect(() => resolveStoreId({ cookieStoreId: "firefox-default", allowDefaultStore: false })).toThrow(/Refusing/);
  });

  it("allows the default store only with the explicit override", () => {
    expect(resolveStoreId({ cookieStoreId: "firefox-default", allowDefaultStore: true })).toBe("firefox-default");
  });

  it("refuses when nothing is selected", () => {
    expect(() => resolveStoreId({})).toThrow(/No Firefox container selected/);
    expect(() => resolveStoreId({ cookieStoreId: "" })).toThrow(StoreRefusedError);
  });

  it("treats private browsing stores like the default store", () => {
    expect(() => resolveStoreId({ cookieStoreId: "firefox-private" })).toThrow(StoreRefusedError);
  });
});

describe("containerOptions", () => {
  it("lists the default store first, marked as not recommended, then each container", () => {
    const opts = containerOptions([{ cookieStoreId: "firefox-container-3", name: "YT for MA", color: "blue", icon: "fence" }]);
    expect(opts[0].isDefault).toBe(true);
    expect(opts[0].label).toMatch(/not recommended/);
    expect(opts[1]).toMatchObject({ storeId: "firefox-container-3", label: "YT for MA", isDefault: false });
  });
});

describe("isContainerStore", () => {
  it("only matches firefox-container-* ids", () => {
    expect(isContainerStore("firefox-container-12")).toBe(true);
    expect(isContainerStore("firefox-default")).toBe(false);
    expect(isContainerStore(undefined)).toBe(false);
  });
});
