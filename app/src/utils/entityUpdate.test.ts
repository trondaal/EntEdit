import { describe, expect, it } from "vitest";
import {
  buildEntityDeletion,
  buildEntityUpdate,
  changedProperties,
  buildInverseCleanup,
  findConflicts,
  RDF_TYPE,
  RDFS_LABEL,
  type DesiredTerm,
  type StoredTerm,
  findRemovedRelations,
  pruneEmptyValues,
  duplicateValueIndexes,
  pruneDuplicateValues,
  normalizeNewLiterals,
  distinctTerms,
  typeTerms,
} from "./entityUpdate";

const WORK = "http://viaf.org/viaf/214012164";
const TITLE = "http://rdaregistry.info/Elements/w/datatype/P10223";
const AUTHOR = "http://rdaregistry.info/Elements/w/object/P10061";
const CLASS_WORK = "http://rdaregistry.info/Elements/c/C10001";
const EXAMPLES = "http://entedit.org/examples";

const managed = new Set([RDF_TYPE, RDFS_LABEL, TITLE, AUTHOR]);

/** "München" with a precomposed ü, and with u followed by a combining diaeresis. */
const MUNCHEN_NFC = "M\u00fcnchen";
const MUNCHEN_NFD = "Mu\u0308nchen";

/** The Work as loaded from the example data: everything in the examples graph. */
const storedWork: StoredTerm[] = [
  { property: RDF_TYPE, value: CLASS_WORK, isUri: true, graph: EXAMPLES },
  { property: RDFS_LABEL, value: "No country for old men", graph: EXAMPLES },
  { property: TITLE, value: "No country for old men", graph: EXAMPLES },
  { property: TITLE, value: "Ingen land for gamle menn", lang: "no", graph: EXAMPLES },
];

const desiredWork: DesiredTerm[] = [
  { property: RDF_TYPE, value: CLASS_WORK, isUri: true, order: 0 },
  { property: RDFS_LABEL, value: "No country for old men", order: 0 },
  { property: TITLE, value: "No country for old men", order: 0 },
  { property: TITLE, value: "Ingen land for gamle menn", lang: "no", order: 1 },
];

describe("typeTerms", () => {
  const CLASS_PERSON = "http://rdaregistry.info/Elements/c/C10004";
  const FOAF_PERSON = "http://xmlns.com/foaf/0.1/Person";
  const type = (value: string, more = {}): StoredTerm => ({
    property: RDF_TYPE,
    value,
    isUri: true,
    graph: EXAMPLES,
    ...more,
  });
  const save = (snapshot: StoredTerm[], classUri: string) =>
    buildEntityUpdate({
      entityUri: WORK,
      snapshot,
      desired: typeTerms(false, classUri, snapshot),
      managedProperties: managed,
      annotationSyntax: "rdf-star",
      targetGraph: EXAMPLES,
    });

  it("gives a new entity the class it is created in", () => {
    expect(typeTerms(true, CLASS_WORK, [])).toEqual([
      { property: RDF_TYPE, value: CLASS_WORK, isUri: true, order: 0 },
    ]);
  });

  it("does not add the class an existing entity was opened from", () => {
    expect(save([type(CLASS_WORK)], CLASS_PERSON)).toBe("");
  });

  it("leaves several types alone, in whatever order and graph they are stored", () => {
    expect(save([type(FOAF_PERSON), type(CLASS_PERSON)], CLASS_PERSON)).toBe("");
    expect(
      save([type(CLASS_PERSON), type(CLASS_PERSON, { graph: undefined }), type(FOAF_PERSON)], CLASS_PERSON),
    ).toBe("");
    expect(save([type(FOAF_PERSON, { order: 1 }), type(CLASS_PERSON, { order: 0 })], CLASS_PERSON)).toBe("");
  });
});

describe("buildEntityUpdate", () => {
  it("writes nothing when the form matches what is stored (D1, D2, D3)", () => {
    expect(
      buildEntityUpdate({
        entityUri: WORK,
        snapshot: storedWork,
        desired: desiredWork,
        managedProperties: managed,
        annotationSyntax: "rdf-star",
        targetGraph: EXAMPLES,
      }),
    ).toBe("");
  });

  it("keeps the language tag when another value changes (D1)", () => {
    const update = buildEntityUpdate({
      entityUri: WORK,
      snapshot: storedWork,
      desired: desiredWork.map((term) =>
        term.property === TITLE && term.lang === undefined
          ? { ...term, value: "No Country for Old Men" }
          : term,
      ),
      managedProperties: managed,
        annotationSyntax: "rdf-star",
      targetGraph: EXAMPLES,
    });
    expect(update).toContain('"No Country for Old Men"');
    // The Norwegian title is untouched, so it is neither deleted nor re-inserted
    expect(update).not.toContain("Ingen land for gamle menn\"@no .\n}");
    expect(update).toContain('"Ingen land for gamle menn"@no >>');
  });

  it("round-trips a typed literal unchanged", () => {
    const stored: StoredTerm[] = [
      {
        property: TITLE,
        value: "1998",
        datatype: "http://www.w3.org/2001/XMLSchema#gYear",
      },
    ];
    const desired: DesiredTerm[] = [
      {
        property: TITLE,
        value: "1998",
        datatype: "http://www.w3.org/2001/XMLSchema#gYear",
        order: 0,
      },
    ];
    expect(
      buildEntityUpdate({ entityUri: WORK, snapshot: stored, desired, managedProperties: managed, annotationSyntax: "rdf-star" }),
    ).toBe("");
  });

  it("never re-inserts inferred statements, which are not in the snapshot (D2)", () => {
    // The inferred supertype is not part of `desired`, and the editor does not
    // manage it away either: nothing about it appears in the update.
    const update = buildEntityUpdate({
      entityUri: WORK,
      snapshot: storedWork,
      desired: [...desiredWork, { property: TITLE, value: "Extra", order: 2 }],
      managedProperties: managed,
        annotationSyntax: "rdf-star",
      targetGraph: EXAMPLES,
    });
    expect(update).not.toContain("C10013");
  });

  it("inserts into, and deletes from, the entity's own graph (D3)", () => {
    const update = buildEntityUpdate({
      entityUri: WORK,
      snapshot: storedWork,
      desired: [
        ...desiredWork.filter((term) => term.lang !== "no"),
        { property: TITLE, value: "Nytt", lang: "no", order: 1 },
      ],
      managedProperties: managed,
        annotationSyntax: "rdf-star",
      targetGraph: EXAMPLES,
    });
    expect(update).toContain(`DELETE DATA {\n    GRAPH <${EXAMPLES}>`);
    expect(update).toContain(`INSERT DATA {\n    GRAPH <${EXAMPLES}>`);
  });

  it("leaves unmanaged properties alone", () => {
    const unmanaged = "http://rdaregistry.info/Elements/x/datatype/P00018";
    const update = buildEntityUpdate({
      entityUri: WORK,
      snapshot: [...storedWork, { property: unmanaged, value: "vtls000", graph: EXAMPLES }],
      desired: desiredWork,
      managedProperties: managed,
        annotationSyntax: "rdf-star",
      targetGraph: EXAMPLES,
    });
    expect(update).toBe("");
  });

  it("removes a value the user deleted", () => {
    const update = buildEntityUpdate({
      entityUri: WORK,
      snapshot: storedWork,
      desired: desiredWork.filter((term) => term.lang !== "no"),
      managedProperties: managed,
        annotationSyntax: "rdf-star",
      targetGraph: EXAMPLES,
    });
    expect(update).toContain('"Ingen land for gamle menn"@no .');
    expect(update).toContain("DELETE DATA");
    expect(update).not.toContain("INSERT DATA");
  });

  it("rewrites order annotations only for the property that changed", () => {
    const snapshot: StoredTerm[] = [
      { property: TITLE, value: "A", order: 0 },
      { property: TITLE, value: "B", order: 1 },
      { property: RDFS_LABEL, value: "Label" },
    ];
    const update = buildEntityUpdate({
      entityUri: WORK,
      snapshot,
      desired: [
        { property: TITLE, value: "B", order: 0 },
        { property: TITLE, value: "A", order: 1 },
        { property: RDFS_LABEL, value: "Label", order: 0 },
      ],
      managedProperties: managed,
        annotationSyntax: "rdf-star",
    });
    expect(update).toContain(`<< <${WORK}> <${TITLE}> "B" >> <http://oslomet.no/abi/vocab#valueOrder> 0 .`);
    expect(update).toContain(`<< <${WORK}> <${TITLE}> "A" >> <http://oslomet.no/abi/vocab#valueOrder> 1 .`);
    expect(update).not.toContain(RDFS_LABEL);
    // Reordering moves no triples, only annotations
    expect(update).not.toContain("DELETE DATA");
  });

  it("puts order annotations in the graph of the triple they annotate", () => {
    const update = buildEntityUpdate({
      entityUri: WORK,
      snapshot: [
        { property: TITLE, value: "A", order: 0, graph: EXAMPLES },
        { property: TITLE, value: "B", order: 1, graph: EXAMPLES },
      ],
      desired: [
        { property: TITLE, value: "B", order: 0 },
        { property: TITLE, value: "A", order: 1 },
        { property: TITLE, value: "C", order: 2 },
      ],
      managedProperties: managed,
        annotationSyntax: "rdf-star",
      targetGraph: "http://example.org/entity-graph",
    });
    const annotation = (value: string, order: number) =>
      `<< <${WORK}> <${TITLE}> "${value}" >> <http://oslomet.no/abi/vocab#valueOrder> ${order} .`;
    // Stored triples keep their annotations beside them in the examples graph
    expect(update).toContain(`GRAPH <${EXAMPLES}> { ${annotation("B", 0)}\n    ${annotation("A", 1)} }`);
    // The new triple and its annotation both go to the entity's graph
    expect(update).toContain(`GRAPH <http://example.org/entity-graph> { <${WORK}> <${TITLE}> "C" . }`);
    expect(update).toContain(`GRAPH <http://example.org/entity-graph> { ${annotation("C", 2)} }`);
  });

  it("keeps annotations of default-graph triples in the default graph", () => {
    const update = buildEntityUpdate({
      entityUri: WORK,
      snapshot: [
        { property: TITLE, value: "A", order: 0 },
        { property: TITLE, value: "B", order: 1 },
      ],
      desired: [
        { property: TITLE, value: "B", order: 0 },
        { property: TITLE, value: "A", order: 1 },
      ],
      managedProperties: managed,
        annotationSyntax: "rdf-star",
      targetGraph: EXAMPLES,
    });
    expect(update).not.toContain("GRAPH");
  });

  it("saves the first reordering of values that were never ordered", () => {
    // Imported data: no annotations; the editor shows the values in load order
    const snapshot: StoredTerm[] = [
      { property: TITLE, value: "Story", graph: EXAMPLES },
      { property: TITLE, value: "Preface", graph: EXAMPLES },
    ];
    const update = buildEntityUpdate({
      entityUri: WORK,
      snapshot,
      desired: [
        { property: TITLE, value: "Preface", order: 0 },
        { property: TITLE, value: "Story", order: 1 },
      ],
      managedProperties: managed,
        annotationSyntax: "rdf-star",
      targetGraph: EXAMPLES,
    });
    expect(update).toContain(`<< <${WORK}> <${TITLE}> "Preface" >> <http://oslomet.no/abi/vocab#valueOrder> 0 .`);
    expect(update).toContain(`<< <${WORK}> <${TITLE}> "Story" >> <http://oslomet.no/abi/vocab#valueOrder> 1 .`);
    expect(update).not.toContain("DELETE DATA");
  });

  it("leaves never-ordered values unannotated while they keep their load order", () => {
    const update = buildEntityUpdate({
      entityUri: WORK,
      snapshot: [
        { property: TITLE, value: "Story" },
        { property: TITLE, value: "Preface" },
      ],
      desired: [
        { property: TITLE, value: "Story", order: 0 },
        { property: TITLE, value: "Preface", order: 1 },
      ],
      managedProperties: managed,
        annotationSyntax: "rdf-star",
    });
    expect(update).toBe("");
  });

  it("drops the order annotation when a property falls back to one value", () => {
    const update = buildEntityUpdate({
      entityUri: WORK,
      snapshot: [
        { property: TITLE, value: "A", order: 0 },
        { property: TITLE, value: "B", order: 1 },
      ],
      desired: [{ property: TITLE, value: "A", order: 0 }],
      managedProperties: managed,
        annotationSyntax: "rdf-star",
    });
    expect(update).toContain("<< <" + WORK + "> <" + TITLE + "> ?o >>");
    expect(update).not.toContain("valueOrder> 0");
  });

  it("creates a new entity with a single INSERT DATA", () => {
    const update = buildEntityUpdate({
      entityUri: "http://example.org/work/1",
      snapshot: [],
      desired: [
        { property: RDF_TYPE, value: CLASS_WORK, isUri: true, order: 0 },
        { property: RDFS_LABEL, value: "New work", order: 0 },
      ],
      managedProperties: managed,
        annotationSyntax: "rdf-star",
    });
    expect(update.startsWith("INSERT DATA")).toBe(true);
    expect(update).not.toContain("DELETE");
  });

  it("escapes literals and rejects an unsafe IRI", () => {
    const update = buildEntityUpdate({
      entityUri: WORK,
      snapshot: [],
      desired: [{ property: RDFS_LABEL, value: 'He said "no"\n', order: 0 }],
      managedProperties: managed,
        annotationSyntax: "rdf-star",
    });
    expect(update).toContain('"He said \\"no\\"\\n"');
    expect(() =>
      buildEntityUpdate({
        entityUri: WORK,
        snapshot: [],
        desired: [{ property: AUTHOR, value: "http://x/ <evil>", isUri: true, order: 0 }],
        managedProperties: managed,
        annotationSyntax: "rdf-star",
      }),
    ).toThrow(/Unsafe URI/);
  });
});

describe("buildInverseCleanup", () => {
  it("deletes only inverse properties of the removed relationship (D8)", () => {
    const update = buildInverseCleanup(WORK, [
      { property: AUTHOR, value: "http://viaf.org/viaf/29558386" },
    ], "rdf-star");
    expect(update).toContain("owl#inverseOf");
    expect(update).toContain("<http://viaf.org/viaf/29558386> ?inverse <" + WORK + ">");
    expect(update).toContain("?annotationProperty");
  });

  it("returns an empty string when nothing was removed", () => {
    expect(buildInverseCleanup(WORK, [], "rdf-star")).toBe("");
  });
});

describe("findConflicts", () => {
  const opened = storedWork;

  it("reports a property another user changed (D6)", () => {
    const current = opened.map((term) =>
      term.property === TITLE && term.lang === "no"
        ? { ...term, value: "Endret av en annen" }
        : term,
    );
    expect(findConflicts(opened, current, new Set([TITLE]))).toEqual([TITLE]);
  });

  it("ignores changes to properties this save does not write", () => {
    const current = [...opened, { property: RDFS_LABEL, value: "Another label" }];
    expect(findConflicts(opened, current, new Set([TITLE]))).toEqual([]);
  });

  it("reports nothing when the entity is unchanged", () => {
    expect(findConflicts(opened, [...opened].reverse(), new Set([TITLE, RDFS_LABEL]))).toEqual([]);
  });
});

describe("findRemovedRelations", () => {
  const managed = new Set([AUTHOR, TITLE, RDF_TYPE, RDFS_LABEL]);
  const EXPRESSION = "http://example.org/expr/1";
  const HAS_EXPRESSION = "http://rdaregistry.info/Elements/w/object/P10078";

  it("detaches an explicit link the user deleted", () => {
    expect(
      findRemovedRelations({
        snapshot: [{ property: AUTHOR, value: "http://viaf.org/viaf/29558386", isUri: true }],
        desired: [],
        managedProperties: managed,
        loadedInferred: [],
        keptInferred: new Set(),
      }),
    ).toEqual([{ property: AUTHOR, value: "http://viaf.org/viaf/29558386" }]);
  });

  it("detaches an inferred link the user deleted, though it is on no snapshot", () => {
    expect(
      findRemovedRelations({
        snapshot: [],
        desired: [],
        managedProperties: managed,
        loadedInferred: [{ property: HAS_EXPRESSION, value: EXPRESSION }],
        keptInferred: new Set(),
      }),
    ).toEqual([{ property: HAS_EXPRESSION, value: EXPRESSION }]);
  });

  it("leaves an inferred link alone while it is still shown", () => {
    expect(
      findRemovedRelations({
        snapshot: [],
        desired: [],
        managedProperties: managed,
        loadedInferred: [{ property: HAS_EXPRESSION, value: EXPRESSION }],
        keptInferred: new Set([`${HAS_EXPRESSION}|${EXPRESSION}`]),
      }),
    ).toEqual([]);
  });

  it("keeps a link that is still in the form, and ignores unmanaged properties", () => {
    const unmanaged = "http://rdaregistry.info/Elements/x/object/P00018";
    expect(
      findRemovedRelations({
        snapshot: [
          { property: AUTHOR, value: "http://viaf.org/viaf/29558386", isUri: true },
          { property: unmanaged, value: "http://example.org/other", isUri: true },
        ],
        desired: [
          { property: AUTHOR, value: "http://viaf.org/viaf/29558386", isUri: true, order: 0 },
        ],
        managedProperties: managed,
        loadedInferred: [],
        keptInferred: new Set(),
      }),
    ).toEqual([]);
  });

  it("reports a value removed from both sides only once", () => {
    expect(
      findRemovedRelations({
        snapshot: [{ property: HAS_EXPRESSION, value: EXPRESSION, isUri: true }],
        desired: [],
        managedProperties: new Set([HAS_EXPRESSION]),
        loadedInferred: [{ property: HAS_EXPRESSION, value: EXPRESSION }],
        keptInferred: new Set(),
      }),
    ).toEqual([{ property: HAS_EXPRESSION, value: EXPRESSION }]);
  });
});

describe("pruneEmptyValues", () => {
  it("drops empty values and the properties left without any", () => {
    expect(
      pruneEmptyValues({
        [TITLE]: [{ value: "Kept" }, { value: "" }, { value: "   " }],
        [AUTHOR]: [{ value: "" }],
      }),
    ).toEqual({ [TITLE]: [{ value: "Kept" }] });
  });

  it("leaves data without empty values untouched", () => {
    const data = { [TITLE]: [{ value: "A" }, { value: "B" }] };
    expect(pruneEmptyValues(data)).toEqual(data);
  });
});

describe("duplicateValueIndexes", () => {
  it("finds a repeat of the same text and language", () => {
    expect(
      duplicateValueIndexes([{ value: "A" }, { value: "B" }, { value: "A" }]),
    ).toEqual(new Set([2]));
  });

  it("does not treat a different language as a duplicate", () => {
    expect(
      duplicateValueIndexes([
        { value: "The Road", lang: "en" },
        { value: "The Road", lang: "no" },
        { value: "The Road" },
      ]),
    ).toEqual(new Set());
  });

  it("ignores whitespace-only differences and empty values", () => {
    expect(
      duplicateValueIndexes([{ value: "A" }, { value: " A " }, { value: "" }, { value: "" }]),
    ).toEqual(new Set([1]));
  });

  it("treats composed and decomposed forms of the same text as a duplicate", () => {
    expect(
      duplicateValueIndexes([{ value: MUNCHEN_NFC }, { value: MUNCHEN_NFD }]),
    ).toEqual(new Set([1]));
  });
});

describe("normalizeNewLiterals", () => {
  const PLACE = "http://rdaregistry.info/Elements/m/datatype/P30088";

  it("puts a new or changed literal in NFC", () => {
    const [term] = normalizeNewLiterals([], [{ property: PLACE, value: MUNCHEN_NFD, order: 0 }]);
    expect(term.value).toBe(MUNCHEN_NFC);
  });

  it("leaves a value stored exactly as the form holds it untouched", () => {
    const stored: StoredTerm[] = [{ property: PLACE, value: MUNCHEN_NFD, graph: EXAMPLES }];
    const desired: DesiredTerm[] = [{ property: PLACE, value: MUNCHEN_NFD, order: 0 }];
    expect(normalizeNewLiterals(stored, desired)).toEqual(desired);
    expect(
      buildEntityUpdate({
        entityUri: WORK,
        snapshot: stored,
        desired: normalizeNewLiterals(stored, desired),
        managedProperties: new Set([PLACE]),
        annotationSyntax: "rdf-star",
      }),
    ).toBe("");
  });

  it("does not touch IRIs", () => {
    const iri = "http://example.org/m" + "\u0075\u0308";
    const desired: DesiredTerm[] = [{ property: AUTHOR, value: iri, isUri: true, order: 0 }];
    expect(normalizeNewLiterals([], desired)[0].value).toBe(iri);
  });

  it("keeps language tag and datatype", () => {
    const [term] = normalizeNewLiterals(
      [],
      [{ property: TITLE, value: MUNCHEN_NFD, lang: "de", order: 2 }],
    );
    expect(term).toEqual({ property: TITLE, value: MUNCHEN_NFC, lang: "de", order: 2 });
  });
});

describe("pruneDuplicateValues", () => {
  it("keeps the first of each and drops the repeats", () => {
    expect(
      pruneDuplicateValues({
        [TITLE]: [{ value: "A" }, { value: "A" }, { value: "B" }],
        [AUTHOR]: [{ value: "x", isUri: true }],
      }),
    ).toEqual({
      [TITLE]: [{ value: "A" }, { value: "B" }],
      [AUTHOR]: [{ value: "x", isUri: true }],
    });
  });
});

describe("changedProperties", () => {
  it("counts a reordering, so the conflict check covers it", () => {
    const snapshot: StoredTerm[] = [
      { property: TITLE, value: "Story" },
      { property: TITLE, value: "Preface" },
    ];
    const reordered = [
      { property: TITLE, value: "Preface", order: 0 },
      { property: TITLE, value: "Story", order: 1 },
    ];
    expect(changedProperties(snapshot, reordered, managed)).toEqual(new Set([TITLE]));
    expect(changedProperties(snapshot, [...reordered].reverse().map((t, i) => ({ ...t, order: i })), managed)).toEqual(new Set());
  });
});

describe("a triple stored in two graphs", () => {
  const DATA = "http://entedit.org/data";
  const inBoth: StoredTerm[] = [
    ...storedWork,
    { property: TITLE, value: "No country for old men", graph: DATA },
    { property: RDF_TYPE, value: CLASS_WORK, isUri: true, graph: DATA },
  ];

  it("is shown once", () => {
    const shown = distinctTerms(inBoth);
    expect(shown).toHaveLength(storedWork.length);
    expect(shown.filter((term) => term.property === TITLE && !term.lang)).toHaveLength(1);
  });

  it("keeps the values that differ in language or text", () => {
    const shown = distinctTerms(inBoth);
    expect(shown.some((term) => term.lang === "no")).toBe(true);
  });

  it("is removed from both graphs when the value is deleted from the form", () => {
    const desired = desiredWork.filter(
      (term) => !(term.property === TITLE && !term.lang),
    );
    const update = buildEntityUpdate({
      entityUri: WORK,
      snapshot: inBoth,
      desired,
      managedProperties: managed,
        annotationSyntax: "rdf-star",
      targetGraph: EXAMPLES,
    });
    expect(update).toContain(`GRAPH <${EXAMPLES}>`);
    expect(update).toContain(`GRAPH <${DATA}>`);
    expect(update.match(/"No country for old men"/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("changes nothing when the form still holds the value once", () => {
    const update = buildEntityUpdate({
      entityUri: WORK,
      snapshot: inBoth,
      desired: desiredWork,
      managedProperties: managed,
        annotationSyntax: "rdf-star",
      targetGraph: EXAMPLES,
    });
    expect(update).toBe("");
  });
});

describe("annotation syntax", () => {
  // The part of each operation between DELETE { and }, where RDF 1.2 allows no << >>
  const deleteTemplates = (update: string) =>
    [...update.matchAll(/DELETE \{([^}]*)\}/g)].map((match) => match[1]);

  const reorder = (annotationSyntax: "rdf-star" | "rdf-1.2") =>
    buildEntityUpdate({
      entityUri: WORK,
      snapshot: [
        { property: TITLE, value: "A", order: 0 },
        { property: TITLE, value: "B", order: 1 },
      ],
      desired: [
        { property: TITLE, value: "B", order: 0 },
        { property: TITLE, value: "A", order: 1 },
      ],
      managedProperties: managed,
      annotationSyntax,
    });

  it("names the reifier when deleting annotations in RDF 1.2", () => {
    const update = reorder("rdf-1.2");
    expect(update).toContain(`<< <${WORK}> <${TITLE}> ?o ~ ?reifier >> <http://oslomet.no/abi/vocab#valueOrder>`);
    expect(deleteTemplates(update).join()).not.toContain("<<");
  });

  it("never sends the reifier syntax to an RDF-star server", () => {
    const relations = [{ property: AUTHOR, value: "http://viaf.org/viaf/29558386" }];
    expect(reorder("rdf-star")).not.toContain("~");
    expect(buildInverseCleanup(WORK, relations, "rdf-star")).not.toContain("~");
    expect(buildEntityDeletion(WORK, "rdf-star")).not.toContain("~");
  });

  it.each(["rdf-star", "rdf-1.2"] as const)(
    "leaves annotations other than the order alone when reordering (%s)",
    (syntax) => {
      expect(reorder(syntax)).not.toContain("?annotationProperty");
    },
  );

  it.each(["rdf-star", "rdf-1.2"] as const)(
    "drops every annotation of a removed value, and of no other (%s)",
    (annotationSyntax) => {
      const update = buildEntityUpdate({
        entityUri: WORK,
        snapshot: [
          { property: TITLE, value: "A", order: 0 },
          { property: TITLE, value: "B", order: 1 },
        ],
        desired: [{ property: TITLE, value: "A", order: 0 }],
        managedProperties: managed,
        annotationSyntax,
      });
      const [, everything] = update.split(" ;\n");
      expect(everything).toContain('VALUES ?o { "B" }');
      expect(everything).toContain("?annotationProperty");
      expect(update.match(/VALUES/g)).toHaveLength(1);
    },
  );

  it("inserts annotations the same way for both", () => {
    const inserted = (update: string) => update.slice(update.indexOf("INSERT DATA"));
    expect(inserted(reorder("rdf-1.2"))).toBe(inserted(reorder("rdf-star")));
  });

  it("removes a relationship and an entity without << >> in a DELETE template", () => {
    const relations = [{ property: AUTHOR, value: "http://viaf.org/viaf/29558386" }];
    for (const update of [
      buildInverseCleanup(WORK, relations, "rdf-1.2"),
      buildEntityDeletion(WORK, "rdf-1.2"),
    ]) {
      expect(update).toContain("~ ?reifier >>");
      expect(deleteTemplates(update).join()).not.toContain("<<");
    }
  });

  it("deletes an entity with its annotations in both directions", () => {
    const update = buildEntityDeletion(WORK, "rdf-star");
    expect(update).toContain(`<< <${WORK}> ?p ?o >> ?annotationProperty`);
    expect(update).toContain(`<< ?s ?p <${WORK}> >> ?annotationProperty`);
    expect(update.match(/DELETE \{/g)).toHaveLength(3);
  });
});
