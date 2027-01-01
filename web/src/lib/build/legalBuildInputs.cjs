// Legal page inputs, read once at build time. Loaded by next.config.js, so CommonJS.
//
// Pages render per request (#2935), but the running server has neither the
// templates in docs/legal nor the operator values: both exist only where the
// site is built. next.config.js puts them into the build as one JSON string,
// which src/lib/legalDocuments.ts reads.
const fs = require("node:fs");
const path = require("node:path");

const VALUE_PREFIXES = ["NEXT_PUBLIC_OPERATOR_", "NEXT_PUBLIC_LEGAL_"];
const VALUE_NAMES = ["LEGAL_PUBLISH_MODE", "NEXT_PUBLIC_PAYMENT_ASSETS_JSON", "NEXT_PUBLIC_CHAIN_ID"];

/**
 * The templates and values as JSON, or "" when the templates are not there
 * (a Docker build that only sees web/). A publish build refuses to go on without them.
 */
function legalBuildInputs(env, directory) {
  if (!fs.existsSync(directory)) {
    if (env.LEGAL_PUBLISH_MODE === "required") {
      throw new Error("Legal templates directory was not found.");
    }
    return "";
  }
  const templates = {};
  for (const file of fs.readdirSync(directory).sort()) {
    if (file.endsWith(".md") && file !== "README.md") {
      templates[file] = fs.readFileSync(path.join(directory, file), "utf8");
    }
  }
  const values = {};
  for (const [name, value] of Object.entries(env)) {
    if (VALUE_NAMES.includes(name) || VALUE_PREFIXES.some((prefix) => name.startsWith(prefix))) values[name] = value;
  }
  return JSON.stringify({ templates, values });
}

module.exports = { legalBuildInputs };
