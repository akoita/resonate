import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { getChainConfig } from "./publicClient";
import { walletChainId } from "./walletChain";

const SRC = path.resolve(__dirname, "..");

function resolveImport(from: string, specifier: string): string | null {
  const base = specifier.startsWith("@/")
    ? path.join(SRC, specifier.slice(2))
    : specifier.startsWith(".") ? path.resolve(path.dirname(from), specifier) : null;
  if (!base) return null;
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]
    .find((file) => /\.tsx?$/.test(file) && fs.existsSync(file)) ?? null;
}

/** What a page brings in when it opens: imports that are neither types only nor on demand. */
function walletImports(entries: string[]): string[] {
  const queue = entries.map((entry) => path.join(SRC, entry));
  const seen = new Set(queue);
  const found: string[] = [];
  for (let file = queue.shift(); file; file = queue.shift()) {
    const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest);
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
      if (!statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      const clause = ts.isImportDeclaration(statement) ? statement.importClause : undefined;
      const names = ts.isExportDeclaration(statement) ? statement.exportClause : clause?.namedBindings;
      const elements = names && "elements" in names ? [...names.elements] : null;
      const typesOnly = ts.isExportDeclaration(statement) ? statement.isTypeOnly : clause?.isTypeOnly;
      if (typesOnly || (!clause?.name && elements?.length && elements.every((element) => element.isTypeOnly))) continue;
      const specifier = statement.moduleSpecifier.text;
      if (/^(viem|@zerodev|permissionless)(\/|$)/.test(specifier)) {
        const values = elements?.filter((element) => !element.isTypeOnly).map((element) => element.name.text).join(", ");
        found.push(`${path.relative(SRC, file)}: ${values ?? "*"}`);
      }
      const next = resolveImport(file, specifier);
      if (next && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return found.sort();
}

describe("the wallet library", () => {
  // About 90 KB compressed. If this fails, load what you added through
  // lib/walletOnDemand.ts, or import useWalletClient only where it is shown.
  it.each(["page", "catalog/page", "library/page", "player/page", "dj/page", "artist/[id]/page", "playlist/[id]/page"])(
    "is not downloaded to open app/%s",
    (page) => {
      // formatUnits is a few lines and brings nothing else with it.
      expect(walletImports(["app/layout.tsx", `app/${page}.tsx`])).toEqual(["lib/money.ts: formatUnits"]);
    },
  );
});

describe("the chain wallets live on", () => {
  it("is the one the chain reader uses", () => {
    expect(walletChainId(process.env.NEXT_PUBLIC_CHAIN_ID)).toBe(getChainConfig().chain.id);
    expect([walletChainId("31337"), walletChainId("84532"), walletChainId("11155111"), walletChainId(undefined)]).toEqual([31337, 84532, 11155111, 11155111]);
  });
});
