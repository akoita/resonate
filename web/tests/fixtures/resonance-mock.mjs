/**
 * Invented Resonance data (/listening/recap and /listening/recap/artist) for
 * the User Guide screenshot and visual checks. Every artist, track and number
 * here is made up.
 */

const SLOT_MS = 15 * 60_000;
const DAY_MS = 86_400_000;

const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

const ARTISTS = [
  ["Nova Line", 212, 802, 9],
  ["Kora Waves", 141, 515, 6],
  ["The Night Orchard", 96, 351, 5],
  ["Mara Sol", 71, 262, 4],
  ["Okonkwo", 54, 199, 3],
  ["Lumen Avenue", 33, 120, 2],
];

const TRACKS = [
  ["Golden Hour", "Nova Line", 61],
  ["Low Tide", "Kora Waves", 48],
  ["Night Signals", "Nova Line", 39],
  ["Glass Harbour", "The Night Orchard", 33],
  ["Blue Hour", "Mara Sol", 28],
  ["Signal Fire", "Okonkwo", 22],
];

/** A year of evenings: busier in spring and autumn, a quiet August. */
function activity(year, now) {
  const monthWeight = [0.6, 0.7, 1.1, 1.2, 1.0, 0.8, 0.7, 0.3, 1.0, 1.3, 1.4, 0.9];
  const slots = [];
  const end = Math.min(now.getTime(), Date.UTC(year + 1, 0, 1));
  for (let at = Date.UTC(year, 0, 1); at < end; at += DAY_MS) {
    const day = new Date(at);
    const index = Math.floor((at - Date.UTC(year, 0, 1)) / DAY_MS);
    if (index % 6 === 4) continue;
    const plays = Math.max(1, Math.round(5 * monthWeight[day.getUTCMonth()] + (index % 3)));
    const hour = index % 5 === 0 ? 8 : 19;
    slots.push([Math.floor((at + hour * 3_600_000) / SLOT_MS), plays, plays * 210]);
  }
  return slots;
}

export function yearRecapMock(year = new Date().getFullYear(), now = new Date()) {
  const slots = activity(year, now);
  const plays = slots.reduce((sum, [, count]) => sum + count, 0);
  const minutes = Math.round(slots.reduce((sum, [, , seconds]) => sum + seconds, 0) / 60);
  const artistMinutes = ARTISTS.reduce((sum, [, , m]) => sum + m, 0);
  return {
    schemaVersion: "year-recap/v1",
    year,
    years: [year, year - 1],
    from: new Date(Date.UTC(year, 0, 1)).toISOString(),
    to: new Date(Math.min(now.getTime(), Date.UTC(year + 1, 0, 1))).toISOString(),
    recording: true,
    truncated: false,
    hasArtistProfile: false,
    listening: {
      plays,
      minutes,
      tracks: 164,
      artists: 38,
      newArtists: 23,
      playedThroughRate: 0.74,
      saves: 41,
      activity: slots,
      topArtists: ARTISTS.map(([name, artistPlays, artistMinutes2, tracks]) => ({
        artistId: `guide-artist-${slug(name)}`,
        name,
        plays: artistPlays,
        minutes: Math.round((artistMinutes2 / artistMinutes) * minutes * 0.62),
        tracks,
        releaseId: `guide-release-${slug(name)}`,
        artworkUrl: null,
        hasUploadedArtwork: false,
        artworkRevision: 1,
        share: Math.round((artistMinutes2 / artistMinutes) * 0.62 * 1000) / 1000,
      })),
      topTracks: TRACKS.map(([title, artistName, trackPlays]) => ({
        trackId: `guide-track-${slug(title)}`,
        title,
        artistId: `guide-artist-${slug(artistName)}`,
        artistName,
        releaseId: `guide-release-${slug(artistName)}`,
        releaseTitle: "First Light",
        artworkUrl: null,
        hasUploadedArtwork: false,
        artworkRevision: 1,
        plays: trackPlays,
        minutes: trackPlays * 3,
        available: true,
      })),
      genres: [
        { name: "Afrobeats", plays: 410, share: 0.34 },
        { name: "Neo soul", plays: 290, share: 0.24 },
        { name: "Deep house", plays: 180, share: 0.15 },
      ],
      moods: [
        { name: "Warm", plays: 520, share: 0.43 },
        { name: "Uplifting", plays: 380, share: 0.31 },
        { name: "Dreamy", plays: 260, share: 0.21 },
      ],
      moments: { morning: Math.round(plays * 0.2), afternoon: Math.round(plays * 0.12), evening: Math.round(plays * 0.58), night: Math.round(plays * 0.1) },
    },
    firstPlay: {
      trackId: "guide-track-golden-hour",
      title: "Golden Hour",
      artistName: "Nova Line",
      releaseId: "guide-release-nova-line",
      playedAt: new Date(Date.UTC(year, 0, 2, 9, 14)).toISOString(),
    },
    soundtrack: {
      trackId: "guide-track-golden-hour",
      title: "Golden Hour",
      artistName: "Nova Line",
      releaseId: "guide-release-nova-line",
      artworkUrl: null,
      hasUploadedArtwork: false,
      artworkRevision: 1,
      stems: [
        { id: "guide-stem-drums", type: "drums" },
        { id: "guide-stem-bass", type: "bass" },
        { id: "guide-stem-other", type: "other" },
        { id: "guide-stem-vocals", type: "vocals" },
      ],
    },
    support: { followed: 7, followedArtists: ["Nova Line", "Kora Waves", "Mara Sol"], stemsBought: 3, stemArtists: 2, showsBacked: 1 },
    making: { remixesStarted: 4, remixesPublished: 1, remixedArtists: ["Nova Line", "Okonkwo"] },
    earlyEar: {
      releases: 5,
      picks: ["Paper Lanterns", "Sabi Drift", "Lumen Avenue"].map((name) => ({
        releaseId: `guide-release-${slug(name)}`,
        releaseTitle: `${name.split(" ")[0]} EP`,
        artistName: name,
        artworkUrl: null,
        hasUploadedArtwork: false,
        artworkRevision: 1,
      })),
    },
    dj: { sessions: 12, plays: 187 },
  };
}

/** A listener with nothing played this year. */
export function emptyYearRecapMock(year = new Date().getFullYear(), now = new Date(), recording = true) {
  const full = yearRecapMock(year, now);
  return {
    ...full,
    recording,
    listening: {
      ...full.listening,
      plays: 0, minutes: 0, tracks: 0, artists: 0, newArtists: 0, playedThroughRate: null, saves: 0,
      activity: [], topArtists: [], topTracks: [], genres: [], moods: [],
      moments: { morning: 0, afternoon: 0, evening: 0, night: 0 },
    },
    firstPlay: null,
    soundtrack: null,
    support: { followed: 0, followedArtists: [], stemsBought: 0, stemArtists: 0, showsBacked: 0 },
    making: { remixesStarted: 0, remixesPublished: 0, remixedArtists: [] },
    earlyEar: { releases: 0, picks: [] },
    dj: { sessions: 0, plays: 0 },
  };
}

export function artistYearRecapMock(year = new Date().getFullYear(), now = new Date()) {
  return {
    schemaVersion: "artist-year-recap/v1",
    year,
    years: [year, year - 1],
    from: new Date(Date.UTC(year, 0, 1)).toISOString(),
    to: new Date(Math.min(now.getTime(), Date.UTC(year + 1, 0, 1))).toISOString(),
    truncated: false,
    artist: { id: "guide-artist-nova-line", name: "Nova Line", imageUrl: null },
    artists: [{ id: "guide-artist-nova-line", name: "Nova Line" }],
    plays: 4820,
    minutes: 16100,
    listeners: 612,
    playedThroughRate: 0.71,
    saves: 388,
    topTracks: TRACKS.filter(([, artist]) => artist === "Nova Line").concat([["After the Rain", "Nova Line", 0], ["Paper Moons", "Nova Line", 0]]).map(([title], index) => ({
      trackId: `guide-track-${slug(title)}`,
      title,
      releaseId: "guide-release-nova-line",
      releaseTitle: "First Light",
      artworkUrl: null,
      hasUploadedArtwork: false,
      artworkRevision: 1,
      plays: [1840, 1210, 760, 540][index] ?? 300,
      listeners: [402, 288, 190, 141][index] ?? 80,
    })),
    moments: { morning: 820, afternoon: 610, evening: 2610, night: 780 },
    releases: 2,
    followers: { gained: 143, total: 171 },
    stemsSold: 27,
    remixes: { started: 19, published: 6 },
    firstListeners: 58,
  };
}
