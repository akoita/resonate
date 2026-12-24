import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import en from "./messages/en.json";
import fr from "./messages/fr.json";

type Tree = { [key: string]: string | Tree };

const SRC = path.resolve(__dirname, "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

function message(catalog: Tree, key: string): string | undefined {
  let node: string | Tree | undefined = catalog;
  for (const part of key.split(".")) node = typeof node === "object" ? node[part] : undefined;
  return typeof node === "string" ? node : undefined;
}

/** The values a message needs: `{name}`, `{count, plural, …}` and `<tag>`, at any depth. */
function neededValues(text: string): string[] {
  const names = new Set<string>();
  let at = 0;
  // Reads message text up to the brace that closes the branch it is in.
  const readText = () => {
    while (at < text.length && text[at] !== "}") {
      const tag = /^<([A-Za-z]\w*)>/.exec(text.slice(at, at + 40));
      if (tag) names.add(tag[1]!);
      if (text[at] === "{") readArgument();
      else at += 1;
    }
  };
  const readArgument = () => {
    const head = /^\{\s*(\w+)\s*/.exec(text.slice(at));
    if (!head) throw new Error(`Unreadable message: ${text}`);
    names.add(head[1]!);
    at += head[0].length;
    // `, plural, one {…} other {…}`: every brace before the closing one opens a branch.
    while (at < text.length && text[at] !== "}") {
      if (text[at] !== "{") {
        at += 1;
        continue;
      }
      at += 1;
      readText();
      at += 1;
    }
    at += 1;
  };
  while (at < text.length) {
    readText();
    at += 1;
  }
  return [...names];
}

function literalKeys(node: ts.Expression): string[] {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isParenthesizedExpression(node)) return literalKeys(node.expression);
  if (ts.isConditionalExpression(node)) return [...literalKeys(node.whenTrue), ...literalKeys(node.whenFalse)];
  return [];
}

/** Every `t("key", { … })` in a file whose message needs a value the call does not give. */
function missingValues(file: string): string[] {
  const text = readFileSync(file, "utf8");
  if (!/useTranslations|getTranslations|Translator</.test(text)) return [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

  // A name can stand for several namespaces in one file; any that has the key counts.
  const namespaces = new Map<string, Set<string>>();
  for (const [, name, namespace] of text.matchAll(
    /(\w+)(?:\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(|\??:\s*Translator<)"([\w.]+)"/g,
  )) {
    namespaces.set(name!, (namespaces.get(name!) ?? new Set()).add(namespace!));
  }

  const problems: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.arguments.length > 0) {
      const callee = ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "rich"
        ? node.expression.expression
        : node.expression;
      const spaces = ts.isIdentifier(callee) ? namespaces.get(callee.text) : undefined;
      const values = node.arguments[1];
      const readable = !values || (ts.isObjectLiteralExpression(values) && !values.properties.some(ts.isSpreadAssignment));
      if (spaces && readable) {
        const given = new Set(
          values && ts.isObjectLiteralExpression(values) ? values.properties.map((property) => property.name?.getText() ?? "") : [],
        );
        for (const key of literalKeys(node.arguments[0]!)) {
          for (const space of spaces) {
            for (const [locale, catalog] of [["en", en], ["fr", fr]] as const) {
              const wording = message(catalog as Tree, `${space}.${key}`);
              const missing = wording ? neededValues(wording).filter((name) => !given.has(name)) : [];
              if (missing.length > 0) {
                const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
                problems.push(`${path.relative(SRC, file)}:${line} ${space}.${key} (${locale}) needs ${missing.join(", ")}`);
              }
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return problems;
}

describe("message values (#838)", () => {
  it("reads the values a message needs", () => {
    expect(neededValues("{count, plural, one {# track} other {# tracks}} by {artist}")).toEqual(["count", "artist"]);
    expect(neededValues("{isDone, select, yes {done} other {open}} <link>Read</link>")).toEqual(["isDone", "link"]);
  });

  // A missing value does not fail the build: the reader sees the raw key instead.
  it("gives every message the values it needs", () => {
    expect(sourceFiles(SRC).flatMap(missingValues)).toEqual([]);
  });
});
