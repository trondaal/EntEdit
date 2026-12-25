# Advanced setup and development

Building the images, developing the app, hosting it on your own server, and
administering many repositories. For ordinary installation see
[README.md](README.md).

## Contents

- [What the running system is made of](#what-the-running-system-is-made-of)
- [Running from a source checkout](#running-from-a-source-checkout)
- [Development](#development)
- [Self-hosting EntEdit and GraphDB](#self-hosting-entedit-and-graphdb)
- [Publishing to Docker Hub](#publishing-to-docker-hub)
- [Moving data from an installation made before December 2026](#moving-data-from-an-installation-made-before-december-2026)
- [Provisioning many repositories](#provisioning-many-repositories)
- [Repository structure](#repository-structure)
- [Tech stack](#tech-stack)

## What the running system is made of

The Docker installation starts three services:

| Service | URL | Description |
|---|---|---|
| Web app | http://localhost/entedit/ | EntEdit interface, served by nginx |
| GraphDB | http://localhost:7200 | The database, with its Workbench for administration |
| `graphdb-init` | — | Runs once, then exits |

The host ports are set by `ENTEDIT_PORT` (default 80) and `GRAPHDB_PORT`
(default 7200), for machines where either is already taken. Nothing else needs
changing: the app derives its default endpoint and the Workbench link from its
own origin.

`graphdb-init` creates the `EntEdit` repository with RDFS-Plus reasoning, imports
the vocabulary and the example entities (the vocabulary goes into named graphs of its own so
it can be reloaded; the examples go into `http://entedit.org/data`, with everything else users
create, and are deleted in the editor when they are not wanted), and creates the Lucene
full-text indexes. It then writes a marker
triple, so later restarts skip the import. To wipe the data and import again,
restart that service with `FORCE_REINIT=1`; nothing else makes it delete data.

If a file or an index fails, the service lists what failed, writes no marker and exits with an
error, and the next `up` tries again: it reloads the vocabulary graphs, and imports the examples
only when the data graph is empty. If GraphDB does not answer whether the repository is
initialised, the service stops without changing anything.

If full-text search ever misses entities that clearly match — or returns them
inconsistently between identical searches — the Lucene index is out of step with
the data rather than the query being wrong. Rebuild it from the Workbench's
SPARQL editor, without touching the data:

```sparql
PREFIX : <http://www.ontotext.com/connectors/lucene#>
PREFIX inst: <http://www.ontotext.com/connectors/lucene/instance#>
INSERT DATA { inst:expressionsIndex :repairConnector "" }
```

The same works for `inst:manifestationsIndex`, `inst:worksIndex` and `inst:entitiesIndex`. GraphDB logs how many
entities it reindexed.

**The editor's entity lists on a large repository.** `entitiesIndex`
(`database/lucene_connectors/entities_index.sparql`) lets the editor sort, page,
count and filter the entities of a class inside the index; without it the lists
are sorted with SPARQL, which took about 25 s at 1.5 million expressions. The
editor uses the index when it exists and is `BUILT`, and falls back to SPARQL
otherwise, so a repository created before the index existed works as before.
Add it to an existing repository by running the file in the Workbench's SPARQL
editor (or `tools/install-vocabularies.sh -e <endpoint> --skip-vocabularies`);
the first build reads every label and takes some minutes at a million entities.
Details that follow from the index:

- The filter box matches the *beginning of words* of the label (every word typed
  must begin one), not any substring, and searches the labels in every language.
- The order comes from one label per entity, compared as plain text, upper case
  before lower case, so "de Gaulle" sorts after "Zebra". An entity with labels in
  several languages is placed by one of them (not necessarily the one shown). The
  labels shown follow the language chosen in the application: selected language,
  then no language tag, then English (Norwegian when English is selected), then any label, and
  the URI only for an entity without a label.
- It indexes the classes in the connector's `types` (work, expression,
  manifestation, item, agent, person, corporate body, family). A class added to
  the editor's profile needs adding there, and the connector recreating, to get
  an indexed list; other classes keep using SPARQL.

**Sorting the search results.** The "Sort by" menu (best match, title, creator,
newest, oldest) is done by the Lucene index with `lucene:orderBy`, on the fields
`sortTitle`, `sortName`, `sortDate` and `sortDateDesc` of `manifestationsIndex`,
`expressionsIndex` and `worksIndex`; a sorted page costs what a ranked one does
(3–15 ms for the first page over 1.36 million works). Indexes created before these
fields existed refuse a sorted query, so the app tries one sorted query per index
and offers the menu only where it succeeds: such a repository searches as before,
ranked. To add sorting, run the three files again (Workbench SPARQL editor, or
`tools/install-vocabularies.sh -e <endpoint> --skip-vocabularies`, which also
rebuilds `entitiesIndex`); they replace the indexes and keep the data. In a
Docker installation, run them in the Workbench: the init container only runs them
on a new repository, and `FORCE_REINIT=1` would delete the data.

Each sort field takes the entity's **sort key** when it has one: `entedit:P17` sort
title, `P18` sort name, `P19` sort date, edited in the editor's sort key section
(hidden until *Show the sort key section* is ticked in the settings; it needs a
profile loaded after the keys were added). The keys are subproperties of
`rdau:P61166` "has access point for resource", which nothing in EntEdit displays
or indexes, so they are never searched or shown in the results. Without a key the
ordinary value is used: the title (an expression without one takes its work's),
the preferred name of the work's first creator (an expression takes its work's
sort name first, a publication that of an embodied expression or its work), the
date. In the connector each field is a group of parts (`sortTitle$key`,
`sortTitle$title`, …): the first part in definition order that has a value gives
it, so the default must be on the last part only — on an earlier part it fills the
field and the later parts are never reached. A changed key, also one on a work
that its expressions and publications fall back on, is reindexed on save. What the
index can sort follows from Lucene: it compares the stored value byte by byte and
cannot transform it, so

- titles are compared as recorded, upper case before lower case: titles in
  quotation marks first, a title beginning with a small or accented letter (or
  Æ, Ø, Å) after Z — a sort key is the way to fix one;
- a date sorts only when it begins with a four-digit year; `[2008]` or
  `cop. 2010` counts as no date, and so does a work or expression without one,
  which is common outside the ISFDB data;
- each part holds one value: of several creators or dates, the first in storage
  order (usually the order they were entered) is used; an anthology is placed
  under one of its authors unless it has a sort name;
- entities without any value come last, by a `defaultValue` in the connector.

GraphDB Workbench on port 7200 is for database administration; it is not the
address EntEdit uses. The endpoint stays
`http://localhost/graphdb/repositories/EntEdit`, because a browser treats port
7200 as a different site from EntEdit itself and blocks the requests with a CORS
error. Port 80 goes through nginx, which forwards the request server-side, so the
problem never arises.

## Running from a source checkout

Useful when changing the vocabulary, the example data or the connector
definitions. Clone the repository and start Compose from the project root:

```bash
git clone https://github.com/trondaal/EntEdit.git
cd EntEdit
docker compose up -d
```

This still pulls the published images. To make Compose use your local `database/`
and `docker/graphdb/` files instead of the copies baked into
`trondaal/entedit-init`, add the development override:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d
```

To build the web image from source rather than pulling it (the `build`
sections live in the development override too):

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml build web
```

## Development

Requires Node.js 20+ for the app, and Node 22+ to run the test suite. You also
need a GraphDB instance with an initialised repository.

```bash
cd app
npm install
npm run dev
```

Use the endpoint URL `http://localhost:5173/graphdb/repositories/EntEdit`: the dev
server forwards `/graphdb` to GraphDB on `http://localhost:7200` (`server.proxy` in
`vite.config.ts`, which `npm run preview` on port 4173 uses too), so the browser sees one
origin and GraphDB needs no configuration. The direct address
`http://localhost:7200/repositories/EntEdit` is refused by the browser (GraphDB answers
`403 Invalid CORS request`) unless CORS is enabled in GraphDB
(`graphdb.workbench.cors.enable`; check GraphDB's documentation). The graph visualisation
opens GraphDB Workbench, which renders correctly only when reached at the root of its own
origin, and the dev proxy does not rewrite its `<base href>` as nginx does, so through the
proxy it may look unstyled: open `http://localhost:7200` yourself, or enable CORS and go direct.

Other commands, from `app/`:

```bash
npm run build    # Production build
npm run preview  # Serve the production build at http://localhost:4173/entedit/
npm run lint     # ESLint
npm test         # Vitest suite
```

GitHub runs the lint, the tests and the build on every pull request and
every push to `main` ([checks.yml](.github/workflows/checks.yml)). Nothing is published.

## Self-hosting EntEdit and GraphDB

### Before putting it on a shared server

The Docker setup is meant for a personal computer, where reaching the GraphDB
Workbench directly is part of the point. It has no authentication: anyone who can
reach the machine's port 80 or 7200 can read, edit and delete the data, including
dropping repositories from the Workbench.

For a shared server, run GraphDB separately with its own security enabled and
point EntEdit at it. [tools/create-repos.sh](tools/create-repos.sh)
sets up one repository per group and merges the matching read/write authorities
into the free-access list, so users need no login while the administrative
endpoints stay protected.

Two topologies work, and the choice decides what has to be configured.

### GraphDB proxied under the app's origin

For example the app at `https://example.org/entedit/` and the database at
`https://example.org/graphdb/repositories/EntEdit`. This is the better option: no
CORS, no port number in the endpoint, and it keeps working under HTTPS. It also
lets EntEdit pre-select the repository when opening the graph visualisation, so
users never meet the Workbench's repository chooser.

Two things need attention:

- The Workbench serves `<base href="/">` unless it knows better, so under a
  sub-path its assets resolve against the site root and fail to load. GraphDB
  rewrites the tag when the request's `Referer` matches a configured
  `graphdb.vhosts` entry, so setting that on the GraphDB server is the cleanest
  fix:

  ```
  graphdb.vhosts = https://example.org/graphdb/
  graphdb.external-url = https://example.org/graphdb/
  ```

  Where GraphDB cannot be configured — as in the Docker image, which must work on
  any hostname — rewrite the tag in the proxy instead. [app/nginx.conf](app/nginx.conf)
  does this with `sub_filter`; Apache's equivalent is `Substitute`.

- Keep the SPARQL path out of any such filter. Rewriting requires disabling
  upstream compression, which you do not want for query results: match
  `/graphdb/repositories/` in its own rule and proxy it untouched.

### GraphDB on its own host or port

Needs no proxy configuration at all, provided CORS is enabled on the GraphDB
server. The Workbench sits at the root of its own origin, so the visualisation is
correct as-is. The only difference is that each user has to select their
repository once in the Workbench, because the app can pre-select it only when both
are served from the same origin.

### GraphDB memory

GraphDB's start script sets a minimum heap of 1 GB and no maximum, so the JVM uses
its default: a quarter of the memory it can see. In the Docker setup that is a
quarter of what Docker may use, about 1.9 GB on 8 GB. Raise it with
`GDB_HEAP_SIZE` (minimum and maximum together; `GDB_MIN_MEM` and `GDB_MAX_MEM`
set them separately). `docker-compose.yml` passes the variable on, empty by
default, so `GDB_HEAP_SIZE=4g docker compose … up -d` is all a user needs (the
setup guide has the PowerShell and Command Prompt forms). It must be set on every
`up`, since leaving it out recreates the container with the default.

For a GraphDB you run yourself, set the same variable in its environment, or pass
`-Xmx4g` through `GDB_JAVA_OPTS`. Keep the heap below about half of the machine's
memory: GraphDB also needs memory outside the heap (its entity pool and caches) and
the operating system needs some for file caching. On a cloud VM, size the machine
for this: start with a heap of about a third to a half of its memory and raise it if
the GraphDB log shows an `OutOfMemoryError`.

## Publishing to Docker Hub

Maintainers only. Three artifacts make up a release, and together they are what
lets users start the system without downloading anything from GitHub:

| Artifact | Contents | Rebuild when |
|---|---|---|
| `trondaal/entedit` | Web app: nginx, the built bundle and the documentation | `app/` changes |
| `trondaal/entedit-init` | Vocabulary, example data, repository config, import script | `database/` or `docker/graphdb/` changes |
| `trondaal/entedit-compose` | The Compose file itself, as an OCI artifact | `docker-compose.yml` changes |

Note that `data/` (the full author example datasets used for manual testing) is
*not* part of `trondaal/entedit-init` — only `database/testdata/` is baked into
the image. A fix to a query or component under `app/` only needs the web app
image rebuilt and pushed; a change under `data/` needs no image rebuild at all
unless it is also copied into `database/testdata/`.

```bash
docker login                          # use a Personal Access Token
docker buildx create --use            # once, creates a multi-arch builder
```

The version tag matches `"version"` in [app/package.json](app/package.json) — bump
that first, so the two never drift apart, then use the same number below.

**Web app image** — built from `app/`:

```bash
docker buildx build --platform linux/amd64,linux/arm64 \
  -t trondaal/entedit:1.0.42 -t trondaal/entedit:latest \
  --push ./app
```

**Init image** — the build context is the project root, so that `database/` and
`docker/graphdb/` can be copied in:

```bash
docker buildx build --platform linux/amd64,linux/arm64 \
  -f docker/init/Dockerfile \
  -t trondaal/entedit-init:1.0.21 -t trondaal/entedit-init:latest \
  --push .
```

Both build for `amd64` (Intel/AMD) and `arm64` (Apple Silicon / ARM servers) and
push in one step. Multi-arch images cannot be loaded into the local Docker engine,
so they go straight to the registry via `--push`. Always publish a versioned tag
alongside `latest`.

Always push both platforms, even for a one-line fix pushed straight to `latest`.
A plain `docker build`/`docker push` only publishes an image for the machine's
own architecture — pushing that as `:latest` silently drops the other platform
from the tag until someone rebuilds multi-arch, breaking every user on the
architecture that got dropped. Use `docker buildx build --platform
linux/amd64,linux/arm64 --push` unconditionally, exactly as above.

**Compose file** — published as an OCI artifact, *after* the images above:

```bash
docker compose -f docker-compose.yml publish trondaal/entedit-compose:latest
docker compose -f docker-compose.yml -f docker-compose.graphdb12.yml publish trondaal/entedit-compose:graphdb12
```

Publish both every time `docker-compose.yml` changes. The second is the same
installation with GraphDB 12: `docker-compose.graphdb12.yml` holds only what differs.
It needs an init image from December 2026 or later, which waits for the licence.

Publishing requires the Compose file to be free of bind mounts, which is why
`graphdb-init` takes its data from the init image rather than from mounted
folders; the mounts live in `docker-compose.dev.yml`, which is not published.

`publish` also pushes the local image of every service that has a `build`
section, with no option to skip it. That is why `docker-compose.yml` has none
(they are in `docker-compose.dev.yml` as well): a local build is
single-platform, and pushing it as `latest` drops the other architecture.
Never publish with the dev override.

Users who already have an installation keep their existing data: `graphdb-init`
finds its marker triple and skips the import, so a new vocabulary reaches them
only if they re-initialise with `FORCE_REINIT=1`, which clears the repository.

The service is called `graphdb-server`, not `graphdb`, on purpose. Installations made
before December 2026 have their data in the container of a service named `graphdb`,
and Compose replaces the container of a service whose definition has changed. Under
another name the old container is reported as an orphan and left alone. Never reuse
the old name, nor its volume, `graphdb-data`.

## Moving data from an installation made before December 2026

The Compose file used to mount its volume at a folder GraphDB does not use, so the
repositories were stored in the GraphDB container only. They are lost when that
container is removed. Run these commands in the folder you started EntEdit from.

1. Find the old container and stop it. It is the one whose name ends in `-graphdb-1`,
   such as `yourname-graphdb-1`; use that name below:

   ```bash
   docker ps -a --filter label=com.docker.compose.service=graphdb
   docker stop yourname-graphdb-1
   ```

2. Copy its data to a folder, `entedit-backup`, and check that the folder contains
   `data/repositories`. Do not go on without it:

   ```bash
   docker cp yourname-graphdb-1:/opt/graphdb/home entedit-backup
   ```

3. Remove what the new version may have created already. `-v` deletes its data, which
   is only the examples unless you have worked in it:

   ```bash
   docker compose -f oci://docker.io/trondaal/entedit-compose:latest down -v
   ```

4. Create the new containers, copy the data into them, and start:

   ```bash
   docker compose -f oci://docker.io/trondaal/entedit-compose:latest create
   docker compose -f oci://docker.io/trondaal/entedit-compose:latest cp entedit-backup/. graphdb-server:/opt/graphdb/home
   docker compose -f oci://docker.io/trondaal/entedit-compose:latest up -d
   ```

5. Check in EntEdit that everything is there. Then the old container can go; keep
   `entedit-backup` for as long as you like:

   ```bash
   docker rm yourname-graphdb-1
   ```

## Provisioning many repositories

`tools/create-repos.sh` creates and initialises one repository per group
on any GraphDB server — the same procedure as the Docker init, parameterised:

```bash
./tools/create-repos.sh -e http://host:7200 -p VBINF6000-H26-G -n 12
```

Repositories are named `<prefix><zero-padded number>`. Each is created from
`docker/graphdb/repositories/EntEdit/config.ttl`, loaded with `database/types`,
and given the Lucene connectors; example data is imported only with `--testdata`.
To create repositories with exact names instead (for example `EntEdit` and a
repository called `examples`), give `-r`/`--name` once per repository in place of
`-p` and `-n`: `./tools/create-repos.sh -e http://localhost:7200 -r EntEdit -r examples
--testdata`. Repositories already carrying the init marker are skipped unless `--force`. A
repository where something failed gets no marker and is listed as failed; run the same command
again to retry it. When
GraphDB security is enabled, the script merges read and write authorities for the
new repositories into the server's free-access list, so users need no login. Run
`--help` for all options.

The tools in `tools/` that talk to GraphDB take the admin login with `-U`. Leave out
`-P` and they ask for the password without echoing it, which avoids the shell
trouble with characters such as `!` and `*` on the command line. In scripts, put the
password in `GRAPHDB_PASSWORD` instead, in single quotes: `export
GRAPHDB_PASSWORD='p!ss*word'`.

### Giving each group a login

Where free access is not wanted, `tools/create-users.sh` creates one
GraphDB user per group, with access to that group's repository only:

```bash
./tools/create-users.sh -e http://host:7200 -p kurs- \
    -r VBINF6000-H26-G -n 12 -U admin -P secret -o users.csv
```

Usernames are the prefix plus an animal (`kurs-ulv`), and passwords are random
words plus four digits (`hatt-brun-gitar-1569`), so users can remember and
type them. The animal for a group is fixed by the prefix, which makes the script
safe to rerun: existing users are left alone and never get a new password. The
three words give about 34 bits of strength, enough for a course server but not for
anything valuable, since GraphDB does not lock an account after failed attempts.
The credentials are printed and, with `-o`, written to a file readable only by you;
hand each group its own line. `--per-repo 4` creates four users per repository,
each with an animal and password of their own, for individual logins within a
group. The first user of every group keeps the same name whatever `--per-repo` is,
so raising it later adds users without renaming anyone; plan for the final number
of groups from the start, because adding groups afterwards (with `--per-repo` above
1) moves animals around, which the script reports instead of skipping silently.
`--lang en` switches the word lists to English, `--access read` gives read-only
users. Do not combine it with free access on the
same repositories. Run `--help` for all options.

To move existing users to another server with the same names and passwords, give the
list instead of generating one: `./tools/create-users.sh -e http://host:7200 -U admin
--from-csv users.csv`. The file needs a header row with the columns `username`,
`password` and `repository` (`group` and `email` are only listed, other columns are ignored;
semicolon, comma or tab separated; lines above the header are skipped). The passwords are
read from the file and by default only their length is shown (`--show-passwords` shows
them); before anything is created the script lists every row it read (group, user name,
e-mail if the file has one, repository) and the number of users per repository, so the
list can be checked against the file. Users that already exist are left alone, as
before. Keep such a file out of version control (`users.csv` is in `.gitignore`).

### Backing up repositories

`tools/backup-repos.sh` exports a set of repositories (`<prefix><number>`, like
`create-repos.sh`) to compressed TriG-star files (TriG from GraphDB 12), one per repository, with the
repository's configuration and a `manifest.tsv` of counts and sizes. The export is
complete — all named graphs and the value-order annotations, no inferred
statements:

```bash
./tools/backup-repos.sh -e http://localhost:7200 -p VBINF6000-H26- -n 12 -U admin
```

Where things live decides what a backup contains, so it is worth knowing:

| Graph | What is in it |
|---|---|
| `http://entedit.org/data` | entities created in the editor, imports (the Import dialog's default) and the example entities |
| `http://entedit.org/graph/<folder>` | the vocabularies and the profile (reinstallable) |
| `http://entedit.org/examples` | the example data of installations made before the examples moved to the data graph |
| default graph | empty on a new installation; in an older one, whatever was created before the data graph existed |

An entity created in the editor is written to `http://entedit.org/data`; an entity
that already exists is saved back to the graph it was loaded from. Each user can
choose another graph for new data under **Settings → Graph for new data** (shown
locked; **Change…** and a confirmation are needed to pick another, and the choice is
kept in the browser, so people sharing a repository should agree on one), and the
Import dialog is prefilled with it and can be changed per import. To back up only what
people wrote, name the graphs you want with `--graph` (repeatable; `default` means
the default graph):

```bash
./tools/backup-repos.sh -e http://localhost:7200 -p VBINF6000-H26- -n 12 \
    --graph http://entedit.org/data
```

The file is then called `<repo>.partial.trigs.gz` (`.trig.gz` from GraphDB 12) and the manifest has a `graphs`
column, so it is not mistaken for a full backup. A repository with nothing in the
chosen graph gets no file and is reported as "no data". To restore into a new
repository, create it, run `tools/install-vocabularies.sh`, and POST the
decompressed file to `<endpoint>/repositories/<repo>/statements` with
`Content-Type: application/x-trigstar` (`application/trig` for a `.trig` file); every statement returns to the graph it came
from. Data created before the data graph existed sits in the default graph; back it
up with `--graph default` as well (on a repository installed before the vocabularies
had graphs of their own, that graph holds the vocabulary too).

## GraphDB versions

| GraphDB | Status |
|---|---|
| 10.8 | The default in the Docker installation (`entedit-compose:latest`) |
| 11 | Expected to work: same RDF-star syntax as 10, but not tested |
| 12 | Supported, in Docker (`entedit-compose:graphdb12`) or your own installation; needs a licence file, also for the free edition |

GraphDB 12 replaced RDF-star with RDF 1.2, which changes how the order of values
(`entedit:valueOrder`) is stored and deleted. The app asks the server which syntax it
understands, so there is nothing to set. The scripts in `database/sparql/` cannot ask:
on GraphDB 12, swap the lines marked in them.

The free edition of GraphDB 12 allows five repositories. A sixth can be created, but the
server then refuses queries and updates in repositories until there are five again, so
one repository per student group needs another edition, or GraphDB 10.8.

**Upgrading a server from 10 or 11 to 12.** Ontotext requires 10 to be upgraded to 11
first, and there is no way back from 12 without a backup. A repository where someone
has ordered values must be exported before the upgrade and imported into a new
repository afterwards. To see whether that applies, run this on the old server, with
inference off; `0` means nothing has to be converted:

```sparql
SELECT (COUNT(*) AS ?n) WHERE { ?statement <http://oslomet.no/abi/vocab#valueOrder> ?order }
```

1. On the old server, back up with `tools/backup-repos.sh`.
2. On GraphDB 12, create the repository and run `tools/install-vocabularies.sh`.
3. POST the decompressed `.trigs` file to `<endpoint>/repositories/<repo>/statements`
   with `Content-Type: application/x-trigstar`.

See Ontotext's [RDF-star migration guide](https://graphdb.ontotext.com/documentation/12.0/rdf-star-migration-guide.html).

## Installing or updating the vocabulary on an existing repository

`tools/install-vocabularies.sh` installs the vocabularies and the profile into any
repository you can reach, and runs the search connector queries. Give it the
repository's SPARQL endpoint and a login:

```bash
./tools/install-vocabularies.sh -e http://localhost:7200/repositories/EntEdit -U admin
```

The password is asked for (or taken from `GRAPHDB_PASSWORD`). The endpoint can be
GraphDB's own address or the app's proxy, `http://host/graphdb/repositories/<id>`; a
base URL plus `--repository <id>` works too.

Each folder of `database/types/` goes into a named graph of its own,
`http://entedit.org/graph/rda_vocabulary`, `…/term_vocabularies` and
`…/entedit_profile`. That
is what makes an upgrade simple: **drop the graph you want replaced, run the script
again.** The script itself never deletes anything. A layer whose graph already has
content is skipped, and `--merge` adds to it anyway (blank-node statements are then
loaded a second time, so prefer dropping the graph). The connector queries drop and
recreate the four indexes (three for the search, one for the editor's lists),
which take a while to rebuild on a large repository. `--skip-vocabularies` and `--skip-connectors` run one half only, and
`--dry-run` shows the plan.

```sparql
DROP GRAPH <http://entedit.org/graph/rda_vocabulary>
```

A repository installed before the vocabularies had graphs of their own holds them
in the default graph. The script adds the named graphs and prints, for each layer, a
`DELETE` that removes the old copy from the default graph once you are ready. Until
then nothing is wrong: GraphDB shows a statement that is in two graphs only once.

**After a bulk load with `importrdf preload`** the reasoner has not run: links
exist, but their inverses and super-properties do not until you run a reinfer
(`INSERT DATA { [] <http://www.ontotext.com/owlim/system#reinfer> [] }` in the
Workbench; hours on tens of millions of statements). See "A pruned registry for
large repositories" in [VOCABULARY.md](VOCABULARY.md#221-a-pruned-registry-for-large-repositories).

Through the app's proxy the files can be large, which the proxy allows in web images after
`1.0.21`; an older one answers 413, and the script then says to use GraphDB's
own address instead. `docker/graphdb/import-types.sh` (the Docker initialisation)
and `tools/create-repos.sh` use the same graph names.

## Repository structure

```
EntEdit/
├── app/                   # Web application (React 19 + TypeScript + Vite)
│   ├── public/docs/       # User documentation, served with the app
│   ├── src/
│   │   ├── components/    # UI components
│   │   ├── hooks/         # TanStack Query data fetching hooks
│   │   ├── utils/         # SPARQL client, label utilities, etc.
│   │   ├── locales/       # i18n strings (en/, no/)
│   │   └── types/         # TypeScript type definitions
│   ├── nginx.conf         # SPA + GraphDB proxy, used by the Docker image
│   ├── Dockerfile
│   └── package.json
├── database/              # RDF data and GraphDB configuration
│   ├── types/             # Vocabulary files loaded on first startup (see VOCABULARY.md)
│   ├── testdata/          # Example entities loaded on first startup
│   └── lucene_connectors/ # Lucene full-text index definitions
├── docker/                # Docker deployment configuration
│   ├── graphdb/           # Repository definition and init script
│   └── init/              # Dockerfile for the trondaal/entedit-init image
├── tools/                 # Admin scripts (bulk repository provisioning)
├── docker-compose.yml     # Published to Docker Hub as an OCI artifact
├── docker-compose.graphdb12.yml # What differs with GraphDB 12, published as :graphdb12
└── docker-compose.dev.yml # Override: mounts database/ into the init service
```

## Tech stack

- **Frontend**: React 19, TypeScript, Vite with SWC
- **UI**: Material-UI v7
- **State / caching**: TanStack Query
- **i18n**: i18next
- **Database**: GraphDB 10 to 12 (SPARQL, Lucene full-text connector); 10.8 in the Docker installation
