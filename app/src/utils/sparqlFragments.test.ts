import { describe, expect, it } from "vitest";
import { bestLabelFilter, getFallbackLanguage, isSupportedLanguage, SUPPORTED_LANGUAGES } from "./sparqlFragments";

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

describe("bestLabelFilter", () => {
  it("accepts a later language only when no earlier one has a label", () => {
    const filter = bestLabelFilter("?genre", "?name", ["de", "", "en"]);
    expect(filter).toContain('LANG(?name) = "de" ||');
    expect(filter).toContain('LANG(?name) = "" && NOT EXISTS { ?genre rdfs:label ?name_better . FILTER(LANG(?name_better) IN ("de")) }');
    expect(filter).toContain('LANG(?name) = "en" && NOT EXISTS { ?genre rdfs:label ?name_better . FILTER(LANG(?name_better) IN ("de", "")) }');
  });

  it("is a plain comparison when the choices are the same language", () => {
    expect(bestLabelFilter("?p", "?name", ["en", "en"])).toBe('FILTER(LANG(?name) = "en")');
  });
});
