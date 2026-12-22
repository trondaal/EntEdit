import { describe, expect, it } from "vitest";
import { SORT_ORDERS, effectiveSortOrder, sortProbe, toOrderBy, type SortOrder } from "./searchSort";

describe("toOrderBy", () => {
  it("ranks without an orderBy", () => {
    expect(toOrderBy("relevance")).toBeUndefined();
  });

  it("breaks ties by title", () => {
    expect(toOrderBy("title")).toBe("sortTitle");
    expect(toOrderBy("creator")).toBe("sortName,sortTitle");
    expect(toOrderBy("oldest")).toBe("sortDate,sortTitle");
  });

  it("sorts newest first on the field whose default puts undated entities last", () => {
    expect(toOrderBy("newest")).toBe("-sortDateDesc,sortTitle");
  });
});

describe("SORT_ORDERS", () => {
  it("starts every tab with best match", () => {
    for (const orders of Object.values(SORT_ORDERS)) expect(orders[0]).toBe("relevance");
  });

  it("offers the same orders in every tab", () => {
    expect(SORT_ORDERS.manifestationsIndex).toEqual(SORT_ORDERS.worksIndex);
    expect(SORT_ORDERS.expressionsIndex).toEqual(SORT_ORDERS.worksIndex);
  });
});

describe("sortProbe", () => {
  it("names every sort field of the index once, ascending", () => {
    expect(sortProbe("worksIndex")).toBe("sortTitle,sortName,sortDateDesc,sortDate");
    expect(sortProbe("expressionsIndex")).toBe(sortProbe("worksIndex"));
    expect(sortProbe("manifestationsIndex")).toBe(sortProbe("worksIndex"));
  });
});

describe("effectiveSortOrder", () => {
  const all: SortOrder[] = ["relevance", "title", "creator", "newest", "oldest"];

  it("keeps the chosen order when there are search words", () => {
    for (const order of all) expect(effectiveSortOrder(order, true, true)).toBe(order);
  });

  it("shows a search with only filters by title instead of by an empty ranking", () => {
    expect(effectiveSortOrder("relevance", false, true)).toBe("title");
  });

  it("keeps another chosen order without search words", () => {
    expect(effectiveSortOrder("newest", false, true)).toBe("newest");
    expect(effectiveSortOrder("creator", false, true)).toBe("creator");
  });

  it("stays ranked when the index has no sort fields", () => {
    for (const order of all) {
      expect(effectiveSortOrder(order, true, false)).toBe("relevance");
      expect(effectiveSortOrder(order, false, false)).toBe("relevance");
    }
  });
});
