#!/bin/sh
set -e

GRAPHDB_URL="${GRAPHDB_URL:-http://graphdb:7200}"
REPO="${GRAPHDB_REPO:-EntEdit}"
DATA_DIR="/import-data"
CONFIG_FILE="/repo-config.ttl"
SPARQL_DIR="/sparql-updates"
FORCE_REINIT="${FORCE_REINIT:-0}"

INIT_MARKER_GRAPH="urn:entedit:init-marker"
INIT_MARKER_PRED="http://entedit.org/ns#initializedAt"
INIT_MARKER_SUBJ="urn:entedit:init"

# --- Phase 0: Wait for GraphDB, then create repository if needed ---

echo "Waiting for GraphDB to be ready..."
until curl -sf "${GRAPHDB_URL}/rest/repositories" > /dev/null 2>&1; do
  sleep 2
done
echo "GraphDB is ready."

# GraphDB 12 starts without a licence but refuses every query. Wait for the user to add
# one. (10 reports its built-in free licence as valid; a server that does not tell, e.g.
# because it requires a login, is not waited for.)
licence_missing() {
  curl -s "${GRAPHDB_URL}/rest/graphdb-settings/license" 2>/dev/null |
    grep -q '"valid"[[:space:]]*:[[:space:]]*false'
}

if licence_missing; then
  echo "GraphDB has no valid licence yet. Add it in the GraphDB Workbench (port 7200 on this"
  echo "computer unless you chose another), under Setup > License. Waiting for it..."
  while licence_missing; do
    sleep 5
  done
  echo "Licence found."
fi

if curl -sf "${GRAPHDB_URL}/rest/repositories/${REPO}" > /dev/null 2>&1; then
  echo "Repository '${REPO}' already exists."
else
  echo "Creating repository '${REPO}'..."
  http_code=$(curl -s -o /tmp/create-repo.out -w "%{http_code}" \
    -X POST "${GRAPHDB_URL}/rest/repositories" \
    -F "config=@${CONFIG_FILE};type=text/turtle")

  if [ "$http_code" = "201" ]; then
    echo "Repository created."
  else
    echo "ERROR: Failed to create repository (HTTP $http_code)"
    cat /tmp/create-repo.out
    exit 1
  fi
fi

echo "Waiting for repository '${REPO}' to be available..."
until curl -sf "${GRAPHDB_URL}/repositories/${REPO}/size" > /dev/null 2>&1; do
  sleep 2
done
echo "Repository ready."

# --- Phase 1: Decide whether to run full init ---

# Answers an ASK query with "true" or "false", or "unknown" when GraphDB gave no proper
# answer (an error, a timeout, a page from something else). Never read "unknown" as
# "false": a repository full of data would then be taken for a new one.
ask() {
  tries=0
  while :; do
    response=$(curl -sf -G "${GRAPHDB_URL}/repositories/${REPO}" \
      --data-urlencode "query=$1" \
      --data-urlencode "infer=false" \
      -H "Accept: application/sparql-results+json" 2>/dev/null || true)
    if echo "$response" | grep -q '"boolean"[[:space:]]*:[[:space:]]*true'; then
      echo true; return
    elif echo "$response" | grep -q '"boolean"[[:space:]]*:[[:space:]]*false'; then
      echo false; return
    fi
    tries=$((tries + 1))
    if [ "$tries" -ge 10 ]; then echo unknown; return; fi
    sleep "${ASK_RETRY_SECONDS:-3}"
  done
}

stop_unknown() {
  echo "ERROR: GraphDB did not answer whether $1."
  echo "Nothing was changed. Check the GraphDB log, then start this container again."
  exit 1
}

# Sends an update; the HTTP code goes to $http_code and the answer to /tmp/update.out
update() {
  http_code=$(curl -s -o /tmp/update.out -w "%{http_code}" \
    -X POST "${GRAPHDB_URL}/repositories/${REPO}/statements" \
    -H "Content-Type: application/sparql-update" \
    --data-binary "$1") || http_code=000
  [ "$http_code" = "204" ]
}

DATA_GRAPH="http://entedit.org/data"
GRAPH_PREFIX="${VOCABULARY_GRAPH_PREFIX:-http://entedit.org/graph/}"

if [ "$FORCE_REINIT" = "1" ]; then
  echo "FORCE_REINIT=1 — forcing full re-initialization (existing data and connectors will be wiped)."
else
  marker=$(ask "ASK { GRAPH <${INIT_MARKER_GRAPH}> { <${INIT_MARKER_SUBJ}> <${INIT_MARKER_PRED}> ?v } }")
  case "$marker" in
    true)
      echo "Init marker present — repository is already initialized. Skipping init."
      echo "To force a full re-init, restart this container with FORCE_REINIT=1."
      exit 0
      ;;
    unknown) stop_unknown "the repository is already initialized" ;;
  esac
  echo "Init marker not found — running initialization."
fi

# --- Phase 2: Clear what is about to be loaded ---
#
# Everything is cleared only when FORCE_REINIT=1 asks for it. A repository without the
# marker is usually new, but it can also be one whose first initialization failed half way
# and that somebody has worked in since, so only the vocabulary graphs, which this script
# owns, are emptied: loading a file twice would duplicate its blank nodes. The examples
# are loaded only into an empty data graph, or examples deleted by a user would come back.
# (Connectors survive a clear and are dropped in their own .sparql files.)

LOAD_EXAMPLES=1
if [ "$FORCE_REINIT" = "1" ]; then
  echo "Clearing repository contents (CLEAR ALL)..."
  if update 'CLEAR ALL'; then
    echo "Repository cleared."
  else
    echo "ERROR: Failed to clear repository (HTTP $http_code)"
    cat /tmp/update.out
    exit 1
  fi
else
  has_data=$(ask "ASK { GRAPH <${DATA_GRAPH}> { ?s ?p ?o } }")
  case "$has_data" in
    true)
      LOAD_EXAMPLES=0
      echo "The data graph already has content: it is kept, and the examples are not imported."
      ;;
    unknown) stop_unknown "the repository holds any data" ;;
  esac
  for dir in "$DATA_DIR"/types/*/; do
    [ -d "$dir" ] || continue
    graph="${GRAPH_PREFIX}$(basename "$dir")"
    if ! update "CLEAR SILENT GRAPH <${graph}>"; then
      echo "ERROR: Failed to clear the vocabulary graph <${graph}> (HTTP $http_code)"
      cat /tmp/update.out
      exit 1
    fi
  done
fi

# What went wrong, one line each. A file and not a variable: the loops below run in a
# subshell. The marker is written only when it stays empty, so that the next start tries again.
PROBLEMS=$(mktemp)
TMP_STMT_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_STMT_DIR" "$PROBLEMS"' EXIT

# --- Phase 3: Import RDF data files ---
#
# Every folder under /import-data/types goes into a named graph of its own
# (<prefix><folder>), so that vocabulary and profile can each be dropped and
# reloaded without touching the rest. tools/install-vocabularies.sh does the same
# on an existing repository and uses the same names. The example data under
# /import-data/testdata goes into the data graph, where everything users create and
# import goes too: an entity is then stored in one place whichever way it arrived,
# and an example imported again later merges instead of becoming a second copy.
# (Installations made before this kept the examples in http://entedit.org/examples.)

find "$DATA_DIR" -type f \( -name "*.ttl" -o -name "*.nt" -o -name "*.rdf" \) | sort | while read -r file; do
  filename=$(basename "$file")
  ext="${filename##*.}"

  case "$ext" in
    ttl) ctype="text/turtle" ;;
    nt)  ctype="application/n-triples" ;;
    rdf) ctype="application/rdf+xml" ;;
    *)   echo "  SKIP: $filename (unknown extension)"; continue ;;
  esac

  case "$file" in
    "$DATA_DIR"/testdata/*)
      [ "$LOAD_EXAMPLES" = 1 ] || continue
      target_url="${GRAPHDB_URL}/repositories/${REPO}/statements?context=$(printf '%s' "<${DATA_GRAPH}>" | sed 's|<|%3C|;s|>|%3E|;s|#|%23|g')"
      target_label="(data graph)"
      ;;
    "$DATA_DIR"/types/*/*)
      layer="${file#"$DATA_DIR"/types/}"
      layer="${layer%%/*}"
      target_url="${GRAPHDB_URL}/repositories/${REPO}/statements?context=$(printf '%s' "<${GRAPH_PREFIX}${layer}>" | sed 's|<|%3C|;s|>|%3E|;s|#|%23|g')"
      target_label="(${layer} graph)"
      ;;
    *)
      target_url="${GRAPHDB_URL}/repositories/${REPO}/statements"
      target_label="(default graph)"
      ;;
  esac

  shown="${file#"$DATA_DIR"/}"
  printf "  Importing %-62s %s " "${shown#types/}..." "$target_label"
  http_code=$(curl -s -o /tmp/import.out -w "%{http_code}" \
    -X POST "$target_url" \
    -H "Content-Type: ${ctype}" \
    --data-binary "@${file}") || http_code=000

  if [ "$http_code" = "204" ]; then
    echo "OK"
  else
    echo "FAILED (HTTP $http_code)"
    echo "import of ${shown} (HTTP $http_code)" >> "$PROBLEMS"
    [ "$http_code" = "000" ] || head -c 300 /tmp/import.out
    echo
  fi
done

echo "Import finished."

# --- Phase 4: SPARQL UPDATE queries (Lucene connector definitions) ---
#
# Each file may contain multiple ';'-separated statements (a drop followed by
# a create). We split on lines that are exactly ';' and run each statement as
# its own request. The drops are conditional, so they succeed on a first run too
# and any failure here is a real one.

if [ -d "$SPARQL_DIR" ]; then
  echo "Running SPARQL updates..."
  find "$SPARQL_DIR" -type f -name "*.sparql" | sort | while read -r file; do
    filename=$(basename "$file")
    echo "  File: $filename"

    # Split on lines that are exactly ';' (ignoring surrounding whitespace).
    rm -f "$TMP_STMT_DIR"/part_*.sparql
    awk -v outdir="$TMP_STMT_DIR" '
      BEGIN { n = 1; out = outdir "/part_001.sparql" }
      /^[[:space:]]*;[[:space:]]*$/ {
        close(out); n++;
        out = sprintf("%s/part_%03d.sparql", outdir, n);
        next
      }
      { print > out }
    ' "$file"

    for stmt in "$TMP_STMT_DIR"/part_*.sparql; do
      [ -s "$stmt" ] || continue
      stmt_name=$(basename "$stmt")
      printf "    Executing %-20s" "$stmt_name..."
      if update "@${stmt}"; then
        echo "OK"
      else
        echo "FAILED (HTTP $http_code)"
        echo "search index ${filename}, ${stmt_name} (HTTP $http_code)" >> "$PROBLEMS"
        [ "$http_code" = "000" ] || head -c 300 /tmp/update.out
        echo
      fi
    done
  done
  echo "SPARQL updates finished."
fi

# --- Phase 5: Write init marker ---

if [ -s "$PROBLEMS" ]; then
  echo
  echo "ERROR: the initialization is incomplete:"
  sed 's/^/  - /' "$PROBLEMS"
  echo "Start this container again (docker compose up) to try once more. Data that users"
  echo "have entered is kept."
  exit 1
fi

timestamp=$(date -u +%Y-%m-%dT%H:%M:%SZ)
marker_update="INSERT DATA { GRAPH <${INIT_MARKER_GRAPH}> { <${INIT_MARKER_SUBJ}> <${INIT_MARKER_PRED}> \"${timestamp}\" } }"

echo "Writing init marker..."
if update "$marker_update"; then
  echo "Init marker written (${timestamp})."
else
  echo "ERROR: Failed to write init marker (HTTP $http_code)"
  cat /tmp/update.out
  exit 1
fi

echo "Initialization complete."
