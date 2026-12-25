import { test, expect, type Page } from '@playwright/test';
import { injectMockAuth } from './auth.setup';

// The AI DJ keeps the music going when its queue ran out before a refill got
// through, and leaves the player alone when the listener stopped it. Uses the
// browser's own audio element, so "ended" is the real thing.

const PLAYLIST_ID = 'dj-continues-playlist';
const TRACK_SECONDS = 1;

/** A silent mono WAV. */
function silence(seconds: number): Buffer {
  const rate = 8000;
  const data = Buffer.alloc(rate * seconds * 2);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + data.length, 4); header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36); header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

const pick = (id: string, title: string) => ({
  id, title, artist: 'Test Artist', releaseId: 'test-release', createdAt: '2026-11-01T00:00:00.000Z',
  release: { id: 'test-release', title: 'Test Album', primaryArtist: 'Test Artist' }, stems: [],
});

async function playDjSet(page: Page) {
  const dj = { online: false, requests: 0 };
  await injectMockAuth(page);
  await page.addInitScript(() => {
    sessionStorage.setItem('resonate.aiDjSet', JSON.stringify({ sessionId: 's-1', preferences: {}, trackIds: ['t1'] }));
  });
  const track = {
    id: 't1', title: 'First song', artist: 'Test Artist', album: 'Test Album', duration: TRACK_SECONDS,
    streamPath: '/catalog/tracks/t1/stream', artworkPath: null, catalogTrackId: 't1', releaseId: 'test-release', playable: true,
  };
  await page.route('**/analytics/**', (route) => route.fulfill({ json: { productAnalytics: false, decided: true, needsDecision: false } }));
  await page.route(`**/playlists/public/${PLAYLIST_ID}`, (route) => route.fulfill({ json: {
    id: PLAYLIST_ID, name: 'DJ set', visibility: 'public', ownerUserId: 'someone-else', ownerDisplayName: 'Curator',
    isOwner: false, isSaved: false, trackCount: 1, playableTrackCount: 1, privateTrackCount: 0, tracks: [track],
    createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
  } }));
  await page.route('**/stream**', (route) => route.fulfill({ contentType: 'audio/wav', body: silence(TRACK_SECONDS) }));
  await page.route('**/catalog/tracks/t2', (route) => route.fulfill({ json: pick('t2', 'Second song') }));
  await page.route('**/sessions/agent/next', (route) => {
    dj.requests += 1;
    return dj.online
      ? route.fulfill({ json: { status: 'ok', track: { id: 't2', title: 'Second song', artistId: 'a' } } })
      : route.abort('internetdisconnected');
  });
  await page.goto(`/playlist/${PLAYLIST_ID}`);
  await page.locator('.collection-play-btn').click();
  await expect.poll(() => dj.requests).toBeGreaterThan(0);
  return dj;
}

const player = (page: Page) => page.locator('.app-player');
const reconnect = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('online')));

test('plays the new picks by itself when the music ended before they arrived', async ({ page }) => {
  const dj = await playDjSet(page);
  // The only track is over and the DJ is still unreachable.
  await expect(player(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible({ timeout: 10000 });

  dj.online = true;
  await reconnect(page);
  await expect(player(page).getByText('Second song').first()).toBeVisible({ timeout: 10000 });
  await expect(page.locator('body')).not.toContainText("Couldn't reach the DJ");
});

test('does not start music again after the listener stopped it', async ({ page }) => {
  const dj = await playDjSet(page);
  await expect(player(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible({ timeout: 10000 });
  // Dragging back into the finished track is the listener taking over.
  await player(page).locator('input[type="range"]').first().fill('10');

  dj.online = true;
  const before = dj.requests;
  await reconnect(page);
  await expect.poll(() => dj.requests).toBeGreaterThan(before);
  await page.waitForTimeout(1500);
  await expect(player(page).getByText('First song').first()).toBeVisible();
  await expect(player(page).getByText('Second song')).toHaveCount(0);
});
