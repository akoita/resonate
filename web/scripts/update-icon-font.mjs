/**
 * Rebuild the self-hosted icon font after changing the icon list.
 *
 *   npm run icons:font
 *
 * Reads the sorted names in src/styles/icon-font.css (`icon_names:`), downloads
 * the matching Material Symbols subset (Apache License 2.0) and replaces
 * src/styles/fonts/material-symbols-subset.woff2. Only the developer's machine
 * contacts Google; a visitor's browser never does.
 */
import { readFile, writeFile } from "node:fs/promises";

const CSS = new URL("../src/styles/icon-font.css", import.meta.url);
const FONT = new URL("../src/styles/fonts/material-symbols-subset.woff2", import.meta.url);
const AXES = "opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200";
// Google serves WOFF2 only to a browser it recognises.
const USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";

async function download(url) {
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) throw new Error(`${response.status} from ${new URL(url).hostname}`);
  return response;
}

const names = (await readFile(CSS, "utf8")).match(/icon_names:\s*([a-z0-9_,]+)/)?.[1];
if (!names) throw new Error("No icon_names list in src/styles/icon-font.css");
const sheet = await (
  await download(`https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:${AXES}&icon_names=${names}`)
).text();
const source = sheet.match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\) format\('woff2'\)/)?.[1];
if (!source) throw new Error("The stylesheet has no WOFF2 font");
const font = Buffer.from(await (await download(source)).arrayBuffer());
if (font.toString("latin1", 0, 4) !== "wOF2") throw new Error("The download is not a WOFF2 font");
await writeFile(FONT, font);
console.log(`${names.split(",").length} icons, ${(font.length / 1024).toFixed(1)} KB`);
