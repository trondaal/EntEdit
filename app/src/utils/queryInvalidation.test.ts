import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  invalidateAfterWrite,
  invalidateAllEntityData,
  reloadAfterConnectionChange,
} from "./queryInvalidation";

const url = "http://example.org/repo";
let client: QueryClient;
let stops: Array<() => void>;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  stops = [];
});
afterEach(() => {
  stops.forEach((stop) => stop());
  client.clear();
});

/** A query on screen, as `useQuery` observes it. */
const show = (root: string, queryFn: () => Promise<unknown>) => {
  const observer = new QueryObserver(client, { queryKey: [root, url], queryFn });
  stops.push(observer.subscribe(() => {}));
  return observer;
};
const isStale = (root: string) => client.getQueryState([root, url])?.isInvalidated;

describe("invalidateAfterWrite", () => {
  it("marks every list, search and opened result list stale, whatever its key", () => {
    const roots = [
      "entity",
      "searchWorks",
      "searchFacets",
      "manifestations",
      "expressionsByWork",
      "expressionsByManifestation",
      "relation-targets",
      "relationshipUsage",
    ];
    roots.forEach((root) => client.setQueryData([root, url], "loaded"));
    invalidateAfterWrite(client);
    expect(roots.filter((root) => !isStale(root))).toEqual([]);
  });

  it("leaves the schema and the checks of the search indexes alone", () => {
    const roots = [
      "rdf-classes",
      "sort-key-properties",
      "relationshipList",
      "entity-index-available",
      "sortAvailable",
    ];
    roots.forEach((root) => client.setQueryData([root, url], "loaded"));
    invalidateAfterWrite(client);
    expect(roots.filter(isStale)).toEqual([]);
  });

  it("fetches only what is on screen", async () => {
    const shown = vi.fn(async () => "shown");
    show("entity", shown);
    await vi.waitFor(() => expect(client.getQueryData(["entity", url])).toBe("shown"));
    const hidden = vi.fn(async () => "hidden");
    await client.fetchQuery({ queryKey: ["searchWorks", url], queryFn: hidden });
    invalidateAfterWrite(client);
    await vi.waitFor(() => expect(shown).toHaveBeenCalledTimes(2));
    expect(hidden).toHaveBeenCalledTimes(1);
  });
});

describe("invalidateAllEntityData", () => {
  it("rejects when something on screen could not be fetched, and keeps the old data", async () => {
    const queryFn = vi.fn().mockResolvedValueOnce("old").mockRejectedValue(new Error("down"));
    const observer = show("entity", queryFn);
    await vi.waitFor(() => expect(observer.getCurrentResult().data).toBe("old"));
    await expect(invalidateAllEntityData(client)).rejects.toThrow("down");
    expect(observer.getCurrentResult().data).toBe("old");
  });

  it("asks again for schema data that failed, but not for schema data that is loaded", async () => {
    const failing = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue("classes");
    const loaded = vi.fn(async () => "properties");
    const classes = show("rdf-classes", failing);
    show("rdf-properties", loaded);
    await vi.waitFor(() => expect(classes.getCurrentResult().isError).toBe(true));
    await invalidateAllEntityData(client);
    expect(classes.getCurrentResult().data).toBe("classes");
    expect(loaded).toHaveBeenCalledTimes(1);
  });
});

describe("reloadAfterConnectionChange", () => {
  it("asks again with the new login, also for the schema and for what failed", async () => {
    const withLogin = (login: string) => async () => {
      if (login === "wrong") throw new Error("401");
      return login;
    };
    const observer = show("rdf-classes", withLogin("wrong"));
    await vi.waitFor(() => expect(observer.getCurrentResult().isError).toBe(true));
    // The query key is the same, so new options alone fetch nothing
    observer.setOptions({ queryKey: ["rdf-classes", url], queryFn: withLogin("right") });
    expect(observer.getCurrentResult().isError).toBe(true);
    await reloadAfterConnectionChange(client);
    expect(observer.getCurrentResult().data).toBe("right");
  });

  it("drops a request still running with the old login", async () => {
    const observer = show("entity", () => new Promise(() => {}));
    observer.setOptions({ queryKey: ["entity", url], queryFn: async () => "new login" });
    await reloadAfterConnectionChange(client);
    expect(observer.getCurrentResult().data).toBe("new login");
  });
});
