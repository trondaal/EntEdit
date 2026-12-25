import { SparqlError, isResourceLimitError } from "./sparqlClient";

/** Why data could not be loaded, as the last part of a `loadError.*` translation key. */
export type LoadErrorReason =
  | "network"
  | "unauthorized"
  | "forbidden"
  | "tooLarge"
  | "server"
  | "unknown";

export const loadErrorReason = (error: unknown): LoadErrorReason => {
  // A time or memory limit is reported as an ordinary server error, but trying again,
  // or asking for less, can help where it would not for a rejected query
  if (isResourceLimitError(error)) return "tooLarge";
  return error instanceof SparqlError ? error.code : "unknown";
};
