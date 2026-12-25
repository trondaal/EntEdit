import { describe, it, expect, vi, afterEach } from "vitest";
import { SparqlClient, SparqlError, isResourceLimitError } from "./sparqlClient";

const config = { url: "http://localhost:7200/repositories/EntEdit" };

type FetchImpl = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

/** Installs a typed fetch spy on globalThis and returns it so call arguments
 * (url, RequestInit) can be asserted with proper types. */
function mockFetch(impl: FetchImpl) {
  const spy = vi.fn(impl);
  vi.stubGlobal("fetch", spy);
  return spy;
}

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response;
}

function errorResponse(status: number, statusText = "Error"): Response {
  return {
    ok: false,
    status,
    statusText,
    text: async () => `server said ${status}`,
    json: async () => ({}),
  } as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("SparqlClient.query", () => {
  it("POSTs the query and returns parsed JSON", async () => {
    const payload = { head: { vars: [] }, results: { bindings: [] } };
    mockFetch(async () => jsonResponse(payload));
    const client = new SparqlClient(config);
    const result = await client.query("SELECT * WHERE { ?s ?p ?o }");
    expect(result).toEqual(payload);
  });

  it("sends infer=true for query() and infer=false for queryWithoutInference()", async () => {
    const spy = mockFetch(async () => jsonResponse({ results: { bindings: [] } }));
    const client = new SparqlClient(config);

    await client.query("SELECT 1");
    let body = spy.mock.calls[0][1]!.body as URLSearchParams;
    expect(body.get("infer")).toBe("true");

    await client.queryWithoutInference("SELECT 1");
    body = spy.mock.calls[1][1]!.body as URLSearchParams;
    expect(body.get("infer")).toBe("false");
  });

  it("adds a Basic auth header only when credentials are present", async () => {
    const spy = mockFetch(async () => jsonResponse({ results: { bindings: [] } }));

    await new SparqlClient(config).query("SELECT 1");
    let headers = spy.mock.calls[0][1]!.headers as Record<string, string>;
    expect(headers["Authorization"]).toBeUndefined();

    await new SparqlClient({ ...config, username: "u", password: "p" }).query("SELECT 1");
    headers = spy.mock.calls[1][1]!.headers as Record<string, string>;
    expect(headers["Authorization"]).toBe(`Basic ${btoa("u:p")}`);
  });

  it("sends a login with any characters as UTF-8", async () => {
    const spy = mockFetch(async () => jsonResponse({ results: { bindings: [] } }));
    await new SparqlClient({ ...config, username: "bjørn", password: "łąka€" }).query("SELECT 1");
    const { Authorization } = spy.mock.calls[0][1]!.headers as Record<string, string>;
    const bytes = Uint8Array.from(atob(Authorization.replace("Basic ", "")), (c) => c.charCodeAt(0));
    expect(new TextDecoder().decode(bytes)).toBe("bjørn:łąka€");
  });

  it.each([
    [401, "unauthorized"],
    [403, "forbidden"],
    [405, "forbidden"],
    [500, "server"],
  ])("classifies HTTP %i as a SparqlError with code %s", async (status, code) => {
    mockFetch(async () => errorResponse(status as number));
    const client = new SparqlClient(config);
    await expect(client.query("SELECT 1")).rejects.toMatchObject({
      name: "SparqlError",
      code,
      status,
    });
  });

  it("wraps a network failure as a SparqlError with code 'network'", async () => {
    mockFetch(async () => {
      throw new TypeError("Failed to fetch");
    });
    const client = new SparqlClient(config);
    const err = await client.query("SELECT 1").catch((e) => e);
    expect(err).toBeInstanceOf(SparqlError);
    expect(err.code).toBe("network");
  });

  it("re-throws an AbortError untouched (cancellation, not a network error)", async () => {
    mockFetch(async () => {
      const e = new Error("aborted");
      e.name = "AbortError";
      throw e;
    });
    const client = new SparqlClient(config);
    const err = await client.query("SELECT 1").catch((e) => e);
    expect(err).not.toBeInstanceOf(SparqlError);
    expect(err.name).toBe("AbortError");
  });
});

describe("which logins the browser may add", () => {
  const withLogin = { ...config, username: "u", password: "p" };
  const ok = async () => ({ ok: true, status: 204, statusText: "No Content" }) as Response;

  it("keeps the browser from adding one when the app has none configured", async () => {
    const spy = mockFetch(async () => jsonResponse({ results: { bindings: [] } }));
    await new SparqlClient(config).query("SELECT 1");
    await new SparqlClient(config).queryWithoutInference("SELECT 1");
    expect(spy.mock.calls.map((call) => call[1]!.credentials)).toEqual(["omit", "omit"]);
  });

  it("does the same for updates and imports", async () => {
    const spy = mockFetch(ok);
    await new SparqlClient(config).update("INSERT DATA {}");
    await new SparqlClient(config).import("<a> <b> <c> .", "text/turtle");
    expect(spy.mock.calls.map((call) => call[1]!.credentials)).toEqual(["omit", "omit"]);
  });

  it("does not interfere when the app has a login of its own", async () => {
    const spy = mockFetch(async () => jsonResponse({ results: { bindings: [] } }));
    await new SparqlClient(withLogin).query("SELECT 1");
    expect(spy.mock.calls[0][1]!.credentials).toBe("same-origin");
  });

  it("treats a user name without a password as no login", async () => {
    const spy = mockFetch(async () => jsonResponse({ results: { bindings: [] } }));
    await new SparqlClient({ ...config, username: "u" }).query("SELECT 1");
    expect(spy.mock.calls[0][1]!.credentials).toBe("omit");
  });
});

describe("SparqlClient.update", () => {
  it("POSTs to the /statements endpoint", async () => {
    const spy = mockFetch(
      async () =>
        ({ ok: true, status: 204, statusText: "No Content" }) as Response,
    );
    await new SparqlClient(config).update("INSERT DATA {}");
    expect(spy.mock.calls[0][0]).toBe(`${config.url}/statements`);
  });

  it("classifies a 403 write rejection as 'forbidden'", async () => {
    mockFetch(async () => errorResponse(403, "Forbidden"));
    const err = await new SparqlClient(config).update("INSERT DATA {}").catch((e) => e);
    expect(err).toBeInstanceOf(SparqlError);
    expect(err.code).toBe("forbidden");
  });
});

describe("isResourceLimitError", () => {
  it("recognises GraphDB's memory, heap and timeout limits", () => {
    const failed = (text: string) => new SparqlError("server", `SPARQL query failed: 500 . ${text}`, 500);
    expect(isResourceLimitError(failed("Query evaluation error: Memory limit 262144000 for sparql query reached"))).toBe(true);
    expect(isResourceLimitError(failed("Insufficient free Heap Memory 249Mb for group by and distinct"))).toBe(true);
    expect(isResourceLimitError(failed("Query interrupted: Query evaluation took too long"))).toBe(true);
  });

  it("leaves other failures alone", () => {
    expect(isResourceLimitError(new SparqlError("server", "SPARQL query failed: 400 . MALFORMED QUERY", 400))).toBe(false);
    expect(isResourceLimitError(new SparqlError("network", "SPARQL query network error"))).toBe(false);
    expect(isResourceLimitError("Memory limit reached")).toBe(false);
  });
});
