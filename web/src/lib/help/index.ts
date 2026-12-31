import { HELP_ARTICLES } from "./content";
import { levelTextFor } from "./levels";
import type {
  HelpArticle,
  HelpIndexEntry,
  HelpStatus,
} from "./types";

export * from "./types";
export * from "./taxonomy";
export * from "./search";
export * from "./levels";
export * from "./audience";
export { HELP_ARTICLES } from "./content";

const BY_SLUG = new Map(HELP_ARTICLES.map((a) => [a.slug, a]));

export function allArticles(): HelpArticle[] {
  return HELP_ARTICLES;
}

export function getArticle(slug: string): HelpArticle | undefined {
  return BY_SLUG.get(slug);
}

export function articleSlugs(): string[] {
  return HELP_ARTICLES.map((a) => a.slug);
}

export function articleStatus(article: HelpArticle): HelpStatus {
  return article.status ?? "available";
}

/** The lightweight projection passed to the client search/browse island. */
export function toIndexEntry(article: HelpArticle): HelpIndexEntry {
  const levelText = levelTextFor(article);
  return {
    slug: article.slug,
    title: article.title,
    summary: article.summary,
    category: article.category,
    audiences: article.audiences,
    status: articleStatus(article),
    keywords: article.keywords,
    ...(levelText ? { levelText } : {}),
  };
}

export function indexEntries(): HelpIndexEntry[] {
  return HELP_ARTICLES.map(toIndexEntry);
}

/** Resolve an article's related slugs into full articles (skipping any miss). */
export function relatedArticles(article: HelpArticle): HelpArticle[] {
  return (article.related ?? [])
    .map((slug) => BY_SLUG.get(slug))
    .filter((a): a is HelpArticle => Boolean(a));
}
