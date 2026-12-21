import { useQuery } from "@tanstack/react-query";
import { SparqlClient } from "../utils/sparqlClient";
import type { PredObjBinding } from "../utils/turtleSerializer";
import { buildClassesExportQuery, collectStatements } from "../utils/turtleExportQueries";
import type { SparqlEndpointConfig, SparqlResult } from "../types/sparql";

/**
 * On-demand hook that fetches all triples for entities of the given classes,
 * with the annotations on their own statements, grouped by subject for
 * serializing as one Turtle document (`serializeGraphToTurtle`).
 *
 * When `classUris` is empty, exports every entity whose type is an active
 * class in the ontology.  When specific class URIs are provided, only
 * entities belonging to those classes are included.
 *
 * Uses `enabled: false` so the query only runs when `refetch()` is called.
 */
export function useAllEntitiesTurtleExportQuery(
  config: SparqlEndpointConfig,
  classUris: string[] = [],
) {
  const classKey = classUris.length > 0 ? [...classUris].sort().join(",") : "all";

  const { data: graph = null, isLoading, isFetching, error, refetch } = useQuery<
    Map<string, PredObjBinding[]> | null,
    Error
  >({
    queryKey: ["turtle-export-classes", config.url, classKey],
    queryFn: async () => {
      const client = new SparqlClient(config);

      const query = buildClassesExportQuery(classUris);

      const response = await client.queryWithoutInference(query);

      const rowsBySubject = new Map<string, SparqlResult[]>();
      for (const row of response.results.bindings) {
        const subjectUri = row.subject?.value;
        if (!subjectUri) continue;
        const rows = rowsBySubject.get(subjectUri);
        if (rows) rows.push(row);
        else rowsBySubject.set(subjectUri, [row]);
      }
      return new Map(
        [...rowsBySubject].map(([subject, rows]) => [subject, collectStatements(rows)]),
      );
    },
    enabled: false,
    staleTime: 0,
  });

  return { graph, isLoading: isLoading || isFetching, error, refetch };
}
