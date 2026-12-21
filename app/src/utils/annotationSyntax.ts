/**
 * How a GraphDB server stores statements about statements, which decides how the
 * `entedit:valueOrder` annotations are deleted.
 *
 * - `rdf-star` (GraphDB 10 and 11): `<< s p o >>` is the triple itself, and an
 *   annotation is a statement with that triple as its subject.
 * - `rdf-1.2` (GraphDB 12): `<< s p o >>` stands for a reifier, a node of its own that
 *   points at the triple (`rdf:reifies`). In a DELETE template it is a new blank node,
 *   which SPARQL does not allow, so the reifier has to be named (`~ ?r`) and its
 *   statements deleted instead.
 *
 * Neither server accepts the other's form. Reading an annotation in a WHERE pattern and
 * adding one with INSERT DATA are written the same way for both, so only deletions
 * depend on this.
 */
import type { SparqlEndpointConfig } from "../types/sparql";
import { SparqlClient, SparqlError } from "./sparqlClient";

export type AnnotationSyntax = "rdf-star" | "rdf-1.2";

/** Uses the RDF 1.2 reifier syntax: a syntax error (400) on an RDF-star server. */
export const ANNOTATION_SYNTAX_PROBE =
  "ASK { << <urn:entedit:s> <urn:entedit:p> <urn:entedit:o> ~ ?reifier >> ?p ?o }";

const detected = new Map<string, Promise<AnnotationSyntax>>();

/**
 * Which syntax the endpoint understands, asked once per endpoint and page load.
 * Any failure other than a rejected query (network, login, server trouble) is
 * thrown and not remembered: a wrong guess would make the save fail anyway, with a
 * less useful message.
 */
export function detectAnnotationSyntax(config: SparqlEndpointConfig): Promise<AnnotationSyntax> {
  const known = detected.get(config.url);
  if (known) return known;
  const probe = new SparqlClient(config).query(ANNOTATION_SYNTAX_PROBE).then(
    (): AnnotationSyntax => "rdf-1.2",
    (error: unknown): AnnotationSyntax => {
      if (error instanceof SparqlError && error.status === 400) return "rdf-star";
      detected.delete(config.url);
      throw error;
    },
  );
  detected.set(config.url, probe);
  return probe;
}

/**
 * The two halves of an update that deletes every annotation on the triples matching
 * `s p o` (SPARQL terms or variables): the line for the DELETE template and the
 * pattern for the WHERE clause. For RDF 1.2 the annotation variables also match the
 * reifier's `rdf:reifies` statement, so no empty reifier is left behind.
 */
export function annotationDeletion(
  s: string,
  p: string,
  o: string,
  syntax: AnnotationSyntax,
): { template: string; pattern: string } {
  const annotation = "?annotationProperty ?annotationValue .";
  if (syntax === "rdf-1.2") {
    return {
      template: `?reifier ${annotation}`,
      pattern: `<< ${s} ${p} ${o} ~ ?reifier >> ${annotation}`,
    };
  }
  const annotated = `<< ${s} ${p} ${o} >> ${annotation}`;
  return { template: annotated, pattern: annotated };
}

const RDF_REIFIES = "<http://www.w3.org/1999/02/22-rdf-syntax-ns#reifies>";

/**
 * Like `annotationDeletion`, but for the annotations made with one property only; the
 * others on the same triples stay. In RDF 1.2 several annotations can share a
 * reifier (`{| a 1 ; b 2 |}`), so its `rdf:reifies` statement goes only when
 * nothing else is said about it.
 */
export function singleAnnotationDeletion(
  s: string,
  p: string,
  o: string,
  annotationProperty: string,
  syntax: AnnotationSyntax,
): { template: string; pattern: string } {
  const annotation = `${annotationProperty} ?annotationValue .`;
  if (syntax === "rdf-1.2") {
    return {
      template: `?reifier ${annotation} ?reifier ${RDF_REIFIES} ?reified .`,
      pattern: `<< ${s} ${p} ${o} ~ ?reifier >> ${annotation}
  OPTIONAL {
    ?reifier ${RDF_REIFIES} ?reified .
    FILTER NOT EXISTS {
      ?reifier ?other ?otherValue .
      FILTER(?other NOT IN (${annotationProperty}, ${RDF_REIFIES}))
    }
  }`,
    };
  }
  const annotated = `<< ${s} ${p} ${o} >> ${annotation}`;
  return { template: annotated, pattern: annotated };
}
