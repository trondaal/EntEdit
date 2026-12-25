import { describe, expect, it } from "vitest";
import { loadErrorReason } from "./loadError";
import { SparqlError } from "./sparqlClient";

describe("loadErrorReason", () => {
  it("follows the classification of a failed request", () => {
    expect(loadErrorReason(new SparqlError("unauthorized", "401", 401))).toBe("unauthorized");
    expect(loadErrorReason(new SparqlError("network", "Failed to fetch"))).toBe("network");
  });

  it("tells a time or memory limit from other server errors", () => {
    expect(loadErrorReason(new SparqlError("server", "Query evaluation took too long", 500))).toBe("tooLarge");
    expect(loadErrorReason(new SparqlError("server", "500 Internal Server Error", 500))).toBe("server");
  });

  it("does not guess about other errors", () => {
    expect(loadErrorReason(new SyntaxError("Unexpected token"))).toBe("unknown");
  });
});
