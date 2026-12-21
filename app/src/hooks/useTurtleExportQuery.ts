import { useQuery } from "@tanstack/react-query";
import { SparqlClient } from "../utils/sparqlClient";
import type { PredObjBinding } from "../utils/turtleSerializer";
import { buildEntityExportQuery, collectStatements } from "../utils/turtleExportQueries";
import type { SparqlEndpointConfig } from "../types/sparql";

/**
 * On-demand hook that fetches all triples for an entity, with the
 * annotations on its own statements, for serializing as Turtle (`serializeToTurtle`).
 *
 * Queries WITHOUT inference to avoid duplicates from property subtype
 * hierarchies. Incoming triples (where this entity is the object) are
 * converted to the entity's perspective via owl:inverseOf.
 *
 * Uses `enabled: false` so the query only runs when `refetch()` is called.
 */
export function useTurtleExportQuery(
  config: SparqlEndpointConfig,
  entityUri: string | null,
) {
  const { data: bindings = null, isLoading, error, refetch } = useQuery<PredObjBinding[] | null, Error>({
    queryKey: ["turtle-export", config.url, entityUri],
    queryFn: async () => {
      if (!entityUri) return null;

      const client = new SparqlClient(config);
      const query = buildEntityExportQuery(entityUri);

      const response = await client.queryWithoutInference(query);
      return collectStatements(response.results.bindings);
    },
    enabled: false,
    staleTime: 0,
  });

  return { bindings, isLoading, error, refetch };
}
