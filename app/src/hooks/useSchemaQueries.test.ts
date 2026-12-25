import { describe, expect, it } from "vitest";
import { buildDataPropertiesQuery } from "./useSchemaQueries";

const PERSON = "http://rdaregistry.info/Elements/c/C10004";

describe("buildDataPropertiesQuery", () => {
  it("requires a domain that covers the class", () => {
    const query = buildDataPropertiesQuery(PERSON, "en");
    expect(query).toContain(`<${PERSON}> rdfs:subClassOf* ?domain`);
    expect(query).toContain("?property rdfs:domain ?domain .");
    expect(query).not.toMatch(/OPTIONAL\s*\{\s*\?property rdfs:domain/);
  });

  it("lists every data property when no class is given", () => {
    const query = buildDataPropertiesQuery(undefined, "en");
    expect(query).not.toContain("rdfs:subClassOf*");
    expect(query).toContain("OPTIONAL { ?property rdfs:domain ?domain }");
  });
});
