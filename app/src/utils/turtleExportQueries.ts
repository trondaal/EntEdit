import type { SparqlResult } from "../types/sparql";
import { sanitizeSparqlUri } from "./labelUtils";
import { termFromBinding, termKey } from "./rdfTerms";
import { notDeprecated } from "./sparqlFragments";
import { EXPORTED_ANNOTATIONS, VALUE_ORDER, type PredObjBinding } from "./turtleSerializer";

/** The annotations on a statement, one row for each. */
const annotationsOf = (s: string, p: string, o: string) => `OPTIONAL {
      << ${s} ${p} ${o} >> ?annotation ?annotationValue .
      FILTER(?annotation IN (${EXPORTED_ANNOTATIONS.map((uri) => `<${uri}>`).join(", ")}))
    }`;

/** Everything stated about one entity, seen from the entity. */
export const buildEntityExportQuery = (entityUri: string): string => {
  const uri = sanitizeSparqlUri(entityUri);
  return `
PREFIX owl: <http://www.w3.org/2002/07/owl#>
PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX entedit: <http://oslomet.no/abi/vocab#>

SELECT ?predicate ?object ?annotation ?annotationValue
FROM <http://www.ontotext.com/explicit>
WHERE {
  {
    # Outgoing explicitly asserted triples.
    # Drop rdf:type assertions to a supertype when a more specific
    # type is also asserted on the same subject.
    <${uri}> ?predicate ?object .
    FILTER NOT EXISTS {
      <${uri}> a ?moreSpecific .
      ?moreSpecific rdfs:subClassOf+ ?object .
      FILTER(?moreSpecific != ?object && ?predicate = rdf:type)
    }
    ${annotationsOf(`<${uri}>`, "?predicate", "?object")}
  }
  UNION
  {
    # Incoming triples converted via owl:inverseOf.
    # Skip when the explicit outgoing triple already exists, to
    # avoid duplicating it via the inverse property.
    ?object ?incomingPred <${uri}> .
    ?predicate owl:inverseOf ?incomingPred .
    ${notDeprecated("?predicate")}
    FILTER NOT EXISTS { <${uri}> ?predicate ?object }
  }
}
ORDER BY ?predicate ?object
`;
};

/** The same for all entities of the classes; for every active class when none is given. */
export const buildClassesExportQuery = (classUris: string[]): string => {
  // Build the class filter: either a VALUES clause for selected classes,
  // or fall back to all active classes from the ontology
  const classFilter = classUris.length > 0
    ? `VALUES ?class { ${classUris.map((u) => `<${sanitizeSparqlUri(u)}>`).join(" ")} }`
    : `?class a owl:Class . ?class entedit:status "class" .`;

  return `
PREFIX owl: <http://www.w3.org/2002/07/owl#>
PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX entedit: <http://oslomet.no/abi/vocab#>

SELECT ?subject ?predicate ?object ?annotation ?annotationValue
FROM <http://www.ontotext.com/explicit>
WHERE {
  ?subject a ?class .
  ${classFilter}
  {
    ?subject ?predicate ?object .
    FILTER NOT EXISTS {
      ?subject a ?moreSpecific .
      ?moreSpecific rdfs:subClassOf+ ?object .
      FILTER(?moreSpecific != ?object && ?predicate = rdf:type)
    }
    ${annotationsOf("?subject", "?predicate", "?object")}
  }
  UNION
  {
    ?other ?incomingPred ?subject .
    ?predicate owl:inverseOf ?incomingPred .
    ${notDeprecated("?predicate")}
    FILTER NOT EXISTS { ?subject ?predicate ?other }
    BIND(?other AS ?object)
  }
}
ORDER BY ?subject ?predicate ?object
`;
};

/**
 * Turns the rows of an export query about one subject into its statements. A
 * statement with several annotations comes as one row for each of them, and all its
 * rows again for an entity of two exported classes.
 */
export function collectStatements(rows: SparqlResult[]): PredObjBinding[] {
  const statements = new Map<string, PredObjBinding>();
  for (const row of rows) {
    const key = `${row.predicate.value}\u0000${row.object.type}\u0000${termKey(termFromBinding(row.object))}`;
    let statement = statements.get(key);
    if (!statement) {
      statement = { predicate: row.predicate, object: row.object };
      statements.set(key, statement);
    }
    if (!row.annotation) continue;
    if (row.annotation.value === VALUE_ORDER) {
      // Stored twice with different positions (e.g. in two graphs): the first one counts
      const order = parseInt(row.annotationValue.value, 10);
      statement.order = Math.min(order, statement.order ?? order);
    } else {
      const annotations = (statement.annotations ??= []);
      const value = termKey(termFromBinding(row.annotationValue));
      const known = annotations.some(
        (other) =>
          other.predicate.value === row.annotation.value &&
          termKey(termFromBinding(other.object)) === value,
      );
      if (!known) annotations.push({ predicate: row.annotation, object: row.annotationValue });
    }
  }
  return [...statements.values()];
}
