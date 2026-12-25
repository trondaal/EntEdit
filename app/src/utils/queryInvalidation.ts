import type { Query, QueryClient } from "@tanstack/react-query";

/**
 * Query key roots that represent schema/ontology data, not entity data.
 * These are left alone by a refresh and after a save, so neither pointlessly
 * re-fetches rarely-changing schema queries.
 */
const SCHEMA_QUERY_KEYS = new Set([
  "rdf-classes",
  "rdf-properties",
  "rdf-object-properties",
  "sort-key-properties",
  "wemi-properties",
  "agent-properties",
  "related-work-properties",
  "related-expression-properties",
  "related-manifestation-properties",
  "relationshipList",
]);

/** What the search indexes can do: a refresh asks again, a save cannot have changed it. */
const INDEX_QUERY_KEYS = new Set(["entity-index-available", "sortAvailable"]);

/** Entity data, and schema queries that failed: those have nothing worth keeping. */
const isRefreshable = (query: Query): boolean => {
  const root = query.queryKey[0];
  if (typeof root !== "string") return false;
  return !SCHEMA_QUERY_KEYS.has(root) || query.state.status === "error";
};

/**
 * Reloads all entity-related data (entities, labels, counts, search, exports, lists
 * opened under a result) while leaving schema caches alone. What is on screen is
 * fetched now, the rest when it is next shown. Used by the header's Refresh button to
 * pick up changes made by other users sharing the same database, and after an import.
 *
 * Resolves when the data on screen has been fetched, and rejects with the first
 * error if some of it could not be: the old data then stays on screen, which must not
 * be reported as refreshed.
 */
export const invalidateAllEntityData = async (queryClient: QueryClient): Promise<void> => {
  await queryClient.invalidateQueries({ predicate: isRefreshable });
  const failed = queryClient
    .getQueryCache()
    .findAll({ type: "active", predicate: isRefreshable })
    .find((query) => query.state.status === "error");
  if (failed) throw failed.state.error;
};

/**
 * After an entity was saved or deleted. Its title, label, names and links can be part of
 * any list, count, search result or filter, so everything but the schema is marked
 * stale. Only what is on screen is fetched again at once.
 */
export const invalidateAfterWrite = (queryClient: QueryClient): void => {
  void queryClient.invalidateQueries({
    predicate: (query) =>
      isRefreshable(query) && !INDEX_QUERY_KEYS.has(query.queryKey[0] as string),
  });
};

/**
 * After the address or the login changed. Queries are cached by address, so without this
 * a corrected login would change nothing until the page is reloaded. Everything is
 * asked again, the schema included, while loaded data stays on screen meanwhile
 * so that unsaved edits keep their form. Requests still running were made with the
 * old login and are dropped first.
 */
export const reloadAfterConnectionChange = async (queryClient: QueryClient): Promise<void> => {
  await queryClient.cancelQueries();
  await queryClient.invalidateQueries();
};
