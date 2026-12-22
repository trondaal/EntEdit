/**
 * The order of search results: ranking (best match, Lucene's score) or one of
 * the sort fields of the publication, content and work indexes
 * (`sortTitle`, `sortName`, `sortDate`, `sortDateDesc`; see
 * database/lucene_connectors/). Each takes the entity's sort key (entedit:P17
 * sort title, P18 sort name, P19 sort date) when there is one and the ordinary
 * value otherwise. Sorting is done by the index with
 * `lucene:orderBy`, so paging and the hit count stay in the index and a sorted
 * page costs no more than a ranked one, however many hits there are.
 *
 * What the index sorts is the stored value as it is, byte by byte: titles in
 * quotation marks come first, and a title beginning with a lowercase or accented
 * letter (and, in Norwegian, Æ Ø Å) after Z. Dates sort only when they begin
 * with a four-digit year; an untidy date ("[2008]", "cop. 2010") counts as none.
 * Entities without a value come last. A sort key is how a cataloguer fixes a
 * value that sorts badly.
 */
import type { SearchIndex } from "./searchFilters";

export type SortOrder = "relevance" | "title" | "creator" | "newest" | "oldest";

/** Orders offered per index, in menu order. */
export const SORT_ORDERS: Record<SearchIndex, readonly SortOrder[]> = {
  manifestationsIndex: ["relevance", "title", "creator", "newest", "oldest"],
  expressionsIndex: ["relevance", "title", "creator", "newest", "oldest"],
  worksIndex: ["relevance", "title", "creator", "newest", "oldest"],
};

/**
 * `lucene:orderBy` per order: a leading minus sorts that field descending.
 * Ties are broken by title. Newest first uses `sortDateDesc`, whose default
 * ("0000") puts undated entities last; `sortDate` has "9999" for the same
 * reason in the other direction.
 */
const ORDER_BY: Record<Exclude<SortOrder, "relevance">, string> = {
  title: "sortTitle",
  creator: "sortName,sortTitle",
  newest: "-sortDateDesc,sortTitle",
  oldest: "sortDate,sortTitle",
};

/** The `lucene:orderBy` value, or undefined for ranking. */
export const toOrderBy = (order: SortOrder): string | undefined =>
  order === "relevance" ? undefined : ORDER_BY[order];

/**
 * Every sort field of an index, as one `lucene:orderBy`: a query with it fails
 * when the connector was created before the sort fields existed ("No documents
 * contain that field"), which is how the app finds out whether it can sort.
 */
export const sortProbe = (index: SearchIndex): string =>
  [...new Set(SORT_ORDERS[index].flatMap((order) => toOrderBy(order)?.split(",") ?? []))]
    .map((field) => field.replace(/^-/, ""))
    .join(",");

/**
 * The order a search is shown in. Ranking needs words to rank by: with only
 * filters every hit scores the same, and the order would be the index's own,
 * which looks random. Such a search is shown by title unless another order
 * was chosen. Without the sort fields (connectors not recreated) everything
 * stays ranked.
 */
export const effectiveSortOrder = (
  chosen: SortOrder,
  hasText: boolean,
  available: boolean,
): SortOrder => {
  if (!available) return "relevance";
  if (chosen === "relevance" && !hasText) return "title";
  return chosen;
};
