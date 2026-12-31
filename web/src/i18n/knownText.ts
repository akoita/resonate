/**
 * Text that reaches the screen already worded in English (#838): the server's
 * messages and notices, and errors thrown by library code. It has no message
 * key, so a language keeps a table of the sentences it knows, in
 * `known/<locale>.json`: the English sentence, then its translation. `{name}`
 * stands for a part that changes and is carried over. A sentence nobody
 * translated yet shows in English.
 *
 * Prefer a catalog message whenever the web app writes the text itself.
 */
export type KnownTable = Record<string, string>;

export type SayKnown = <Text extends string | null | undefined>(text: Text) => Text;

const PLACEHOLDER = /\{(\w+)\}/g;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const plainQuotes = (text: string) => text.replace(/’/g, "'");

export function knownTextTranslator(table: KnownTable): SayKnown {
  const exact = new Map<string, string>();
  const patterns: { match: RegExp; names: string[]; say: string }[] = [];
  for (const [english, say] of Object.entries(table)) {
    const source = plainQuotes(english);
    const names = [...source.matchAll(PLACEHOLDER)].map((found) => found[1]!);
    if (names.length === 0) {
      exact.set(source, say);
      continue;
    }
    const match = new RegExp(`^${source.split(/\{\w+\}/).map(escapeRegExp).join("([\\s\\S]+?)")}$`);
    patterns.push({ match, names, say });
  }
  // The most specific sentence wins: "“{title}” · {count} tracks" before "{count} tracks".
  const literal = (pattern: { match: RegExp }) => pattern.match.source.length;
  patterns.sort((a, b) => literal(b) - literal(a));
  const translate = (text: string): string => {
    const source = plainQuotes(text.trim());
    const known = exact.get(source);
    if (known !== undefined) return known;
    for (const pattern of patterns) {
      const found = pattern.match.exec(source);
      if (!found) continue;
      const values = new Map(pattern.names.map((name, index) => [name, found[index + 1]!]));
      return pattern.say.replace(PLACEHOLDER, (whole, name: string) => values.get(name) ?? whole);
    }
    return text;
  };
  return ((text: string | null | undefined) => (text ? translate(text) : text)) as SayKnown;
}
