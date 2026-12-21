import { afterEach, describe, expect, it, vi } from "vitest";
import { detectAnnotationSyntax } from "./annotationSyntax";

const respond = (status: number, body = "{}") =>
  vi.fn(async () => new Response(body, { status }));

afterEach(() => vi.unstubAllGlobals());

// Each test uses an endpoint of its own: the answer is remembered per endpoint
describe("detectAnnotationSyntax", () => {
  it("takes an accepted query as RDF 1.2, and asks only once", async () => {
    const fetch = respond(200, '{"head":{},"boolean":false}');
    vi.stubGlobal("fetch", fetch);
    const config = { url: "http://a.test/repositories/r" };
    expect(await detectAnnotationSyntax(config)).toBe("rdf-1.2");
    expect(await detectAnnotationSyntax(config)).toBe("rdf-1.2");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("takes a syntax error as RDF-star", async () => {
    vi.stubGlobal("fetch", respond(400, "MALFORMED QUERY: Lexical error"));
    expect(await detectAnnotationSyntax({ url: "http://b.test/repositories/r" })).toBe("rdf-star");
  });

  it("does not guess, or remember, when the server cannot answer", async () => {
    const config = { url: "http://c.test/repositories/r" };
    vi.stubGlobal("fetch", respond(503));
    await expect(detectAnnotationSyntax(config)).rejects.toThrow(/503/);
    vi.stubGlobal("fetch", respond(200));
    expect(await detectAnnotationSyntax(config)).toBe("rdf-1.2");
  });
});
