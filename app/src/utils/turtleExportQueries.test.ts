import { describe, expect, it } from "vitest";
import type { SparqlBinding, SparqlResult } from "../types/sparql";
import { buildEntityExportQuery, collectStatements } from "./turtleExportQueries";

const ENTEDIT = "http://oslomet.no/abi/vocab#";
const uri = (value: string): SparqlBinding => ({ type: "uri", value });
const lit = (value: string, lang?: string): SparqlBinding =>
  lang ? { type: "literal", value, "xml:lang": lang } : { type: "literal", value };
const row = (object: SparqlBinding, annotation?: string, annotationValue?: SparqlBinding) =>
  ({
    predicate: uri("http://example.org/p"),
    object,
    ...(annotation ? { annotation: uri(ENTEDIT + annotation), annotationValue } : {}),
  }) as SparqlResult;

describe("collectStatements", () => {
  it("joins the rows of one statement's annotations", () => {
    const statements = collectStatements([
      row(uri("http://example.org/e1"), "valueOrder", lit("2")),
      row(uri("http://example.org/e1"), "valueTitle", lit("Printed title", "en")),
      row(uri("http://example.org/e2")),
    ]);
    expect(statements).toHaveLength(2);
    expect(statements[0].order).toBe(2);
    expect(statements[0].annotations?.map((a) => a.object.value)).toEqual(["Printed title"]);
    expect(statements[1]).toEqual({
      predicate: uri("http://example.org/p"),
      object: uri("http://example.org/e2"),
    });
  });

  it("counts rows that come twice once", () => {
    const rows = [
      row(uri("http://example.org/e1"), "valueOrder", lit("0")),
      row(uri("http://example.org/e1"), "valueTitle", lit("Printed title", "en")),
    ];
    const statements = collectStatements([...rows, ...rows]);
    expect(statements).toHaveLength(1);
    expect(statements[0].annotations).toHaveLength(1);
  });

  it("keeps values apart that differ in language only, or in being a URI", () => {
    const values = [lit("Sult", "no"), lit("Sult", "en"), lit("Sult"), uri("Sult")];
    expect(collectStatements(values.map((value) => row(value)))).toHaveLength(4);
  });
});

describe("buildEntityExportQuery", () => {
  it("asks for the order, title and credit of the entity's own statements", () => {
    const query = buildEntityExportQuery("http://example.org/m1");
    expect(query).toContain("<< <http://example.org/m1> ?predicate ?object >> ?annotation");
    for (const name of ["valueOrder", "valueTitle", "valueCredit"]) {
      expect(query).toContain(`<${ENTEDIT}${name}>`);
    }
  });
});
