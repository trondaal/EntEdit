import { describe, expect, it } from "vitest";
import {
  applyPreset,
  applyStyleOverride,
  CLASSIC_PREFERENCES,
  mergeChangedPreferences,
  presetFor,
  SEMANTIC_PREFERENCES,
  styleOf,
} from "./catalogingStyle";

describe("styleOf", () => {
  it("recognises the two presets", () => {
    expect(styleOf(CLASSIC_PREFERENCES)).toBe("classic");
    expect(styleOf(SEMANTIC_PREFERENCES)).toBe("semantic");
  });

  it("reports any other combination as custom", () => {
    expect(styleOf({ ...CLASSIC_PREFERENCES, showLabels: true })).toBe("custom");
  });
});

describe("applyStyleOverride", () => {
  it("applies a preset named in the URL", () => {
    expect(applyStyleOverride(SEMANTIC_PREFERENCES, "?style=classic")).toEqual(
      CLASSIC_PREFERENCES,
    );
    expect(applyStyleOverride(CLASSIC_PREFERENCES, "?nosearch&style=semantic")).toEqual(
      SEMANTIC_PREFERENCES,
    );
  });

  it("keeps the stored preferences when the parameter is absent or unknown", () => {
    const custom = { ...CLASSIC_PREFERENCES, showLabels: true };
    expect(applyStyleOverride(custom, "")).toBe(custom);
    expect(applyStyleOverride(custom, "?style=whatever")).toBe(custom);
    expect(applyStyleOverride(custom, "?demo")).toBe(custom);
  });
});

describe("the inferred marker", () => {
  it("is off in both presets", () => {
    expect(CLASSIC_PREFERENCES.showInferredMarks).toBe(false);
    expect(SEMANTIC_PREFERENCES.showInferredMarks).toBe(false);
  });

  it("does not make a preset read as custom", () => {
    expect(styleOf({ ...SEMANTIC_PREFERENCES, showInferredMarks: true })).toBe("semantic");
    expect(styleOf({ ...CLASSIC_PREFERENCES, showInferredMarks: true })).toBe("classic");
  });

  it("survives switching style, and a style link", () => {
    const withMarks = { ...CLASSIC_PREFERENCES, showInferredMarks: true };
    expect(applyPreset("semantic", withMarks)).toEqual({
      ...SEMANTIC_PREFERENCES,
      showInferredMarks: true,
    });
    expect(applyStyleOverride(withMarks, "?style=semantic")).toEqual({
      ...SEMANTIC_PREFERENCES,
      showInferredMarks: true,
    });
  });
});

describe("the hidden-relationships preference", () => {
  it("hides nothing in both presets, so nothing is hidden until the user chooses", () => {
    expect(CLASSIC_PREFERENCES.hiddenRelationships).toEqual([]);
    expect(SEMANTIC_PREFERENCES.hiddenRelationships).toEqual([]);
  });

  it("does not make a preset read as custom", () => {
    expect(styleOf({ ...SEMANTIC_PREFERENCES, hiddenRelationships: ["http://x/a"] })).toBe("semantic");
    expect(styleOf({ ...CLASSIC_PREFERENCES, hiddenRelationships: ["http://x/a"] })).toBe("classic");
  });

  it("survives switching style, and a style link", () => {
    const chosen = { ...CLASSIC_PREFERENCES, hiddenRelationships: ["http://x/a"] };
    expect(applyPreset("semantic", chosen).hiddenRelationships).toEqual(["http://x/a"]);
    expect(applyStyleOverride(chosen, "?style=semantic").hiddenRelationships).toEqual(["http://x/a"]);
  });
});

describe("the sort key section", () => {
  it("is hidden in both presets", () => {
    expect(CLASSIC_PREFERENCES.showSortKeys).toBe(false);
    expect(SEMANTIC_PREFERENCES.showSortKeys).toBe(false);
  });

  it("does not make a preset read as custom", () => {
    expect(styleOf({ ...SEMANTIC_PREFERENCES, showSortKeys: true })).toBe("semantic");
    expect(styleOf({ ...CLASSIC_PREFERENCES, showSortKeys: true })).toBe("classic");
  });

  it("survives switching style, and a style link", () => {
    const shown = { ...CLASSIC_PREFERENCES, showSortKeys: true };
    expect(applyPreset("semantic", shown).showSortKeys).toBe(true);
    expect(applyStyleOverride(shown, "?style=semantic").showSortKeys).toBe(true);
  });
});

describe("presetFor", () => {
  it("maps a style name to its preferences", () => {
    expect(presetFor("classic")).toEqual(CLASSIC_PREFERENCES);
    expect(presetFor("semantic")).toEqual(SEMANTIC_PREFERENCES);
  });
});

describe("mergeChangedPreferences", () => {
  // Stored: semantic. The link ?style=classic makes the session classic.
  const stored = SEMANTIC_PREFERENCES;
  const inUse = applyStyleOverride(stored, "?style=classic");

  it("does not store the style of a link along with another change", () => {
    const merged = mergeChangedPreferences(stored, inUse, { ...inUse, showSortKeys: true });
    expect(merged).toEqual({ ...stored, showSortKeys: true });
  });

  it("stores a style the user chooses in such a session", () => {
    const custom = { ...stored, requireLabel: false };
    expect(mergeChangedPreferences(custom, inUse, applyPreset("semantic", inUse))).toEqual(SEMANTIC_PREFERENCES);
  });

  it("compares the hidden relationships by content", () => {
    const uris = ["http://example.org/p"];
    const merged = mergeChangedPreferences({ ...stored, hiddenRelationships: uris }, inUse, {
      ...inUse,
      hiddenRelationships: [...inUse.hiddenRelationships],
    });
    expect(merged.hiddenRelationships).toEqual(uris);
  });
});
