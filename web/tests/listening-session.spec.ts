import { test, expect, type Page } from '@playwright/test';
import { injectMockAuth } from './auth.setup';

// The player hydrates its queue from IndexedDB after load, so anything asserted
// straight after a reload races that hydration. On a loaded CI runner the
// default 5s expect timeout is not enough, which blocked two release runs
// before the assertions below were made explicit (#1745).
const HYDRATION_TIMEOUT = 15000;

// localforage is injected per page load; a reload drops the script tag, so
// re-inject before reading persisted state again.
async function injectQueueStorage(page: Page) {
  await page.addScriptTag({ path: require.resolve('localforage/dist/localforage.js') });
}

// Queue mutations are persisted asynchronously. Reloading before the write
// lands silently resurrects the pre-mutation queue, so wait for the stored
// state to catch up rather than for a wall-clock delay.
async function waitForPersistedQueueLength(page: Page, length: number) {
  await injectQueueStorage(page);
  await expect.poll(() => page.evaluate(async () => {
    const storage = (window as unknown as { localforage: { createInstance(options: object): { getItem(key: string): Promise<unknown> } } }).localforage.createInstance({ name: 'resonate', storeName: 'player' });
    const state = await storage.getItem('current_state') as { queue?: unknown[] } | null;
    return state?.queue?.length ?? 0;
  }), { timeout: 10000 }).toBe(length);
}

/** The player bar: the one home for play, progress and volume while a session runs. */
function playerBar(page: Page) {
  return page.locator('.app-player');
}

async function seedPlayer(page: Page, source = false, local = false) {
  await injectMockAuth(page);
  await page.addInitScript(() => {
    const testWindow = window as unknown as { sessionAudio: HTMLAudioElement };
    window.Audio = function () {
      const audio = document.createElement('audio');
      let time = 0; let paused = true; let source = "";
      Object.defineProperties(audio, {
        src: { get: () => source, set: (value: string) => { source = value; } },
        duration: { get: () => 30 }, paused: { get: () => paused },
        currentTime: { get: () => time, set: (value: number) => { time = value; queueMicrotask(() => audio.dispatchEvent(new Event('seeked'))); } },
      });
      audio.play = async () => { paused = false; audio.dispatchEvent(new Event('loadedmetadata')); audio.dispatchEvent(new Event('play')); };
      audio.pause = () => { paused = true; audio.dispatchEvent(new Event('pause')); };
      audio.load = () => { time = 0; audio.dispatchEvent(new Event('loadedmetadata')); };
      testWindow.sessionAudio = audio;
      return audio;
    } as unknown as typeof Audio;
  });
  // #1772 gated client telemetry behind a recorded consent decision, and the
  // browser fails closed: until it knows the answer it sends nothing. This
  // catch-all also matches GET /analytics/consent, so without an explicit
  // decision the player emits no events at all and the assertions below see an
  // empty list. Grant it — these tests are about player events, not about the
  // consent gate, which has its own coverage.
  await page.route('**/analytics/**', route => {
    if (route.request().url().includes('/analytics/consent')) {
      return route.fulfill({
        json: {
          productAnalytics: true,
          decided: true,
          needsDecision: false,
          policyVersion: 'analytics-consent:test',
          currentPolicyVersion: 'analytics-consent:test',
        },
      });
    }
    return route.fulfill({ json: { status: 'ok', eventId: 'test-event', ingested: 1 } });
  });
  await page.route('**/playlists/folders', route => route.fulfill({ json: [] }));
  await page.goto('/player');
  // While the page streams in, a hidden second copy of the console sits outside
  // <main> until React moves it into place; look at the visible one.
  await expect(page.locator("#player-console .studio-label").getByText("Up next", { exact: true }).filter({ visible: true })).toBeVisible();
  await injectQueueStorage(page);
  // The page is server-rendered inline (#2290), so the "Queue" label is visible
  // before the player has hydrated. The player writes its (empty) state once it
  // has hydrated; seeding before that write lets it overwrite the seeded queue.
  // Wait for that first write so the seed below is the last one.
  await expect.poll(() => page.evaluate(async () => {
    const storage = (window as unknown as { localforage: { createInstance(options: object): { getItem(key: string): Promise<unknown> } } }).localforage.createInstance({ name: 'resonate', storeName: 'player' });
    return (await storage.getItem('current_state')) !== null;
  }), { timeout: HYDRATION_TIMEOUT }).toBe(true);
  await page.evaluate(async options => {
    const queue = ['a', 'b', 'c'].map(id => ({ id, catalogTrackId: id, title: `Test ${id}`, artist: 'Test Artist', album: null, albumArtist: null, genre: null, year: null, duration: 30, createdAt: '', source: 'remote', remoteUrl: `${location.origin}/test-${id}.wav` }));
    if (options.local) Object.assign(queue[2], { catalogTrackId: null, source: 'local', blobKey: 'local-file' });
    const storage = (window as unknown as { localforage: { createInstance(options: object): { setItem(key: string, value: unknown): Promise<unknown> } } }).localforage.createInstance({ name: 'resonate', storeName: 'player' });
    await storage.setItem('current_state', { queue, currentIndex: 0, volume: .5, shuffle: false, repeatMode: 'none', queueSource: options.source ? { playlistId: 'source-playlist', trackIds: ['a','b','c'] } : null });
  }, { source, local });
  await page.reload();
  await expect(page.getByRole('main').getByText('Test a', { exact: true }).first()).toBeVisible({ timeout: HYDRATION_TIMEOUT });
  await playerBar(page).getByRole('button', { name: 'Play', exact: true }).click();
}
async function endTrack(page: Page) {
  await page.evaluate(() => { const audio = (window as unknown as { sessionAudio: HTMLAudioElement }).sessionAudio; audio.currentTime = 30; });
  await page.evaluate(() => (window as unknown as { sessionAudio: HTMLAudioElement }).sessionAudio.dispatchEvent(new Event('ended')));
}

test('queue snapshot saves once in manifest order and preserves active playback', async ({ page }) => {
  await seedPlayer(page);
  const requests: unknown[] = [];
  await page.route('**/playlists', async route => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: [] });
    requests.push(route.request().postDataJSON());
    await route.fulfill({ json: { id: 'saved-playlist', name: 'Saved queue', trackIds: ['a','b','c'], createdAt: '', updatedAt: '' } });
  });
  await page.getByRole('button', { name: 'Save queue as playlist' }).click();
  const dialog = page.getByRole('dialog', { name: 'Save queue as playlist' });
  await dialog.getByLabel('Name', { exact: true }).fill('Saved queue');
  await dialog.getByRole('button', { name: 'Create playlist' }).dblclick();
  await expect(page.getByRole('link', { name: 'Open playlist' })).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({ trackIds: ['a','b','c'], queueContext: { origin: 'player_queue', sourceKind: 'ad_hoc', queueCount: 3 } });
  await expect(playerBar(page).getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
});

test('source provenance survives reload and queue removal makes a new snapshot eligible', async ({ page }) => {
  await seedPlayer(page, true);
  await expect(page.getByRole('link', { name: 'View playlist' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save queue as playlist' })).toHaveCount(0);
  await page.getByRole('button', { name: /Remove Test c/ }).click();
  await expect(page.getByRole('button', { name: 'Save queue as playlist' })).toBeVisible();
  await waitForPersistedQueueLength(page, 2);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Save queue as playlist' })).toBeVisible({ timeout: HYDRATION_TIMEOUT });
});

test('clear queue keeps the playing track, and undo restores the list and its source', async ({ page }) => {
  await seedPlayer(page, true);
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Clear queue' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Cleared 2 tracks from the queue.' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Remove Test b/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Remove Test a/ })).toBeVisible();
  await expect(playerBar(page).getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Clear queue' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('button', { name: /Remove Test c/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View playlist' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0);
  await expect(playerBar(page).getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  // Undo lives with the page; the cleared queue is what persists.
  await main.getByRole('button', { name: 'Clear queue' }).click();
  await waitForPersistedQueueLength(page, 1);
  await page.reload();
  await expect(page.getByRole('button', { name: /Remove Test a/ })).toBeVisible({ timeout: HYDRATION_TIMEOUT });
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0);
});

test('passage loop holds finite counts, then natural ends consume exact additional repeats', async ({ page }) => {
  await seedPlayer(page);
  const events: string[] = [];
  await page.route('**/analytics/product/event', async route => {
    events.push(route.request().postDataJSON().eventName);
    await route.fulfill({ json: { status: 'ok', ingested: 1 } });
  });
  const controls = page.getByRole('main').locator('.listening-controls').filter({ has: page.locator('summary') });
  await controls.locator('summary').click();
  await controls.getByLabel('A (seconds)', { exact: true }).fill('5');
  await controls.getByLabel('B (seconds)', { exact: true }).fill('10');
  await controls.getByRole('button', { name: 'Loop passage', exact: true }).click();
  await controls.getByLabel('Additional repeats').fill('1');
  await controls.getByRole('button', { name: 'Set repeats', exact: true }).click();
  await page.evaluate(() => { const a = (window as unknown as { sessionAudio: HTMLAudioElement }).sessionAudio; a.currentTime = 11; });
  await page.evaluate(() => (window as unknown as { sessionAudio: HTMLAudioElement }).sessionAudio.dispatchEvent(new Event('timeupdate')));
  expect(await page.evaluate(() => (window as unknown as { sessionAudio: HTMLAudioElement }).sessionAudio.currentTime)).toBe(5);
  await expect(controls.getByText(/1 remaining/)).toBeVisible();
  if (process.env.CAPTURE_LISTENING_HELP === 'true') {
    await page.setViewportSize({ width: 1440, height: 1320 });
    await controls.scrollIntoViewIfNeeded();
    // Show the console from its own top so the help image keeps the queue heading and save action.
    await page.getByRole('main').locator('aside.player-floating-console').evaluate(el => { el.scrollTop = 0; });
    await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
    await page.screenshot({ path: 'public/help/screenshots/player-listening-controls.png', animations: 'disabled' });
  }
  await controls.getByRole('button', { name: 'Clear passage' }).click();
  await endTrack(page);
  await expect(controls.getByText(/0 remaining/)).toBeVisible();
  await endTrack(page);
  await expect(page.getByRole('main').getByText('Test b', { exact: true }).first()).toBeVisible();
  await expect(controls.getByText(/remaining/)).toHaveCount(0);
  await expect.poll(() => events.filter(name => name.startsWith('player.'))).toEqual([
    'player.segment_loop_enabled', 'player.repeat_count_set', 'player.segment_loop_disabled',
  ]);
});

test('finite queue repeats finish after the last full pass on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedPlayer(page);
  const controls = page.getByRole('main').locator('details.listening-controls');
  await controls.locator('summary').click();
  await controls.getByLabel('Repeat target').selectOption('queue');
  await controls.getByRole('button', { name: 'Set repeats', exact: true }).click();
  for (const expected of ['b', 'c', 'a', 'b', 'c']) {
    await endTrack(page);
    await expect(page.getByRole('main').getByText(`Test ${expected}`, { exact: true }).first()).toBeVisible();
  }
  await endTrack(page);
  await expect(playerBar(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(controls.getByText(/remaining/)).toHaveCount(0);
});

test('a failed save leaves the dialog and queue available for retry', async ({ page }) => {
  await seedPlayer(page);
  await page.route('**/playlists', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 400, json: { message: 'Some tracks are no longer available', invalidTrackIds: ['b'] } }) : route.fulfill({ json: [] }));
  await page.getByRole('button', { name: 'Save queue as playlist' }).click();
  const dialog = page.getByRole('dialog', { name: 'Save queue as playlist' });
  await dialog.getByLabel('Name', { exact: true }).fill('Retry queue');
  await dialog.getByRole('button', { name: 'Create playlist' }).click();
  await expect(dialog.getByRole('alert')).toContainText('no longer available');
  await expect(dialog.getByText('Test b', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Create playlist' })).toBeDisabled();
  await dialog.getByLabel('Save without these tracks').check();
  await expect(dialog.getByRole('button', { name: 'Create playlist' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('main').getByText('Test a', { exact: true }).first()).toBeVisible();
});


test('omitting a local-only track requires explicit confirmation', async ({ page }) => {
  await seedPlayer(page, false, true);
  await page.getByRole('button', { name: 'Save queue as playlist' }).click();
  const dialog = page.getByRole('dialog', { name: 'Save queue as playlist' });
  await dialog.getByLabel('Name', { exact: true }).fill('Supported tracks');
  await expect(dialog.getByText('Test c', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Create playlist' })).toBeDisabled();
  await dialog.getByLabel('Save without these tracks').check();
  await expect(dialog.getByRole('button', { name: 'Create playlist' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('finite plans survive navigation and seeking but track selection cancels them', async ({ page }) => {
  await seedPlayer(page);
  const controls = page.getByRole('main').locator('details.listening-controls');
  await controls.locator('summary').click();
  // The field starts at 1; the stepper takes it to 2, and − is disabled again back at 1.
  await expect(controls.getByRole('button', { name: 'Decrease repeat count' })).toBeDisabled();
  await controls.getByRole('button', { name: 'Increase repeat count' }).click();
  await expect(controls.getByLabel('Additional repeats')).toHaveValue('2');
  await controls.getByRole('button', { name: 'Set repeats', exact: true }).click();
  await playerBar(page).getByRole('slider', { name: 'Playback position' }).fill('50');
  await expect(controls.getByText(/2 remaining/)).toBeVisible();
  await page.getByRole('link', { name: 'User Guide', exact: true }).first().click();
  await page.getByRole('link', { name: 'Player', exact: true }).first().click();
  await expect(controls.locator('summary')).toContainText('2 repeats left');
  await playerBar(page).getByRole('button', { name: 'Next track', exact: true }).click();
  await expect(page.getByRole('main').getByText('Test b', { exact: true }).first()).toBeVisible();
  await expect(controls.locator('summary')).not.toContainText('repeats left');
});

test('queue rows multi-select with mouse and keyboard, and act on the whole selection', async ({ page }) => {
  await seedPlayer(page);
  const list = page.getByRole('listbox', { name: /Playback queue/ });
  const row = (title: string) => list.getByRole('option', { name: new RegExp(`^${title} `) });
  const bar = page.getByRole('toolbar', { name: /selected track/ });

  // A plain click still plays; Shift+click selects the range from it.
  await row('Test a').click();
  await row('Test c').click({ modifiers: ['Shift'] });
  await expect(bar).toHaveAccessibleName('3 selected tracks');
  await expect(list.getByRole('option', { selected: true })).toHaveCount(3);

  // Ctrl/Cmd+click toggles one row out; Esc clears.
  await row('Test b').click({ modifiers: ['ControlOrMeta'] });
  await expect(list.getByRole('option', { selected: true })).toHaveCount(2);
  await list.press('Escape');
  await expect(bar).toHaveCount(0);

  // Keyboard: Ctrl/Cmd+A selects all; Shift+↑ from the last row picks two.
  await list.press('ControlOrMeta+a');
  await expect(bar).toHaveAccessibleName('3 selected tracks');
  await list.press('End');
  await list.press('Shift+ArrowUp');
  await expect(bar).toHaveAccessibleName('2 selected tracks');

  // Remove acts on the whole selection.
  await bar.getByRole('button', { name: 'Remove from Queue' }).click();
  await expect(list.getByRole('option')).toHaveCount(1);
  await expect(row('Test a')).toBeVisible();
  await waitForPersistedQueueLength(page, 1);
});

test('phone player bar keeps every control inside the bar and the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedPlayer(page);
  await page.goto('/library');
  const bar = page.locator('.app-player');
  await expect(bar).toBeVisible({ timeout: HYDRATION_TIMEOUT });
  const queueButton = bar.getByRole('button', { name: /Queue, track 1 of 3/ });
  await expect(queueButton).toBeVisible();
  // Shuffle, repeat and Loop and repeat move to the Session sheet on phones.
  await expect(bar.getByRole('button', { name: /shuffle/i })).toBeHidden();
  await expect(bar.locator('.player-listening-menu')).toBeHidden();
  const barBox = (await bar.boundingBox())!;
  for (const control of [queueButton, bar.getByRole('button', { name: 'Next track' }), bar.getByRole('button', { name: /^(Play|Pause)$/ })]) {
    const box = (await control.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(barBox.x);
    expect(box.x + box.width).toBeLessThanOrEqual(Math.min(barBox.x + barBox.width, 390) + 0.5);
    expect(box.y).toBeGreaterThanOrEqual(barBox.y);
  }
  await queueButton.click();
  const sheet = page.locator('.session-sheet__panel');
  await expect(sheet.getByRole('button', { name: 'Shuffle off' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Shuffle off' }).click();
  await expect(sheet.getByRole('button', { name: 'Shuffle on' })).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet.locator('details.listening-controls')).toBeVisible();
});

test('folding the queue panel moves the session into the player bar, and the bar brings it back', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 860 });
  await seedPlayer(page);
  await page.goto('/library');
  const bar = playerBar(page);
  const dock = page.locator('#session-dock');
  const queueChip = bar.getByRole('button', { name: /Queue, track 1 of 3/ });
  await expect(dock).toBeVisible({ timeout: HYDRATION_TIMEOUT });
  await expect(queueChip).toHaveAttribute('aria-pressed', 'true');
  // The open dock carries Loop and Repeat, so the bar does not repeat it.
  await expect(bar.locator('.lc-bar-button')).toHaveCount(0);

  // Fold: nothing is left floating over the page.
  await queueChip.click();
  await expect(dock).toHaveCount(0);
  await expect(queueChip).toHaveAttribute('aria-pressed', 'false');

  // Loop and Repeat opens above the bar, inside the screen, and closes on Escape and on a click elsewhere.
  const loopButton = bar.locator('.lc-bar-button');
  const panel = bar.locator('.listening-controls--bar > .lc-body');
  await loopButton.click();
  await expect(panel).toBeVisible();
  const barBox = (await bar.boundingBox())!;
  const panelBox = (await panel.boundingBox())!;
  expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(barBox.y - 8);
  expect(panelBox.x).toBeGreaterThanOrEqual(0);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await loopButton.click();
  await expect(panel).toBeVisible();
  await page.mouse.click(400, 300);
  await expect(panel).toBeHidden();

  // The choice is kept on this device, and the chip opens the dock again.
  await page.reload();
  await expect(queueChip).toHaveAttribute('aria-pressed', 'false', { timeout: HYDRATION_TIMEOUT });
  await expect(dock).toHaveCount(0);
  await queueChip.click();
  await expect(dock).toBeVisible();
});
