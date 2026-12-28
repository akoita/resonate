// @source-guard: reads source files from disk, so CI runs it on every backend change
// (.github/scripts/select-backend-tests.sh).
/**
 * The published model vocabulary (#2851) stays complete and honest: every
 * value the code writes or compares has a meaning, every entity names a real
 * table, and the contributor documentation lists the same values.
 */
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { CATALOG_VISIBILITIES } from "../db/catalog_scope";
import { RELEASE_STATUSES, TRACK_CONTENT_STATUSES, TRACK_PROCESSING_STATUSES } from "../modules/catalog/catalog_values";
import { CONSENT_CHOICE_VALUES } from "../modules/participation/consent_choices";
import { UPLOAD_RIGHTS_ROUTES } from "../modules/rights/upload-rights-policy";
import { MODEL_VOCABULARY } from "../modules/shared/model_vocabulary";

const BACKEND = join(__dirname, "..", "..");
const MODULES_DIR = join(BACKEND, "src", "modules");
const DOC = join(BACKEND, "..", "docs", "architecture", "model_vocabulary.md");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return name.endsWith(".ts") && !name.endsWith(".spec.ts") ? [path] : [];
  });
}

const SOURCES = sourceFiles(MODULES_DIR).map((path) => readFileSync(path, "utf8"));

function valuesOf(fieldName: string): string[] {
  const field = MODEL_VOCABULARY.fields.find((candidate) => candidate.field === fieldName);
  if (!field) throw new Error(`no vocabulary field ${fieldName}`);
  return field.values.map((value) => value.value);
}

function literals(pattern: RegExp): Set<string> {
  const found = new Set<string>();
  for (const source of SOURCES) {
    for (const match of source.matchAll(pattern)) found.add(match[1]);
  }
  return found;
}

/** Values in `release: { status: { in: [...] } }` filters. */
function nestedInLists(): Set<string> {
  const found = new Set<string>();
  for (const source of SOURCES) {
    for (const list of source.matchAll(/release:\s*\{\s*status:\s*\{\s*in:\s*\[([^\]]*)\]/g)) {
      for (const value of list[1].matchAll(/["']([a-z_]+)["']/g)) found.add(value[1]);
    }
  }
  return found;
}

/** `status: "x"` inside a release create or update call. */
function releaseStatusWrites(): Set<string> {
  const found = new Set<string>();
  for (const source of SOURCES) {
    for (const call of source.matchAll(/\.release\.(?:create|update|updateMany|upsert)\(/g)) {
      const block = source.slice(call.index, call.index + 600);
      for (const match of block.matchAll(/\bstatus:\s*["']([a-z_]+)["']/g)) found.add(match[1]);
    }
  }
  return found;
}

describe("model vocabulary (#2851)", () => {
  it("covers exactly the values the code defines", () => {
    expect(valuesOf("release.status")).toEqual([...RELEASE_STATUSES]);
    expect(valuesOf("release.rightsRoute")).toEqual([...UPLOAD_RIGHTS_ROUTES]);
    expect(valuesOf("track.processingStatus")).toEqual([...TRACK_PROCESSING_STATUSES]);
    expect(valuesOf("track.contentStatus")).toEqual([...TRACK_CONTENT_STATUSES]);
    expect(valuesOf("artist.catalogVisibility")).toEqual([...CATALOG_VISIBILITIES]);
    for (const choice of ["assistantFocusUse", "agentLicensing", "agentAiUse"] as const) {
      expect(valuesOf(`artist.${choice}`)).toEqual([...CONSENT_CHOICE_VALUES[choice]]);
    }
  });

  it("has a meaning for every release status the code writes or compares", () => {
    const used = new Set([
      ...releaseStatusWrites(),
      ...literals(/release\??\.status\s*[!=]==\s*["']([a-z_]+)["']/g),
      // Nested filters: release: { status: "x" } and release: { status: { in: [...] } }.
      ...literals(/release:\s*\{\s*status:\s*["']([a-z_]+)["']/g),
      ...nestedInLists(),
    ]);
    expect(used.size).toBeGreaterThan(3);
    expect([...used].filter((value) => !valuesOf("release.status").includes(value))).toEqual([]);
  });

  it("has a meaning for every track processing and content status the code writes or compares", () => {
    const processing = literals(/processingStatus\s*(?::|[!=]==)\s*["']([a-z_]+)["']/g);
    const content = literals(/contentStatus\s*(?::|[!=]==)\s*["']([a-z_]+)["']/g);
    expect([...processing].filter((value) => !valuesOf("track.processingStatus").includes(value))).toEqual([]);
    expect([...content].filter((value) => !valuesOf("track.contentStatus").includes(value))).toEqual([]);
  });

  it("names a real table for every entity, under a unique public name", () => {
    const schema = readFileSync(join(BACKEND, "prisma", "schema.prisma"), "utf8");
    for (const entity of MODEL_VOCABULARY.entities) {
      expect(schema).toMatch(new RegExp(`^model ${entity.table} \\{`, "m"));
    }
    const names = MODEL_VOCABULARY.entities.map((entity) => entity.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("gives every value a short, plain meaning", () => {
    for (const entity of MODEL_VOCABULARY.entities) expect(entity.meaning.length).toBeLessThanOrEqual(200);
    for (const field of MODEL_VOCABULARY.fields) {
      expect(field.meaning.length).toBeGreaterThan(10);
      for (const value of field.values) {
        expect(value.meaning.length).toBeGreaterThan(10);
        expect(value.meaning.length).toBeLessThanOrEqual(200);
      }
    }
  });

  it("is documented for contributors with the same fields and values", () => {
    const doc = readFileSync(DOC, "utf8");
    for (const entity of MODEL_VOCABULARY.entities) expect(doc).toContain(`| ${entity.name} | \`${entity.table}\` |`);
    for (const field of MODEL_VOCABULARY.fields) {
      expect(doc).toContain(`### \`${field.field}\``);
      for (const value of field.values) expect(doc).toContain(`| \`${value.value}\` | ${value.meaning} |`);
    }
  });
});
