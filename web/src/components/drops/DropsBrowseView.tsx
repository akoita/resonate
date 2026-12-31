import Link from "next/link";
import { useTranslations } from "next-intl";
import type {
  DropsBrowseKind,
  DropsBrowseOptions,
  DropsBrowsePrice,
  DropsBrowseResponse,
} from "../../lib/api";
import { DropDiscoveryCard } from "./DropDiscoveryCard";
import { DropsBrowseImpressions } from "./DropsBrowseImpressions";

export type DropsSearchParams = Record<string, string | string[] | undefined>;

export type DropsBrowseQuery = {
  page: number;
  kind: DropsBrowseKind;
  genre: string;
  price: DropsBrowsePrice;
  includeSoldOut: boolean;
};

const KINDS = new Set<DropsBrowseKind>(["all", "punchline"]);
const PRICES = new Set<DropsBrowsePrice>(["all", "free", "paid"]);

function firstParam(params: DropsSearchParams | undefined, key: string) {
  const value = params?.[key];
  return Array.isArray(value) ? value[0] : value;
}

/** Normalizes hostile/stale URLs before they reach the strict backend DTO. */
export function parseDropsBrowseQuery(
  params: DropsSearchParams | undefined,
): DropsBrowseQuery {
  const rawPage = firstParam(params, "page");
  const parsedPage = rawPage ? Number(rawPage) : 1;
  const rawKind = firstParam(params, "kind") as DropsBrowseKind | undefined;
  const rawPrice = firstParam(params, "price") as DropsBrowsePrice | undefined;
  const genre = firstParam(params, "genre")?.trim() ?? "";

  return {
    page:
      Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
    kind: rawKind && KINDS.has(rawKind) ? rawKind : "all",
    genre: genre.slice(0, 100),
    price: rawPrice && PRICES.has(rawPrice) ? rawPrice : "all",
    includeSoldOut: firstParam(params, "includeSoldOut") === "1",
  };
}

/** The browse request for a query; the server render and the viewer re-read share it. */
export function dropsBrowseRequest(query: DropsBrowseQuery): DropsBrowseOptions {
  return {
    page: query.page,
    limit: 24,
    kind: query.kind,
    ...(query.genre ? { genre: query.genre } : {}),
    price: query.price,
    availability: query.includeSoldOut ? "all" : "available",
  };
}

/** Builds canonical shareable filter/paging links without dropping state. */
export function dropsBrowseHref(
  query: DropsBrowseQuery,
  overrides: Partial<DropsBrowseQuery> = {},
) {
  const next = { ...query, ...overrides };
  const params = new URLSearchParams();
  if (next.page > 1) params.set("page", String(next.page));
  if (next.kind !== "all") params.set("kind", next.kind);
  if (next.genre) params.set("genre", next.genre);
  if (next.price !== "all") params.set("price", next.price);
  if (next.includeSoldOut) params.set("includeSoldOut", "1");
  const suffix = params.toString();
  return suffix ? `/drops?${suffix}` : "/drops";
}

type FilterChip = {
  label: string;
  active: boolean;
  override: Partial<DropsBrowseQuery>;
};

function FilterRow({
  id,
  label,
  chips,
  query,
}: {
  id: string;
  label: string;
  chips: FilterChip[];
  query: DropsBrowseQuery;
}) {
  const labelId = `drops-filter-${id}`;
  return (
    <div className="ng-tuner__row">
      <span className="ng-tuner__label" id={labelId}>
        {label}
      </span>
      <div className="ng-tuner__chips" role="group" aria-labelledby={labelId}>
        {chips.map((chip, index) => (
          <Link
            key={`${index}:${chip.label}`}
            href={dropsBrowseHref(query, { ...chip.override, page: 1 })}
            className={`ng-chip ${chip.active ? "ng-chip--active" : ""}`}
            aria-current={chip.active ? "true" : undefined}
            scroll={false}
          >
            {chip.label}
          </Link>
        ))}
      </div>
    </div>
  );
}

/**
 * Tuner-style filter deck. Every chip is a plain link to the canonical
 * filtered URL, so filtering is instant, shareable, and works without JS;
 * choosing a filter always returns to the first page.
 */
function DropsFilterDeck({
  query,
  genres,
}: {
  query: DropsBrowseQuery;
  genres: string[];
}) {
  const t = useTranslations("Drops");
  const genreOptions =
    query.genre && !genres.includes(query.genre) ? [query.genre, ...genres] : genres;
  const isDefault =
    query.kind === "all" &&
    query.genre === "" &&
    query.price === "all" &&
    !query.includeSoldOut;

  return (
    <section className="ng-filter-deck" aria-labelledby="drops-filter-title">
      <h2 id="drops-filter-title" className="drops-visually-hidden">
        {t("browse.filter")}
      </h2>
      <FilterRow
        id="kind"
        label={t("browse.kind")}
        query={query}
        chips={[
          { label: t("browse.all"), active: query.kind === "all", override: { kind: "all" } },
          { label: t("browse.punchline"), active: query.kind === "punchline", override: { kind: "punchline" } },
        ]}
      />
      <FilterRow
        id="genre"
        label={t("browse.genre")}
        query={query}
        chips={[
          { label: t("browse.allGenres"), active: query.genre === "", override: { genre: "" } },
          ...genreOptions.map((genre) => ({
            label: genre,
            active: query.genre === genre,
            override: { genre },
          })),
        ]}
      />
      <FilterRow
        id="price"
        label={t("browse.price")}
        query={query}
        chips={[
          { label: t("browse.all"), active: query.price === "all", override: { price: "all" } },
          { label: t("browse.free"), active: query.price === "free", override: { price: "free" } },
          { label: t("browse.paid"), active: query.price === "paid", override: { price: "paid" } },
        ]}
      />
      <FilterRow
        id="availability"
        label={t("browse.availability")}
        query={query}
        chips={[
          { label: t("browse.availableNow"), active: !query.includeSoldOut, override: { includeSoldOut: false } },
          { label: t("browse.includeSoldOut"), active: query.includeSoldOut, override: { includeSoldOut: true } },
        ]}
      />
      {!isDefault && (
        <Link href="/drops" className="ng-section-link ng-filter-deck__clear" scroll={false}>
          {t("browse.clear")}
        </Link>
      )}
    </section>
  );
}

export function DropsBrowseView({
  result,
  query,
  failed = false,
}: {
  result?: DropsBrowseResponse;
  query: DropsBrowseQuery;
  failed?: boolean;
}) {
  const t = useTranslations("Drops");
  const genres = result?.facets.genres ?? [];
  const hasFilters =
    query.kind !== "all" || query.genre !== "" || query.price !== "all";
  const pageOutOfRange =
    result !== undefined &&
    result.items.length === 0 &&
    result.meta.totalCount > 0 &&
    query.page > result.meta.totalPages;
  const retryHref = dropsBrowseHref(query);

  return (
    <main className="home-ng drops-page">
      <div className="ng-main">
        <header className="drops-hero">
          <span className="ng-kicker ng-kicker--violet">{t("browse.eyebrow")}</span>
          <h1>{t("browse.title")}</h1>
          <p>
            {t.rich("browse.lead", { link: (chunks) => <Link href="/crates?tab=stems">{chunks}</Link> })}
          </p>
        </header>

        <DropsFilterDeck query={query} genres={genres} />

        {failed ? (
          <section className="drops-state" role="alert">
            <h2>{t("browse.loadFailed")}</h2>
            <p>{t("browse.loadFailedBody")}</p>
            <Link href={retryHref}>{t("browse.retry")}</Link>
          </section>
        ) : result && result.items.length > 0 ? (
          <section className="ng-section drops-results" aria-label={t("browse.galleryAria")}>
            <div className="drops-results-heading">
              <h2 className="ng-section-title">{t("browse.gallery")}</h2>
              <p>
                {result.meta.totalCount} {result.meta.totalCount === 1 ? t("browse.dropWord") : t("browse.dropsWord")}
              </p>
            </div>
            <DropsBrowseImpressions drops={result.items} />
            <div className="ng-grid-3 drops-grid">
              {result.items.map((drop) => (
                <DropDiscoveryCard
                  key={drop.id}
                  drop={drop}
                  price={query.price}
                  testId="drops-browse-card"
                  enablePreview
                />
              ))}
            </div>
            {(result.meta.page > 1 || result.meta.hasNextPage) && (
              <nav className="drops-pagination" aria-label={t("browse.pagesAria")}>
                {result.meta.page > 1 ? (
                  <Link href={dropsBrowseHref(query, { page: result.meta.page - 1 })}>
                    {t("browse.previous")}
                  </Link>
                ) : (
                  <span />
                )}
                <span>
                  {t("browse.page", { page: result.meta.page, totalPages: result.meta.totalPages })}
                </span>
                {result.meta.hasNextPage ? (
                  <Link href={dropsBrowseHref(query, { page: result.meta.page + 1 })}>
                    {t("browse.next")}
                  </Link>
                ) : (
                  <span />
                )}
              </nav>
            )}
          </section>
        ) : (
          <section className="drops-state">
            {pageOutOfRange ? (
              <>
                <h2>{t("browse.emptyPage")}</h2>
                <p>{t("browse.emptyPageBody")}</p>
                <Link href={dropsBrowseHref(query, { page: 1 })}>
                  {t("browse.firstPage")}
                </Link>
              </>
            ) : hasFilters ? (
              <>
                <h2>{t("browse.noMatch")}</h2>
                <p>{t("browse.noMatchBody")}</p>
                <Link href="/drops">{t("browse.clear")}</Link>
              </>
            ) : query.includeSoldOut ? (
              <>
                <h2>{t("browse.nonePublished")}</h2>
                <p>{t("browse.nonePublishedBody")}</p>
              </>
            ) : (
              <>
                <h2>{t("browse.noneToCollect")}</h2>
                <p>{t("browse.noneToCollectBody")}</p>
              </>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
