import { describe, expect, it } from "vitest";
import { getFallbackLanguage, isSupportedLanguage, SUPPORTED_LANGUAGES } from "./sparqlFragments";

describe("getFallbackLanguage", () => {
  it("falls back to English for Norwegian and German", () => {
    expect(getFallbackLanguage("no")).toBe("en");
    expect(getFallbackLanguage("de")).toBe("en");
  });

  it("falls back to Norwegian for English", () => {
    expect(getFallbackLanguage("en")).toBe("no");
  });
});

describe("isSupportedLanguage", () => {
  it("accepts the interface languages", () => {
    for (const code of SUPPORTED_LANGUAGES) expect(isSupportedLanguage(code)).toBe(true);
    expect(isSupportedLanguage("de")).toBe(true);
  });

  it("rejects anything else", () => {
    expect(isSupportedLanguage("fr")).toBe(false);
    expect(isSupportedLanguage("")).toBe(false);
    expect(isSupportedLanguage(null)).toBe(false);
    expect(isSupportedLanguage("DE")).toBe(false);
  });
});
