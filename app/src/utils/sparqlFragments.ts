/**
 * Utility functions for generating reusable SPARQL query fragments
 */

/**
 * Generates a SPARQL fragment for language-aware label selection with fallback
 *
 * This creates an OPTIONAL pattern that selects labels in the following priority:
 * 1. Label in the selected language
 * 2. Label without language tag (language-neutral)
 * 3. Label in the fallback language
 * 4. With `anyLanguage`, any other label, whatever its language (the last
 *    step before showing the URI; the pick among several is arbitrary)
 *
 * @param subject - The SPARQL variable for the subject (e.g., "?property", "?entity")
 * @param language - The primary language code (e.g., "en", "no")
 * @param fallbackLanguage - The fallback language code (e.g., "en", "no")
 * @param labelVar - The base name for the label variable (default: "label")
 * @param useLanguageMatches - Whether to use LANGMATCHES for chosen language (default: true)
 * @param anyLanguage - Whether to end with any label in any language (default: false)
 * @returns SPARQL fragment as a string
 *
 * @example
 * ```typescript
 * const fragment = createLanguageFallbackFragment("?entity", "en", "no");
 * // Returns SPARQL that will bind ?label with the best matching label
 * ```
 */
export const createLanguageFallbackFragment = (
  subject: string,
  language: string,
  fallbackLanguage: string,
  labelVar: string = "label",
  useLanguageMatches: boolean = true,
  anyLanguage: boolean = false,
): string => {
  const chosenFilter = useLanguageMatches
    ? `FILTER(LANGMATCHES(LANG(?${labelVar}_chosen), "${language}")) .`
    : `FILTER(LANG(?${labelVar}_chosen) = "${language}") .`;

  return `
          # Choosing label in the priority order chosen, none, fallback
          OPTIONAL {
            ${subject} rdfs:label ?${labelVar}_chosen .
            ${chosenFilter}
          }
          OPTIONAL {
            ${subject} rdfs:label ?${labelVar}_none .
            FILTER(LANG(?${labelVar}_none) = "") .
          }
          # Fallback: English, or Norwegian when English is the chosen language
          OPTIONAL {
            ${subject} rdfs:label ?${labelVar}_fallback .
            FILTER(LANG(?${labelVar}_fallback) = "${fallbackLanguage}") .
          }
${anyLanguage ? `          OPTIONAL {
            ${subject} rdfs:label ?${labelVar}_any .
          }
` : ""}          BIND(COALESCE(?${labelVar}_chosen, ?${labelVar}_none, ?${labelVar}_fallback${anyLanguage ? `, ?${labelVar}_any` : ""}) AS ?${labelVar})`;
};

/**
 * Generates a SPARQL fragment for schema label selection (classes and properties).
 *
 * For schema elements, labels are expected to have a language tag. The fallback
 * priority is: chosen language → English. Untagged labels are not considered —
 * missing language tags should be fixed in the data rather than worked around.
 *
 * @param subject - The SPARQL variable for the subject (e.g., "?class", "?property")
 * @param language - The primary language code (e.g., "en", "no")
 * @param labelVar - The base name for the label variable (default: "label")
 * @returns SPARQL fragment as a string
 */
export const createSchemaLabelFragment = (
  subject: string,
  language: string,
  labelVar: string = "label",
): string => {
  return `
          OPTIONAL {
            ${subject} rdfs:label ?${labelVar}_chosen .
            FILTER(LANGMATCHES(LANG(?${labelVar}_chosen), "${language}")) .
          }
          OPTIONAL {
            ${subject} rdfs:label ?${labelVar}_en .
            FILTER(LANGMATCHES(LANG(?${labelVar}_en), "en")) .
          }
          BIND(COALESCE(?${labelVar}_chosen, ?${labelVar}_en) AS ?${labelVar})`;
};

/**
 * A FILTER that keeps only the best label of `subject`: one in the first of `languages`
 * it has a label in ("" is no language tag). For patterns that need a label and must not
 * bind another variable, or that sit in a query GraphDB would evaluate for the whole
 * repository if the choice were made with nested OPTIONALs (see `wemiQueries.ts`).
 *
 * @param subject - The SPARQL variable whose `rdfs:label` is bound (e.g. "?genre")
 * @param label - The variable the label is bound to (e.g. "?genre_label")
 * @param languages - Language tags in order of preference
 */
export const bestLabelFilter = (
  subject: string,
  label: string,
  languages: readonly string[],
): string => {
  const quoted = [...new Set(languages)].map((language) => `"${language}"`);
  const choices = quoted.map((language, i) => {
    const own = `LANG(${label}) = ${language}`;
    if (i === 0) return own;
    const better = `${label}_better`;
    return `(${own} && NOT EXISTS { ${subject} rdfs:label ${better} . FILTER(LANG(${better}) IN (${quoted.slice(0, i).join(", ")})) })`;
  });
  return `FILTER(${choices.join(" || ")})`;
};

/**
 * Determines the fallback language based on the primary language: English for
 * every language except English itself, which falls back to Norwegian (the
 * other language the bundled vocabularies label throughout). German therefore
 * shows English where a German label is missing, never Norwegian.
 *
 * @param language - The primary language code
 * @returns The fallback language code
 */
export const getFallbackLanguage = (language: string): string => {
  return language === "en" ? "no" : "en";
};

/**
 * Excludes a property the RDA Registry has deprecated (status 1008). The registry
 * still lists deprecated properties as inverses of live ones — "is prequel to
 * (Deprecated)" next to "has sequel work" as inverses of "has prequel work" — so a
 * lookup through `owl:inverseOf` that does not skip them shows the old label, or
 * writes the old predicate into an export.
 *
 * @param property - The SPARQL variable bound to the inverse property (e.g. "?shown")
 */
export const notDeprecated = (property: string): string =>
  `FILTER NOT EXISTS { ${property} <http://metadataregistry.org/uri/profile/regap/status> <http://metadataregistry.org/uri/RegStatus/1008> }`;

/** Languages supported by the application */
export const SUPPORTED_LANGUAGES = ["en", "no", "de"] as const;

/** Whether a code is one of the application's interface languages */
export const isSupportedLanguage = (code: string | null | undefined): code is (typeof SUPPORTED_LANGUAGES)[number] =>
  !!code && (SUPPORTED_LANGUAGES as readonly string[]).includes(code);
