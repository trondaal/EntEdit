# German translation: points for review

This list is for a German-speaking reviewer, ideally someone who catalogues with
RDA in German (RDA DACH). It collects the choices made when German was added to
EntEdit and the places where the result is uncertain. Every point says where the
text lives, so a correction can be made in one place.

Where the German comes from:

| What | Source | File |
|---|---|---|
| Interface texts | translated from English | `app/src/locales/de/*.json` |
| RDA properties and classes | the RDA Registry's own German labels, unchanged | generated into `database/types/entedit_profile/labels.de.ttl` by `database/utils/generate-german-labels.py` |
| Content, media and carrier types | the RDA Registry's German `skos:prefLabel` | same generated file |
| Languages | German `skos:prefLabel` of ISO 639-2 (`iso639-2.rdf`) | same generated file |
| EntEdit's own properties and classes | written by hand | `ENTEDIT_LABELS` in the generator script |
| Genre/form and work types | **not translated**: shown in English for now | `labels.genretypes.ttl`, `labels.worktypes.ttl` |
| User guide and setup guide | translated from English | `app/public/docs/de/` |
| Terminology | German column | `app/public/docs/glossary.json` |

`labels.de.ttl` is generated: correct the script and run it again
(`python3 database/utils/generate-german-labels.py` from the repository root),
not the file.

## 1. General choices

1. **Form of address.** The interface and the guides address the user as *Sie*.
   Is *du* more usual for teaching tools in your context?
2. **Entity names** follow RDA's German class labels: Werk, Expression,
   Manifestation, Exemplar, Akteur, Person, Körperschaft. Plural *Expressionen*,
   *Manifestationen*.
3. **"Label"** is translated as *Bezeichnung* (rdfs:label), **"identifier"** as
   *Identifikator*. Alternatives: *Label*, *Benennung*; *Identifier*.
4. **"Publications"** (the search tab for manifestations) is *Veröffentlichungen*;
   **"Contents"** (the tab for expressions) is *Inhalte*, and the list of
   expressions in a publication is *Inhalt*.
5. **"Genre or form"** is *Gattung oder Form*, **"category of work"**
   *Werkkategorie*, **"carrier type"** *Datenträgertyp*. Check these against the
   RDA DACH terms you use.
6. **"Inferred"** is *abgeleitet* (values the database derives through
   inference).

## 2. RDA properties with two German labels in the registry

The registry gives 22 of the properties the editor uses two different German
labels. The one closest to the English label was chosen (`CHOSEN` in the
script). Some of the rejected labels are plainly errors in the registry (for
example "hat Teilwerk" for *has source work*, "Executive summary" for *has
summary*), but some choices are uncertain:

| Element | English | Chosen | Rejected | Question |
|---|---|---|---|---|
| `a/P50483` | is contributor agent of speech of | ist Akteur als Beiträgerin/Beiträger einer Rede von | … von einem Gegenstand von | |
| `e/P20198` | is replacement in part of expression | ist teilweise Ersatz von (Expression) | … (Werk) | |
| `e/P20199` | is replacement of expression | ist Ersatz von (Expression) | ist Bezeichnung für eine Expression von | |
| `e/P20200` | is split into expression | ist gesplittet in (Expression) | ist teilweise Fortsetzung von (Expression) | |
| `e/P20201` | is merger of expression | ist Vereinigung von (Expression) | ist Bezeichnung für eine Expression von | |
| `e/P20203` | has expression of derivative work | hat abgeleitete Expression | hat Expression eines Werks | |
| `e/P20204` | has expression of source work | ist basiert auf (Expression) | hat Expression eines Werks | The chosen label reads as the inverse ("is based on"). Is there a better RDA DACH form? |
| `m/P30035` | is on carrier unit with | ist auf Disk mit | ist erschienen mit | "Disk" is narrower than *carrier unit*. |
| `m/P30139` | has expression manifested | hat in der Manifestation verkörperte Expression | … in einer Manifestation … | Both are fine; which is used? |
| `m/P30311` | has contributor agent of music | hat Beiträgerin/Beiträger einer Musik (Akteur) | without "(Akteur)" | The "(Akteur)" forms were chosen because the English says *agent*. Is the suffix wanted in a form? |
| `m/P30315` | has contributor agent of cartography | hat Beiträgerin/Beiträger von einer Kartografie (Akteur) | hat Beiträgerin/Beiträger einer Kartografie | as above |
| `m/P30316` | has contributor agent of choreography | hat Beiträgerin/Beiträger von einer Choreografie (Akteur) | hat Beiträgerin/Beiträger einer Choreografie | as above |
| `m/P30321` | has contributor agent of still image | hat Illustratorin/Illustrator (Akteur) | without "(Akteur)" | as above |
| `m/P30327` | has contributor agent to aggregate | hat Beiträgerin/Beiträger zu einem Aggregat (Akteur) | without "(Akteur)" | as above |
| `m/P30328` | has contributor agent of text | hat Beiträgerin/Beiträger von ergänzendem Text (Akteur) | without "(Akteur)" | Both say *supplementary* text, the English does not. |
| `m/P30331` | has contributor agent of speech | hat Beiträgerin/Beiträger von einer Rede (Akteur) | without "(Akteur)" | as above |
| `w/P10107` | has abstract | ist Abstract als (Werk) | British abstracts. | Reads as the inverse ("is abstract as"). |
| `w/P10109` | has summary | ist zusammengefasst als (Werk) | Executive summary | |
| `w/P10126` | is abstract of | ist Abstract von | … (Werk) | |
| `w/P10165` | has libretto work | hat Libretto (Werk) | has Libretto (Werk) | |
| `w/P10179` | is summary of | ist Zusammenfassung von | … (Werk) | |
| `w/P10190` | has source work | ist basierend auf (Werk) | hat Teilwerk | Reads as the inverse ("is based on"). |

Two value terms had two German labels as well (`VALUE_CHOSEN`): carrier type
*sheet* → "Blatt" (not "Blatt Tafel"), media type *computer* → "Computer" (not
"Computermedien").

## 3. RDA labels used unchanged

The other 517 property labels are the registry's German as it is. Things a
reviewer may notice:

- They are **literal RDA labels** ("hat Expression eines Werks"), not shortened
  forms for cataloguers as the Norwegian labels are ("har uttrykk"). If shorter
  labels are wanted for the most used properties, they could be written by hand
  like the Norwegian ones.
- The registry uses gender pairs ("Verfasserin/Verfasser"), which makes some
  labels long in the editor's narrow columns.
- A few labels mix registry wording with parentheses that only tell the range
  apart ("(Werk)", "(Expression)").

## 4. EntEdit's own terms (hand-written)

These have no source vocabulary and were written to match the RDA German style
(`ENTEDIT_LABELS` in the script):

| Term | English | German |
|---|---|---|
| `entedit:P01` | Category of work | Werkkategorie |
| `entedit:P02` | Genre or form | Gattung oder Form |
| `entedit:P03` / `P04` | has / is author of introduction (in) | hat / ist Verfasserin/Verfasser einer Einleitung (in) |
| `entedit:P05` / `P06` | has / is illustrator (in) | hat / ist Illustratorin/Illustrator (in) |
| `entedit:P07` / `P08` | has / is author of foreword (in) | hat / ist Verfasserin/Verfasser eines Vorworts (in) |
| `entedit:P09` / `P10` | has / is author of afterword (in) | hat / ist Verfasserin/Verfasser eines Nachworts (in) |
| `entedit:P11` / `P12` | has / is annotator (in) | hat / ist Kommentatorin/Kommentator (in) |
| `entedit:P13` / `P14` | has / is photographer (in) | hat / ist Fotografin/Fotograf (in) |
| `entedit:P15` | has alternate identity | hat andere Identität (as RDA's *hat andere Identität einer Person*) |
| `entedit:P16` | has real identity | hat wirkliche Identität (as RDA's *hat wirkliche Identität einer Person*) |
| `entedit:P17` | sort title | Sortiertitel |
| `entedit:P18` | sort name | Sortiername |
| `entedit:P19` | sort date | Sortierdatum |
| `entedit:Contenttype`, `Mediatype`, `Carriertype` | Content / Media / Carrier type | Inhaltstyp, Medientyp, Datenträgertyp |
| `entedit:Language` | Language | Sprache |
| `entedit:Worktype` | Category of work | Werkkategorie |
| `entedit:Genretype` | Genre and form | Gattung und Form |

*Annotator* may be *Annotator/Annotatorin* rather than *Kommentator* in RDA DACH.

## 5. Languages

- 492 names come from ISO 639-2's German labels. *gre* and *slo* (bibliographic
  codes) take the label of *ell* and *slk*: "Neugriechisch", "Slowakisch".
- *zgh* (Standard Moroccan Tamazight) has no German label in the file and was
  written by hand: "Marokkanisches Standard-Tamazight".
- ISO 639-2 often names a language group or uses old forms ("Neugriechisch",
  "…-Sprache"). They are used unchanged.

## 6. Not translated yet

- **Genre/form** (539 values, NTSF and EntEdit's additions) and **work types**
  (10): shown in English. A source could be the GND genre and form terms
  (GSO / Gattungsbegriffe).
- The **definitions** (`skos:definition`) of EntEdit's annotation properties in
  `profile.ttl` are in Norwegian and English only; they are not shown in the
  editor.
- The **example data** (`database/testdata/`) is English and Norwegian
  bibliographic data; there is no German example.

## 7. Interface and guides

- The Workbench menu names in GraphDB (*Explore → Graphs overview*, *Export
  repository*) are left in English, since GraphDB's interface is English.
- In the user guide the worked examples are the same books as in English; titles
  and names are not translated, only the explanations.
- Please check the guides for terms that a German cataloguer would phrase
  differently, especially in the WEMI explanations and the exercises.
- "Printed titles and credits" in the Turtle export (`entedit:valueTitle`,
  `entedit:valueCredit`: the title and the name a text has in one publication) is
  *gedruckte Titel und Autorenangaben*. *Verfasserangaben* would be closer to
  cataloguing usage; which is clearer?
- **Sorting the search results.** The *Sort by* menu is *Sortieren nach* with
  *Beste Treffer*, *Titel*, *Urheber*, *Neueste zuerst*, *Älteste zuerst*.
  *Urheber* stands for any creator role (author, director, compiler); RDA's
  *geistige Schöpferin/geistiger Schöpfer* is too long for a menu, and
  *Verfasser* too narrow. Is *Urheber* right, or would *Verantwortliche* or
  *Person/Körperschaft* read better? The sort keys are *Sortiertitel*,
  *Sortiername*, *Sortierdatum* (together *Sortierschlüssel*); a cataloguer may
  know the idea as *Ordnungsform* or *Sortierform* instead.
