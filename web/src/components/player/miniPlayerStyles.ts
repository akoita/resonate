/**
 * The mini player lives in its own small document, so it brings its own
 * styles instead of the app's full stylesheets. Its colors are the app's
 * tokens (styles/tokens.css), copied from the page when the window opens.
 */
export const MINI_PLAYER_TOKENS = [
  "--r-canvas",
  "--r-surface-mid",
  "--r-on-surface",
  "--r-primary-soft",
  "--r-play",
] as const;

export const MINI_PLAYER_CSS = `
:root { color-scheme: dark; }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body {
  overflow: hidden;
  background: var(--r-canvas);
  color: var(--r-on-surface);
  font-family: "Be Vietnam Pro", system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
  user-select: none;
}
.mini {
  position: relative;
  display: grid;
  grid-template-columns: 100vh minmax(0, 1fr);
  height: 100vh;
  min-height: 96px;
  isolation: isolate;
  -webkit-app-region: drag;
}
.mini :is(button, input) { -webkit-app-region: no-drag; }
.mini__glow {
  position: absolute;
  inset: -40px;
  z-index: -1;
  width: calc(100% + 80px);
  height: calc(100% + 80px);
  object-fit: cover;
  filter: blur(36px) saturate(150%) brightness(0.42);
}
.mini__cover { width: 100%; height: 100%; object-fit: cover; background: var(--r-surface-mid); }
.mini__cover--empty { display: grid; place-items: center; color: var(--r-primary-soft); }
.mini__body {
  display: grid;
  grid-template-rows: 1fr auto auto;
  min-width: 0;
  padding: 11px 14px 10px;
}
.mini__text { min-width: 0; padding-right: 58px; }
.mini__title, .mini__artist {
  margin: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.mini__title { font-size: 14px; font-weight: 650; line-height: 1.35; }
.mini__artist { font-size: 12px; line-height: 1.4; opacity: 0.7; }
.mini__controls { display: flex; align-items: center; justify-content: center; gap: 10px; }
.mini button {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: color-mix(in srgb, var(--r-on-surface) 86%, transparent);
  cursor: pointer;
}
.mini button:hover:not(:disabled) { background: color-mix(in srgb, var(--r-on-surface) 14%, transparent); color: var(--r-on-surface); }
.mini button:disabled { opacity: 0.35; cursor: default; }
.mini :is(button, input):focus-visible { outline: 2px solid var(--r-primary-soft); outline-offset: 2px; }
.mini .mini__play, .mini .mini__play:hover:not(:disabled) { width: 36px; height: 36px; background: var(--r-on-surface); color: var(--r-canvas); }
.mini__window { position: absolute; top: 6px; right: 6px; display: flex; gap: 2px; }
.mini .mini__window button { width: 26px; height: 26px; color: color-mix(in srgb, var(--r-on-surface) 72%, transparent); }
.mini__seek {
  appearance: none;
  display: block;
  width: 100%;
  height: 12px;
  margin: 3px 0 0;
  background: transparent;
  cursor: pointer;
}
.mini__seek::-webkit-slider-runnable-track {
  height: 3px;
  border-radius: 2px;
  background: linear-gradient(to right, var(--r-play) var(--played), color-mix(in srgb, var(--r-on-surface) 24%, transparent) var(--played));
}
.mini__seek::-webkit-slider-thumb {
  appearance: none;
  width: 11px;
  height: 11px;
  margin-top: -4px;
  border-radius: 50%;
  background: var(--r-on-surface);
  opacity: 0;
}
.mini:hover .mini__seek::-webkit-slider-thumb, .mini__seek:focus-visible::-webkit-slider-thumb { opacity: 1; }
`;
