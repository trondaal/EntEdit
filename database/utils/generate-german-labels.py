#!/usr/bin/env python3
"""Generate database/types/entedit_profile/labels.de.ttl, the German labels.

The German labels come from the source vocabularies themselves, unchanged:

- RDA properties: the editor uses the constrained `…/object/` and `…/datatype/`
  versions of the RDA elements, which the registry labels in English only. The
  German `rdfs:label` of the unconstrained element with the same number
  (`Elements/w/P10078` for `Elements/w/object/P10078`) is copied to each active
  property of the profile. Where the registry has two German labels for one
  element, the one closest to the English label is taken (`CHOSEN` and
  `VALUE_CHOSEN` below; see
  TRANSLATION-REVIEW-DE.md).
- RDA content, media and carrier types: the registry's German `skos:prefLabel`,
  copied as `rdfs:label`, for the values `labels.rda.values.ttl` offers.
- Languages: the German `skos:prefLabel` of ISO 639-2 (`iso639-2.rdf`), for the
  languages `labels.languages.ttl` offers (`ISO_SAME_AS`, `LANGUAGE_LABELS`).
- EntEdit's own properties and classes (`entedit:P01`–`P19`, the value classes):
  written by hand (`ENTEDIT` below), following the RDA German style.

Genre/form values (NTSF) and work types have no German source and are not
labelled; the application shows them in English.

Run from the repository root: python3 database/utils/generate-german-labels.py
Requires rdflib.
"""

from __future__ import annotations

import re
import sys
from collections import defaultdict
from pathlib import Path

from rdflib import Graph, Literal, Namespace, URIRef
from rdflib.namespace import RDFS, SKOS

ROOT = Path(__file__).resolve().parents[2]
TYPES = ROOT / "database" / "types"
PROFILE = TYPES / "entedit_profile" / "profile.ttl"
OUTPUT = TYPES / "entedit_profile" / "labels.de.ttl"

ENTEDIT = Namespace("http://oslomet.no/abi/vocab#")
RDA = "http://rdaregistry.info/Elements/"

# Elements with two German labels in the registry: the one closest to the
# English label. Keyed by the unconstrained element.
CHOSEN = {
    "a/P50483": "ist Akteur als Beiträgerin/Beiträger einer Rede von",
    "e/P20198": "ist teilweise Ersatz von (Expression)",
    "e/P20199": "ist Ersatz von (Expression)",
    "e/P20200": "ist gesplittet in (Expression)",
    "e/P20201": "ist Vereinigung von (Expression)",
    "e/P20203": "hat abgeleitete Expression",
    "e/P20204": "ist basiert auf (Expression)",
    "m/P30035": "ist auf Disk mit",
    "m/P30139": "hat in der Manifestation verkörperte Expression",
    "m/P30311": "hat Beiträgerin/Beiträger einer Musik (Akteur)",
    "m/P30315": "hat Beiträgerin/Beiträger von einer Kartografie (Akteur)",
    "m/P30316": "hat Beiträgerin/Beiträger von einer Choreografie (Akteur)",
    "m/P30321": "hat Illustratorin/Illustrator (Akteur)",
    "m/P30327": "hat Beiträgerin/Beiträger zu einem Aggregat (Akteur)",
    "m/P30328": "hat Beiträgerin/Beiträger von ergänzendem Text (Akteur)",
    "m/P30331": "hat Beiträgerin/Beiträger von einer Rede (Akteur)",
    "w/P10107": "ist Abstract als (Werk)",
    "w/P10109": "ist zusammengefasst als (Werk)",
    "w/P10126": "ist Abstract von",
    "w/P10165": "hat Libretto (Werk)",
    "w/P10179": "ist Zusammenfassung von",
    "w/P10190": "ist basierend auf (Werk)",
}

# RDA values with two German prefLabels: the one closest to the English label.
VALUE_CHOSEN = {
    "http://rdaregistry.info/termList/RDACarrierType/1048": "Blatt",  # sheet
    "http://rdaregistry.info/termList/RDAMediaType/1003": "Computer",  # computer
}

# ISO 639-2 bibliographic codes the profile uses, whose German label is on the
# terminology code in iso639-2.rdf.
ISO_SAME_AS = {"gre": "ell", "slo": "slk"}

# Languages iso639-2.rdf has no German label for (hand-written).
LANGUAGE_LABELS = {"zgh": "Marokkanisches Standard-Tamazight"}

# EntEdit's own terms, which no source vocabulary labels in German.
ENTEDIT_LABELS = {
    "Contenttype": "Inhaltstyp",
    "Carriertype": "Datenträgertyp",
    "Mediatype": "Medientyp",
    "Language": "Sprache",
    "Worktype": "Werkkategorie",
    "Genretype": "Gattung und Form",
    "P01": "Werkkategorie",
    "P02": "Gattung oder Form",
    "P03": "hat Verfasserin/Verfasser einer Einleitung",
    "P04": "ist Verfasserin/Verfasser einer Einleitung in",
    "P05": "hat Illustratorin/Illustrator",
    "P06": "ist Illustratorin/Illustrator in",
    "P07": "hat Verfasserin/Verfasser eines Vorworts",
    "P08": "ist Verfasserin/Verfasser eines Vorworts in",
    "P09": "hat Verfasserin/Verfasser eines Nachworts",
    "P10": "ist Verfasserin/Verfasser eines Nachworts in",
    "P11": "hat Kommentatorin/Kommentator",
    "P12": "ist Kommentatorin/Kommentator in",
    "P13": "hat Fotografin/Fotograf",
    "P14": "ist Fotografin/Fotograf in",
    "P15": "hat andere Identität",
    "P16": "hat wirkliche Identität",
    "P17": "Sortiertitel",
    "P18": "Sortiername",
    "P19": "Sortierdatum",
}


def german(graph: Graph, subject: URIRef, predicate: URIRef) -> list[str]:
    return sorted({str(o) for o in graph.objects(subject, predicate)
                   if isinstance(o, Literal) and o.language == "de"})


def load(paths: list[Path]) -> Graph:
    graph = Graph()
    for path in paths:
        fmt = {"nt": "nt", "ttl": "turtle", "rdf": "xml"}[path.suffix[1:]]
        graph.parse(path, format=fmt)
    return graph


def turtle_literal(text: str) -> str:
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"@de'


def main() -> int:
    profile = Graph().parse(PROFILE, format="turtle")
    active = sorted({s for s in profile.subjects(ENTEDIT.status, None) if isinstance(s, URIRef)})

    registry = load(sorted((TYPES / "rda_vocabulary" / "Elements").glob("*.nt")))
    problems: list[str] = []
    property_lines: list[str] = []
    for prop in active:
        uri = str(prop)
        if not uri.startswith(RDA) or "/c/" in uri:
            continue
        key = re.sub(r"/(object|datatype)/", "/", uri[len(RDA):])
        labels = german(registry, URIRef(RDA + key), RDFS.label)
        if len(labels) > 1:
            label = CHOSEN.get(key)
            if label not in labels:
                problems.append(f"{key}: several German labels and no valid choice: {labels}")
                continue
        elif labels:
            label = labels[0]
        else:
            problems.append(f"{key}: no German label in the registry")
            continue
        property_lines.append(f"<{uri}> rdfs:label {turtle_literal(label)} .")

    for key in CHOSEN:
        if not any(line.startswith(f"<{RDA}{key[0]}/object/{key[2:]}>") or
                   line.startswith(f"<{RDA}{key[0]}/datatype/{key[2:]}>") for line in property_lines):
            problems.append(f"{key}: chosen label for an element the profile does not use")

    entedit_lines = [f"entedit:{name} rdfs:label {turtle_literal(label)} ."
                     for name, label in ENTEDIT_LABELS.items()]

    values = Graph().parse(TYPES / "entedit_profile" / "labels.rda.values.ttl", format="turtle")
    terms = load(sorted((TYPES / "term_vocabularies").glob("RDA*Type.nt")))
    value_lines = []
    for subject in sorted({s for s in values.subjects(RDFS.label, None) if isinstance(s, URIRef)}):
        labels = german(terms, subject, SKOS.prefLabel)
        if len(labels) > 1 and VALUE_CHOSEN.get(str(subject)) in labels:
            labels = [VALUE_CHOSEN[str(subject)]]
        if len(labels) != 1:
            problems.append(f"{subject}: {len(labels)} German prefLabels {labels}")
            continue
        value_lines.append(f"<{subject}> rdfs:label {turtle_literal(labels[0])} .")

    languages = Graph().parse(TYPES / "entedit_profile" / "labels.languages.ttl", format="nt")
    iso = Graph().parse(TYPES / "term_vocabularies" / "iso639-2.rdf", format="xml")
    language_lines = []
    missing_languages = []
    for subject in sorted({s for s in languages.subjects(RDFS.label, None) if isinstance(s, URIRef)}):
        code = str(subject).rsplit("/", 1)[1]
        source = URIRef(str(subject).replace(f"/{code}", f"/{ISO_SAME_AS.get(code, code)}"))
        labels = german(iso, source, SKOS.prefLabel) or (
            [LANGUAGE_LABELS[code]] if code in LANGUAGE_LABELS else [])
        if len(labels) == 1:
            language_lines.append(f"<{subject}> rdfs:label {turtle_literal(labels[0])} .")
        else:
            missing_languages.append(str(subject))

    if problems:
        print("\n".join(problems), file=sys.stderr)
        return 1

    header = """# German labels (@de) for the editor. GENERATED by
# database/utils/generate-german-labels.py: edit the script, not this file.
#
# RDA labels are the registry's own German labels, copied unchanged from each
# unconstrained element to the constrained object/datatype version the profile
# enables (the registry labels those in English only). Values and languages take
# the German skos:prefLabel of their source vocabulary. Only EntEdit's own terms
# are written by hand. Open questions for a German-speaking reviewer are listed
# in TRANSLATION-REVIEW-DE.md at the repository root.

@prefix entedit: <http://oslomet.no/abi/vocab#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
"""
    sections = [
        header,
        "# EntEdit's own properties and classes (hand-written)",
        *entedit_lines,
        "",
        "# RDA properties enabled in the profile (RDA Registry German)",
        *property_lines,
        "",
        "# RDA content, media and carrier types (RDA Registry German prefLabel)",
        *value_lines,
        "",
        "# Languages (ISO 639-2 German prefLabel)",
        *language_lines,
        "",
    ]
    OUTPUT.write_text("\n".join(sections), encoding="utf-8")
    print(f"{OUTPUT.relative_to(ROOT)}: {len(entedit_lines)} EntEdit terms, "
          f"{len(property_lines)} RDA properties, {len(value_lines)} values, "
          f"{len(language_lines)} languages")
    if missing_languages:
        print(f"{len(missing_languages)} languages without a German label (shown in English): "
              + ", ".join(m.rsplit("/", 1)[1] for m in missing_languages))
    return 0


if __name__ == "__main__":
    sys.exit(main())
