# EntEdit

[![License: CC BY-NC 4.0](https://licensebuttons.net/l/by-nc/4.0/80x15.png)](https://creativecommons.org/licenses/by-nc/4.0/)

A web-based editor for RDF entities, designed for cataloguing bibliographic
resources using the IFLA-LRM/RDA vocabulary. EntEdit connects to a GraphDB triple
store and provides a structured interface for browsing, searching, and editing
Works, Expressions, Manifestations, Items, and related agents.

## Live demo

A read-only online demo is available at
**[app.entedit.org/entedit](https://app.entedit.org/entedit/)** — no installation
required. Explore the interface with sample bibliographic data; the demo database
can be read but not changed. On a first visit the setup wizard offers the demo
database as its default: click through it, or add `?demo` to the address to skip
the wizard. To link to another repository on the same server, use `?repo=<name>`
(for example `?repo=examples`): it opens that repository read-only for the session,
without changing the browser's saved settings.

## Features

- Browse RDF entities by class
- Full-text search via GraphDB Lucene connectors
- Edit datatype properties and object properties
- Manage multilingual labels (rdfs:label)
- Navigate WEMI relationships (Work → Expression → Manifestation → Item)
- Link entities to agents (creators, contributors, etc.)
- English, Norwegian and German interface

## Getting started

There are two ways to run your own instance. **Option A is the one to choose**
unless you already run GraphDB yourself or would rather not use Docker.

### Option A — Everything with Docker

The app, the database and the initial vocabulary all come from Docker Hub.
Nothing to download, nothing to build.

**1. Install Docker.** If you don't have it, install
[Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows, macOS,
Linux) — it includes everything needed.

**2. Choose a GraphDB version.** EntEdit works the same with both. If in doubt, take
version 10:

| | GraphDB 10 | GraphDB 12 |
|---|---|---|
| Licence | Not needed | Free, but you must [request it](https://graphdb.ontotext.com/documentation/12.0/set-up-your-license.html) first |
| Repositories | Unlimited | At most 5 with the free licence |
| Exploring the graph | Visual graph | Visual graph, and the newer Graph navigator |

**3. Start it** with a single command. With GraphDB 10:

```bash
docker compose -f oci://docker.io/trondaal/entedit-compose:latest up -d
```

With GraphDB 12:

```bash
docker compose -f oci://docker.io/trondaal/entedit-compose:graphdb12 up -d
```

GraphDB 12 answers nothing until it has its licence: open its Workbench at
**http://localhost:7200**, go to *Setup → License* and add the file you were sent.
EntEdit then loads its data by itself.

The commands further down are for GraphDB 10. With GraphDB 12, write `:graphdb12`
instead of `:latest` in every one of them.

> **Where do I type this?** In a terminal — Terminal on macOS/Linux, Command
> Prompt or PowerShell on Windows. If you would rather not leave Docker Desktop,
> it has a terminal built in: click the **Terminal** button in the bottom-right
> corner of the window, next to the version number, and paste the command there.

Compose lists the variables the project uses and asks *"Do you want to proceed
with these variables? [Y/n]"* — press Enter.

**4. Open** **http://localhost/entedit/** and enter this SPARQL endpoint in the
configuration wizard:

```
http://localhost/graphdb/repositories/EntEdit
```

That's the whole installation. The first start creates the `EntEdit` repository,
loads the RDA vocabulary and a small set of example entities, and builds the
full-text search indexes — a minute or two, once.

> **Port 80 already in use?** If another program on your machine (a web server,
> IIS, …) already uses port 80, `up` fails with *"port is already allocated"* or
> *"address already in use"*. Choose another port with `ENTEDIT_PORT`:
>
> ```bash
> ENTEDIT_PORT=8080 docker compose -f oci://docker.io/trondaal/entedit-compose:latest up -d
> ```
>
> In PowerShell, run `$env:ENTEDIT_PORT=8080` first; in Command Prompt,
> `set ENTEDIT_PORT=8080`. Then open **http://localhost:8080/entedit/** and use
> `http://localhost:8080/graphdb/repositories/EntEdit` as the endpoint. Set the
> variable every time you run `up`, or the app moves back to port 80. GraphDB's
> port 7200 can be moved the same way with `GRAPHDB_PORT`.

> **GraphDB slow, or stopping with an *OutOfMemoryError*?** Out of the box GraphDB
> may use a quarter of the memory Docker can use (about 2 GB when Docker has 8 GB).
> That is plenty for the examples and tight for a large collection. Give it more
> with `GDB_HEAP_SIZE`. `4g` is a good first step when Docker may use 8 GB or more;
> keep it below half of the memory Docker can use. Pick the line for your terminal:
>
> ```bash
> GDB_HEAP_SIZE=4g docker compose -f oci://docker.io/trondaal/entedit-compose:latest up -d
> ```
>
> ```powershell
> $env:GDB_HEAP_SIZE="4g"; docker compose -f oci://docker.io/trondaal/entedit-compose:latest up -d
> ```
>
> ```bat
> set "GDB_HEAP_SIZE=4g" && docker compose -f oci://docker.io/trondaal/entedit-compose:latest up -d
> ```
>
> GraphDB restarts with the new size and keeps its data. Set the variable every time
> you run `up`, or the heap goes back to the default. If Docker itself has too
> little memory, raise it in Docker Desktop under *Settings → Resources → Memory*.
> To see what GraphDB is using (macOS/Linux):
>
> ```bash
> docker compose -f oci://docker.io/trondaal/entedit-compose:latest exec graphdb-server sh -c 'jcmd $(pgrep -f "[j]ava") VM.flags | tr " " "\n" | grep -E "^-XX:(Initial|Max)HeapSize"'
> ```

**Stopping, updating, and looking at logs.** The Compose file itself lives on
Docker Hub rather than on your disk, so later commands need the same
`-f oci://...` reference:

```bash
docker compose -f oci://docker.io/trondaal/entedit-compose:latest down     # stop
docker compose -f oci://docker.io/trondaal/entedit-compose:latest pull     # update
docker compose -f oci://docker.io/trondaal/entedit-compose:latest logs -f  # inspect
```

Your data lives in a Docker volume and survives stops, restarts and updates. Adding
`-v` to `down` deletes it.

> **Installed before December 2026?** Until then the data was kept in the GraphDB
> container itself, and `down` deleted it. Do not run `down` on such an installation
> before you have
> [moved your data](ADVANCED.md#moving-data-from-an-installation-made-before-december-2026).
> The new version does not touch the old container: with it still running, `up` stops
> with *"port is already allocated"*.

**Changing the GraphDB version.** Run `down` with the address you started with and `up`
with the other. Each version keeps its own data, and nothing is moved between them:
[export and import it](ADVANCED.md#graphdb-versions) to take it with you.

**More repositories.** To explore the example collections in `data/`, or to keep
separate projects apart, add repositories next to `EntEdit` and switch the app
between them — see
[*Additional repositories*](https://app.entedit.org/entedit/docs/en/setup.html#additional-repositories)
in the Database Setup Guide.

> If your version of Docker Compose does not understand `oci://`, download the
> single Compose file into a folder of its own and run the commands there without
> the `-f oci://...` part:
> `curl -O https://raw.githubusercontent.com/trondaal/EntEdit/main/docker-compose.yml`

### Option B — The app from source, with your own GraphDB

For those who already run GraphDB, or would rather not use Docker. You will set
up the database yourself.

**1. Install Node.js.** Version 20 or newer, from
[nodejs.org](https://nodejs.org/) — it includes `npm`, which the commands below
use. Check what you have with `node --version`.

**2. Set up a GraphDB repository.** Install
[GraphDB](https://www.ontotext.com/products/graphdb/), create a repository, load
the vocabulary files from `database/types/`, and create the Lucene full-text
indexes by running the SPARQL queries in `database/lucene_connectors/`. The
**[Database Setup Guide](https://app.entedit.org/entedit/docs/en/setup.html)** walks through
each step under *Additional repositories* and *Hosting GraphDB yourself*.
EntEdit is tested with GraphDB 10.8 and 12; version 12 needs a licence file, which
Ontotext sends on request for the free edition. See
[GraphDB versions](ADVANCED.md#graphdb-versions) before upgrading an existing server.

**3. Build and run the app:**

```bash
git clone https://github.com/trondaal/EntEdit.git
cd EntEdit/app
npm install
npm run build
npm run preview
```

**4. Open** **http://localhost:4173/entedit/** and enter the endpoint for your own
repository, for example:

```
http://localhost:4173/graphdb/repositories/EntEdit
```

The preview server forwards `/graphdb` to GraphDB on port 7200. Entering
`http://localhost:7200/repositories/EntEdit` directly only works if CORS is enabled in
GraphDB; otherwise the browser blocks the requests.

## Configuration

The app stores its configuration in the browser. A configuration wizard appears on
first run, and the settings can be changed at any time from the gear icon in the
header.

| Setting | Description |
|---|---|
| SPARQL endpoint | URL of the GraphDB repository |
| Username / password | Optional, for repositories that require a login |
| Language | Interface language (English / Norwegian / German) |
| Cataloguing style | How visible RDF identifiers and labels are while editing |

**Cataloguing style** covers two ways of working. *Classic cataloguing* keeps
identifiers and labels off the form and generates them silently — they stay
available in the editor's ⋮ menu. *Semantic web cataloguing* shows both and
requires them on new entities. Identifier and labels are configured
independently, so you can show one and not the other. Adding `?style=classic` or
`?style=semantic` to the app's address sets the style for that session only,
which is handy for handing a class a single link.

## Documentation

- **[Cataloguing Guide](https://app.entedit.org/entedit/docs/en/index.html)** — the WEMI model,
  worked examples and exercises
- **[Database Setup Guide](https://app.entedit.org/entedit/docs/en/setup.html)** — installing
  and running EntEdit, your own data, the vocabulary, additional repositories and
  the example collections, hosting GraphDB yourself, troubleshooting

Both are also served by your own installation, under `/entedit/docs/`, and are
available in Norwegian and German.

## For developers and administrators

Building the images, running a development server, hosting EntEdit and GraphDB on
your own server, and provisioning repositories in bulk are covered separately in
**[ADVANCED.md](ADVANCED.md)**. The vocabularies EntEdit builds on (RDA Registry,
National Library of Norway work types and NTSF, ISO 639-2), the terms it adds and
the conventions in the data are described in **[VOCABULARY.md](VOCABULARY.md)**.

## Licence

Copyright (c) 2025 Trond Aalberg

This project is licensed under the
[Creative Commons Attribution-NonCommercial 4.0 International (CC BY-NC 4.0)](https://creativecommons.org/licenses/by-nc/4.0/)
licence. You are free to use, share, and adapt the code for non-commercial
purposes, provided you give appropriate credit. Commercial use is not permitted
without explicit permission from the author.
