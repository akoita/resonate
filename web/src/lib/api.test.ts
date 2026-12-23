/**
 * Frontend API client unit tests — Issue #362
 *
 * Tests the core apiRequest function and key API wrappers.
 * These tests mock `fetch` globally and verify:
 * - Correct URL construction
 * - Authorization header injection
 * - Error handling (HTTP errors, JSON parse failures)
 * - 204 No Content handling
 * - FormData Content-Type passthrough
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// We need to mock fetch before importing the module
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

// Mock process.env
vi.stubGlobal('process', {
  ...process,
  env: {
    ...process.env,
    NEXT_PUBLIC_API_URL: 'http://test-api:3000',
  },
});

// Dynamic import so env vars are picked up
const api = await import('./api');

describe('API Client', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    vi.unstubAllGlobals();
    vi.stubGlobal('fetch', mockFetch);
  });

  describe('API_BASE', () => {
    it('uses NEXT_PUBLIC_API_URL from env', () => {
      expect(api.API_BASE).toBe('http://test-api:3000');
    });
  });

  describe('getReleaseArtworkUrl', () => {
    it('constructs correct artwork URL', () => {
      expect(api.getReleaseArtworkUrl('release-123')).toBe(
        'http://test-api:3000/catalog/releases/release-123/artwork',
      );
    });

    it('constructs owner-scoped artwork URL when requested', () => {
      expect(api.getReleaseArtworkUrl('release-123', { ownerScoped: true })).toBe(
        'http://test-api:3000/catalog/me/releases/release-123/artwork',
      );
    });

    it('uses a positive server revision for public and owner-scoped artwork', () => {
      expect(api.getReleaseArtworkUrl('release-123', { artworkRevision: 7 })).toBe(
        'http://test-api:3000/catalog/releases/release-123/artwork/v7',
      );
      expect(api.getReleaseArtworkUrl('release-123', { ownerScoped: true, artworkRevision: 7 })).toBe(
        'http://test-api:3000/catalog/me/releases/release-123/artwork/v7',
      );
    });

    it.each([0, -1, 1.5, null, undefined])('keeps the legacy path for invalid revision %s', (artworkRevision) => {
      expect(api.getReleaseArtworkUrl('release-123', { artworkRevision })).toBe(
        'http://test-api:3000/catalog/releases/release-123/artwork',
      );
    });
  });

  describe('getReleaseTrackStreamUrl', () => {
    it('constructs correct public track stream URL', () => {
      expect(api.getReleaseTrackStreamUrl('release-123', 'track-456')).toBe(
        'http://test-api:3000/catalog/releases/release-123/tracks/track-456/stream',
      );
    });

    it('constructs owner-scoped track stream URL when requested', () => {
      expect(
        api.getReleaseTrackStreamUrl('release-123', 'track-456', { ownerScoped: true }),
      ).toBe(
        'http://test-api:3000/catalog/me/releases/release-123/tracks/track-456/stream',
      );
    });
  });

  describe('replaceTrackAudio', () => {
    it.each(['song.mp3', 'song.WAV', 'song.flac', 'song.aif', 'song.aiff', 'song.m4a', 'song.aac', 'song.ogg'])(
      'accepts the supported audio extension %s within the size limit',
      (name) => {
        expect(api.getTrackAudioFileValidationError({
          name,
          size: api.TRACK_AUDIO_MAX_FILE_SIZE_BYTES,
        })).toBeNull();
      },
    );

    it('rejects unsupported extensions and files over 100 MiB before sending a request', async () => {
      expect(api.getTrackAudioFileValidationError({ name: 'song.mp4', size: 1 })).toContain('MP3, WAV, FLAC');
      expect(api.getTrackAudioFileValidationError({
        name: 'song.mp3',
        size: api.TRACK_AUDIO_MAX_FILE_SIZE_BYTES + 1,
      })).toBe('Audio files must be 100 MiB or smaller.');

      const invalidFile = new File([new Uint8Array([1])], 'song.mp4', { type: 'audio/mp4' });
      await expect(api.replaceTrackAudio('manager-token', 'release-1', 'track-2', invalidFile))
        .rejects.toThrow('Choose an MP3, WAV, FLAC');
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('sends one audio file to the authenticated release track endpoint as multipart form data', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 202,
        text: async () => JSON.stringify({
          releaseId: 'release 1',
          trackId: 'track/2',
          audioRevision: 'revision-3',
          status: 'processing',
        }),
      });
      const file = new File([new Uint8Array([1, 2, 3])], 'replacement.wav', { type: 'audio/wav' });

      const result = await api.replaceTrackAudio('manager-token', 'release 1', 'track/2', file);

      const [url, options] = mockFetch.mock.calls[0];
      expect(url).toBe(
        'http://test-api:3000/ingestion/releases/release%201/tracks/track%2F2/audio',
      );
      expect(options.method).toBe('POST');
      expect(options.headers.get('Authorization')).toBe('Bearer manager-token');
      expect(options.headers.has('Content-Type')).toBe(false);
      expect(options.body).toBeInstanceOf(FormData);
      const uploadedFile = (options.body as FormData).get('file') as File;
      expect(uploadedFile.name).toBe('replacement.wav');
      expect(uploadedFile.type).toBe('audio/wav');
      expect(result).toMatchObject({
        releaseId: 'release 1',
        trackId: 'track/2',
        audioRevision: 'revision-3',
        status: 'processing',
      });
    });
  });

  describe('getArtistAnalyticsDashboard', () => {
    it('fetches the artist dashboard from the authenticated analytics endpoint', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            summary: {
              artistId: 'artist-1',
              days: 30,
              totalPlays: 4,
              totalPayoutUsd: 1.25,
              payoutsByAsset: [],
            },
            tracks: [],
            topTracks: [],
            sessions: [],
            sources: [],
            protection: {
              totalDecisions: 1,
              releasesWithDecisions: 1,
              marketplaceReadyReleases: 1,
              restrictedReleases: 0,
              blockedReleases: 0,
              routes: [
                {
                  route: 'STANDARD_ESCROW',
                  decisions: 1,
                  releases: 1,
                  latestDecisionAt: '2026-05-22T10:00:00.000Z',
                },
              ],
            },
            playsOverTime: [],
            trackPerformance: [],
            export: {
              artistId: 'artist-1',
              days: 30,
              totalPlays: 4,
              totalPayoutUsd: 1.25,
              payoutsByAsset: [],
              generatedAt: '2026-05-22T12:00:00.000Z',
              source: 'bigquery',
              freshness: { asOf: null, lagSeconds: null },
            },
            meta: {
              source: 'bigquery',
              generatedAt: '2026-05-22T12:00:00.000Z',
              timeWindow: {
                from: '2026-04-22T12:00:00.000Z',
                to: '2026-05-22T12:00:00.000Z',
                days: 30,
              },
              freshness: { asOf: null, lagSeconds: null },
              isEmpty: false,
              cache: { hit: false, ttlSeconds: 60 },
            },
          }),
      });

      const result = await api.getArtistAnalyticsDashboard('artist-token', 'artist-1', 30);

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/analytics/artist/artist-1/v1?days=30');
      expect(opts.headers.get('Authorization')).toBe('Bearer artist-token');
      expect(opts.cache).toBe('no-store');
      expect(result.summary.totalPlays).toBe(4);
      expect(result.protection.marketplaceReadyReleases).toBe(1);
      expect(result.meta.source).toBe('bigquery');
    });
  });

  describe('artist settings', () => {
    it('fetches route-scoped artist settings with authentication', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            schemaVersion: 'artist-settings/v1',
            artistId: 'artist 1',
            remixConsent: 'allowed',
            updatedAt: '2026-06-11T19:30:00.000Z',
          }),
      });

      const result = await api.getArtistSettings('artist-token', 'artist 1');

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/artists/artist%201/settings');
      expect(opts.cache).toBe('no-store');
      expect(opts.headers.get('Authorization')).toBe('Bearer artist-token');
      expect(result.remixConsent).toBe('allowed');
    });

    it('updates remix consent without sending a trusted artist id in the body', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            schemaVersion: 'artist-settings/v1',
            artistId: 'artist 1',
            remixConsent: 'disabled',
            updatedAt: '2026-06-11T19:35:00.000Z',
          }),
      });

      await api.updateArtistSettings('artist-token', 'artist 1', { remixConsent: 'disabled' });

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/artists/artist%201/settings');
      expect(opts.method).toBe('PATCH');
      expect(opts.headers.get('Authorization')).toBe('Bearer artist-token');
      expect(opts.body).toBe(JSON.stringify({ remixConsent: 'disabled' }));
    });
  });

  describe('getAgentQualityDashboard', () => {
    it('fetches aggregate AI DJ quality metrics for operators', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            summary: {
              days: 30,
              sessionsStarted: 1,
              sessionsStopped: 1,
              intentSelections: 1,
              nextPickRequests: 2,
              acceptedPicks: 1,
              playbackCompletions: 1,
              firstPickSkips: 0,
              firstPickOutcomes: 1,
              saves: 1,
              playlistAdds: 0,
              purchases: 0,
              purchaseUsd: 0,
              averageSessionDurationMs: 120000,
              acceptanceRate: 0.5,
              firstPickSkipRate: 0,
              completionRate: 1,
              saveRate: 1,
              playlistAddRate: 0,
              purchaseRate: 0,
            },
            intentBreakdown: [],
            strategyBreakdown: [],
            tasteSourceBreakdown: [],
            versionBreakdown: [],
            qualityOverTime: [],
            privacy: {
              aggregation: 'event-level aggregate metrics only',
              excludes: ['actor ids'],
            },
            meta: {
              source: 'warehouse_export',
              generatedAt: '2026-05-27T12:00:00.000Z',
              timeWindow: {
                from: '2026-04-27T12:00:00.000Z',
                to: '2026-05-27T12:00:00.000Z',
                days: 30,
              },
              freshness: { asOf: null, lagSeconds: null },
              isEmpty: false,
              cache: { hit: false, ttlSeconds: 0 },
            },
          }),
      });

      const result = await api.getAgentQualityDashboard('operator-token', 30);

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/analytics/agent/quality?days=30');
      expect(opts.headers.get('Authorization')).toBe('Bearer operator-token');
      expect(opts.cache).toBe('no-store');
      expect(result.summary.acceptanceRate).toBe(0.5);
      expect(result.privacy.excludes).toContain('actor ids');
    });
  });

  describe('recordPlaybackCompleted', () => {
    it('posts playback completion to the narrow analytics endpoint', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 201,
        text: async () =>
          JSON.stringify({
            status: 'ok',
            eventId: 'evt_playback_1',
            ingested: 1,
          }),
      });

      const result = await api.recordPlaybackCompleted('listener-token', {
        trackId: 'track-1',
        artistId: 'artist-1',
        releaseId: 'release-1',
        sessionId: 'session-1',
        source: 'web_player',
        completionRatio: 0.8,
        durationMs: 30000,
      });

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/analytics/playback/completed');
      expect(opts.method).toBe('POST');
      expect(opts.headers.get('Authorization')).toBe('Bearer listener-token');
      expect(JSON.parse(opts.body)).toEqual({
        trackId: 'track-1',
        artistId: 'artist-1',
        releaseId: 'release-1',
        sessionId: 'session-1',
        source: 'web_player',
        completionRatio: 0.8,
        durationMs: 30000,
      });
      // The response is a union now (#1772): a 202 refusal is a valid answer,
      // so assert the recorded shape as a whole rather than reaching for a
      // field that only exists on one arm.
      expect(result).toEqual({ status: 'ok', eventId: 'evt_playback_1', ingested: 1 });
    });
  });

  describe('getArtistPublic', () => {
    const profile = (imageUrl: string | null) => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ id: 'artist-1', displayName: 'Artist', imageUrl }),
    });

    it('resolves an API-relative profile image against the API origin', async () => {
      mockFetch.mockResolvedValueOnce(profile('/shows/campaigns/c1/visuals/portrait'));
      const artist = await api.getArtistPublic('artist-1');
      expect(artist.imageUrl).toBe('http://test-api:3000/shows/campaigns/c1/visuals/portrait');
    });

    it('keeps absolute images and a missing image as-is', async () => {
      mockFetch.mockResolvedValueOnce(profile('https://cdn.example/a.jpg'));
      expect((await api.getArtistPublic('artist-1')).imageUrl).toBe('https://cdn.example/a.jpg');
      mockFetch.mockResolvedValueOnce(profile(null));
      expect((await api.getArtistPublic('artist-1')).imageUrl).toBeNull();
    });
  });

  describe('getPlayerTrackActions', () => {
    it('fetches player action availability with recommendation reasons', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            track: {
              id: 'track-1',
              title: 'Track',
              releaseId: 'release-1',
              releaseTitle: 'Release',
              artistId: 'artist-1',
              artistName: 'Artist',
              genre: 'Jazz',
              moods: [],
            },
            library: { saved: true, libraryTrackId: 'library-1' },
            actions: [],
          }),
      });

      await api.getPlayerTrackActions('track-1', {
        reasons: ['genre:jazz', 'agent_pick'],
      }, 'listener-token');

      const [url, init] = mockFetch.mock.calls[0];
      expect(url).toBe(
        'http://test-api:3000/catalog/tracks/track-1/actions?reason=genre%3Ajazz&reason=agent_pick',
      );
      expect(init.headers.get('Authorization')).toBe('Bearer listener-token');
    });
  });

  describe('recordPlaybackEvent', () => {
    it('posts playback lifecycle events to the analytics endpoint', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 201,
        text: async () =>
          JSON.stringify({
            status: 'ok',
            eventId: 'evt_playback_lifecycle_1',
            ingested: 1,
          }),
      });

      const result = await api.recordPlaybackEvent('listener-token', {
        action: 'heartbeat',
        trackId: 'track-1',
        artistId: 'artist-1',
        releaseId: 'release-1',
        sessionId: 'session-1',
        playbackInstanceId: 'instance-1',
        source: 'web_player',
        positionMs: 30000,
        durationMs: 120000,
        heartbeatIntervalMs: 30000,
        queueIndex: 1,
        queueLength: 4,
        repeatMode: 'all',
        shuffle: true,
        playlistId: 'playlist-1',
        localHourBucket: 'night',
        weekdayKind: 'weekend',
      });

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/analytics/playback/event');
      expect(opts.method).toBe('POST');
      expect(opts.headers.get('Authorization')).toBe('Bearer listener-token');
      expect(JSON.parse(opts.body)).toEqual({
        action: 'heartbeat',
        trackId: 'track-1',
        artistId: 'artist-1',
        releaseId: 'release-1',
        sessionId: 'session-1',
        playbackInstanceId: 'instance-1',
        source: 'web_player',
        positionMs: 30000,
        durationMs: 120000,
        heartbeatIntervalMs: 30000,
        queueIndex: 1,
        queueLength: 4,
        repeatMode: 'all',
        shuffle: true,
        playlistId: 'playlist-1',
        localHourBucket: 'night',
        weekdayKind: 'weekend',
      });
      expect(result).toEqual({ status: 'ok', eventId: 'evt_playback_lifecycle_1', ingested: 1 });
    });
  });

  describe('recordPlaybackCompleted', () => {
    it('posts bounded local context and playback provenance to the analytics endpoint', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 201,
        text: async () => JSON.stringify({ status: 'ok', eventId: 'evt_playback_completed_1', ingested: 1 }),
      });

      await api.recordPlaybackCompleted('listener-token', {
        trackId: 'track-1',
        sessionId: 'session-1',
        playbackInstanceId: 'instance-1',
        source: 'web_player',
        completionRatio: 1,
        durationMs: 120000,
        repeatMode: 'all',
        playlistId: 'playlist-1',
        localHourBucket: 'night',
        weekdayKind: 'weekend',
      });

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/analytics/playback/completed');
      expect(opts.method).toBe('POST');
      expect(opts.headers.get('Authorization')).toBe('Bearer listener-token');
      expect(JSON.parse(opts.body)).toEqual({
        trackId: 'track-1',
        sessionId: 'session-1',
        playbackInstanceId: 'instance-1',
        source: 'web_player',
        completionRatio: 1,
        durationMs: 120000,
        repeatMode: 'all',
        playlistId: 'playlist-1',
        localHourBucket: 'night',
        weekdayKind: 'weekend',
      });
    });
  });

  describe('playback intent API', () => {
    it('resolves playback intents without starting playback', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 201,
        text: async () =>
          JSON.stringify({
            ownerUserId: 'user-1',
            capabilityId: 'cap-1',
            outcome: 'queued',
            policy: {
              capabilityId: 'cap-1',
              scopes: ['playback.resolve'],
              allowedSources: ['resonate_catalog'],
              confirmationMode: 'queue_with_confirmation',
              paymentOrLicensingAllowed: false,
              requiresActiveDevice: true,
            },
            candidates: [],
            nextAllowedCommands: [],
            redaction: {
              privateLibrary: 'redacted',
              privateTaste: 'redacted',
              wallet: 'redacted',
              ownership: 'redacted',
            },
          }),
      });

      const result = await api.resolvePlaybackIntent('agent-token', {
        query: 'late night',
        constraints: { maxTracks: 4, explicit: false },
        initiator: 'external_agent',
      });

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/sessions/playback/resolve');
      expect(opts.method).toBe('POST');
      expect(opts.headers.get('Authorization')).toBe('Bearer agent-token');
      expect(JSON.parse(opts.body)).toEqual({
        query: 'late night',
        constraints: { maxTracks: 4, explicit: false },
        initiator: 'external_agent',
      });
      expect(result.redaction.privateTaste).toBe('redacted');
    });

    it('posts queue and play commands to owner-scoped playback endpoints', async () => {
      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          status: 201,
          text: async () => JSON.stringify({ commandId: 'cmd-1', outcome: 'queued' }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 201,
          text: async () => JSON.stringify({ commandId: 'cmd-2', outcome: 'confirmation_required' }),
        });

      await api.queuePlaybackIntent('agent-token', {
        trackIds: ['track-1'],
        deviceId: 'web-1',
        agentOriginated: true,
      });
      await api.playPlaybackIntent('agent-token', {
        trackIds: ['track-1'],
        deviceId: 'web-1',
        agentOriginated: true,
      });

      expect(mockFetch.mock.calls[0][0]).toBe('http://test-api:3000/sessions/playback/queue');
      expect(mockFetch.mock.calls[1][0]).toBe('http://test-api:3000/sessions/playback/play');
    });
  });

  describe('recordProductAnalyticsEvent', () => {
    it('posts app-wide product events to the analytics endpoint', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 201,
        text: async () =>
          JSON.stringify({
            status: 'ok',
            eventId: 'evt_product_1',
            ingested: 1,
          }),
      });

      const result = await api.recordProductAnalyticsEvent('artist-token', {
        eventName: 'artist.upload_step_completed',
        sessionId: 'session-1',
        subjectType: 'release',
        subjectId: 'release-1',
        clientEventId: 'client-event-1',
        payload: {
          step: 'stems',
          fileCount: 8,
        },
      });

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/analytics/product/event');
      expect(opts.method).toBe('POST');
      expect(opts.headers.get('Authorization')).toBe('Bearer artist-token');
      expect(JSON.parse(opts.body)).toEqual({
        eventName: 'artist.upload_step_completed',
        sessionId: 'session-1',
        subjectType: 'release',
        subjectId: 'release-1',
        clientEventId: 'client-event-1',
        payload: {
          step: 'stems',
          fileCount: 8,
        },
      });
      expect(result).toEqual({ status: 'ok', eventId: 'evt_product_1', ingested: 1 });
    });
  });

  describe('getAgentNextPick', () => {
    it('posts session intent preferences when starting an agent session', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ status: 'started', sessionId: 'session-1' }),
      });

      const result = await api.startAgentSession('listener-token', {
        preferences: {
          mood: 'Hype',
          energy: 'high',
          genres: ['Bass', 'Club', 'Trap'],
          licenseType: 'remix',
          sessionIntent: 'Hype',
          sessionIntentName: 'Pulse Raid',
          queueStyle: 'Fast cuts',
          source: 'agent_session_intent',
        },
      });

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/agents/config/session');
      expect(opts.method).toBe('POST');
      expect(opts.headers.get('Authorization')).toBe('Bearer listener-token');
      expect(JSON.parse(opts.body)).toEqual({
        preferences: {
          mood: 'Hype',
          energy: 'high',
          genres: ['Bass', 'Club', 'Trap'],
          licenseType: 'remix',
          sessionIntent: 'Hype',
          sessionIntentName: 'Pulse Raid',
          queueStyle: 'Fast cuts',
          source: 'agent_session_intent',
        },
      });
      expect(result.sessionId).toBe('session-1');
    });

    it('posts to the session runtime next-pick endpoint', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            status: 'ok',
            track: { id: 'track-1', title: 'Runtime Track', artistId: 'artist-1' },
            licenseType: 'remix',
            priceUsd: 5,
            runtimeStatus: 'approved',
            tracks: [{ trackId: 'track-1', licenseType: 'remix', priceUsd: 5 }],
          }),
      });

      const result = await api.getAgentNextPick(
        'listener-token',
        {
          sessionId: 'session-1',
          preferences: {
            genres: ['electronic'],
            licenseType: 'remix',
            sessionIntent: 'Hype',
            sessionIntentName: 'Pulse Raid',
            queueStyle: 'Fast cuts',
            source: 'agent_session_intent',
          },
        },
      );

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/sessions/agent/next');
      expect(opts.method).toBe('POST');
      expect(opts.headers.get('Authorization')).toBe('Bearer listener-token');
      expect(JSON.parse(opts.body)).toEqual({
        sessionId: 'session-1',
        preferences: {
          genres: ['electronic'],
          licenseType: 'remix',
          sessionIntent: 'Hype',
          sessionIntentName: 'Pulse Raid',
          queueStyle: 'Fast cuts',
          source: 'agent_session_intent',
        },
      });
      expect(result.status).toBe('ok');
      expect(result.track?.title).toBe('Runtime Track');
    });

    it('refreshes only My Mix local context at request time using coarse buckets', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 9, 4, 0, 1));
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ status: 'no_tracks' }),
      });

      try {
        await api.getAgentNextPick('listener-token', {
          sessionId: 'session-1',
          preferences: {
            source: 'agent_session_prompt',
            myMix: {
              context: 'evening:weekday',
              lanes: [{ id: 'lane-secret', boost: true }],
              additions: [{ genre: 'Dancehall' }],
            },
          },
        });
      } finally {
        vi.useRealTimers();
      }

      const [, options] = mockFetch.mock.calls[0];
      const body = JSON.parse(options.body);
      expect(body.preferences.myMix).toEqual({
        context: 'night:weekend',
        lanes: [{ id: 'lane-secret', boost: true }],
        additions: [{ genre: 'Dancehall' }],
      });
      expect(JSON.stringify(body)).not.toMatch(/timezone|UTC|2026|00:01/i);
    });

    it('remembers the pick variant for DJ attribution only on an ok pick (#2005)', async () => {
      const store = new Map<string, string>();
      vi.stubGlobal('window', {
        sessionStorage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => void store.set(key, value),
        },
      });
      try {
        const { getDjAttribution } = await import('./discoveryAttribution');
        mockFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              status: 'ok',
              track: { id: 'dj-track-1', title: 'Pick', artistId: 'artist-1' },
              rankerVariant: 'candidate',
              experimentKey: 'ranker_v2',
            }),
        });
        await api.getAgentNextPick('listener-token', { sessionId: 'session-1' });
        expect(getDjAttribution('dj-track-1')).toEqual({
          surface: 'dj',
          rankerVariant: 'candidate',
          experimentKey: 'ranker_v2',
        });

        mockFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ status: 'no_tracks', tracks: [], rankerVariant: 'candidate' }),
        });
        await api.getAgentNextPick('listener-token', { sessionId: 'session-1' });
        expect(store.get('resonate.dj.attribution')).not.toContain('no_tracks');
        expect(JSON.parse(store.get('resonate.dj.attribution') ?? '[]')).toHaveLength(1);
      } finally {
        delete (globalThis as { window?: unknown }).window;
      }
    });
  });

  describe('getSongRecommendations', () => {
    it('fetches personalized recommendations for a user', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            userId: 'user-1',
            preferences: { genres: ['Hip Hop'] },
            items: [
              {
                id: 'track-1',
                title: 'Cipher Loop',
                artistId: 'artist-1',
                releaseId: 'release-1',
                genre: 'Hip Hop',
                score: 55,
                reasons: ['genre:Hip Hop'],
              },
            ],
          }),
      });

      const result = await api.getSongRecommendations('user-1', 'listener-token', 4);

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/recommendations/user-1?limit=4');
      expect(opts.headers.get('Authorization')).toBe('Bearer listener-token');
      expect(result.items[0].title).toBe('Cipher Loop');
    });

    it('sends vibe preference overrides as recommendation query params', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            userId: 'user-1',
            preferences: { mood: 'Focus', energy: 'low', genres: ['Ambient', 'Electronic'] },
            items: [],
          }),
      });

      await api.getSongRecommendations('user-1', 'listener-token', 6, {
        mood: 'Focus',
        energy: 'low',
        genres: ['Ambient', 'Electronic'],
        allowExplicit: true,
      });

      const [url] = mockFetch.mock.calls[0];
      const parsed = new URL(url);
      expect(parsed.pathname).toBe('/recommendations/user-1');
      expect(parsed.searchParams.get('limit')).toBe('6');
      expect(parsed.searchParams.get('mood')).toBe('Focus');
      expect(parsed.searchParams.get('energy')).toBe('low');
      expect(parsed.searchParams.get('genres')).toBe('Ambient,Electronic');
      expect(parsed.searchParams.get('allowExplicit')).toBe('true');
    });
  });

  describe('taste memory controls', () => {
    it('fetches the authenticated listener taste memory', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            schemaVersion: 'listener-taste-memory/v1',
            settings: {
              socialMatchingEnabled: false,
              citySceneDiscoveryEnabled: false,
              agentPlaybackTrainingEnabled: true,
              recommendationExplanationPreference: 'balanced',
              resetAt: null,
            },
            summary: {
              favoredGenres: ['Ambient'],
              favoredMoods: [],
              favoredArtists: [],
              recentIntents: [],
              noveltyPattern: 'Balanced discovery',
              commercePreference: 'Listening first',
              explanationPreference: 'balanced',
            },
            controls: [],
            privacy: {
              socialMatching: 'disabled',
              citySceneDiscovery: 'disabled',
              agentPlaybackTraining: 'enabled',
              notes: [],
            },
          }),
      });

      const result = await api.getTasteMemory('listener-token');

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/recommendations/taste-memory');
      expect(opts.headers.get('Authorization')).toBe('Bearer listener-token');
      expect(result.summary.favoredGenres).toEqual(['Ambient']);
    });

    it('updates taste memory settings and manages signal controls', async () => {
      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ socialMatchingEnabled: true }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ id: 'control-1', signalType: 'genre', value: 'Techno', action: 'hidden' }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ status: 'restored' }),
        });

      await api.updateTasteMemorySettings('listener-token', { socialMatchingEnabled: true });
      await api.upsertTasteSignalControl('listener-token', {
        signalType: 'genre',
        value: 'Techno',
        action: 'hidden',
      });
      await api.removeTasteSignalControl('listener-token', 'control-1');

      expect(mockFetch.mock.calls[0][0]).toBe('http://test-api:3000/recommendations/taste-memory/settings');
      expect(mockFetch.mock.calls[0][1].method).toBe('PATCH');
      expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({ socialMatchingEnabled: true });
      expect(mockFetch.mock.calls[1][0]).toBe('http://test-api:3000/recommendations/taste-memory/signals');
      expect(mockFetch.mock.calls[1][1].method).toBe('POST');
      expect(mockFetch.mock.calls[2][0]).toBe('http://test-api:3000/recommendations/taste-memory/signals/control-1');
      expect(mockFetch.mock.calls[2][1].method).toBe('DELETE');
    });

    it('previews taste edits with only the text, then applies only the confirmed items', async () => {
      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          status: 201,
          text: async () => JSON.stringify({ items: [] }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 201,
          text: async () => JSON.stringify({ controls: [], edits: { appliedCount: 1, ignoredCount: 0 } }),
        });

      await api.previewTasteEdits('listener-token', 'less drill');
      const applied = await api.applyTasteEdits('listener-token', [
        { signalType: 'genre', value: 'Jazz', action: 'boosted' },
      ]);

      expect(mockFetch.mock.calls[0][0]).toBe('http://test-api:3000/recommendations/taste-memory/edits/preview');
      expect(mockFetch.mock.calls[0][1].method).toBe('POST');
      expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({ text: 'less drill' });
      expect(mockFetch.mock.calls[0][1].headers.get('Authorization')).toBe('Bearer listener-token');
      expect(mockFetch.mock.calls[1][0]).toBe('http://test-api:3000/recommendations/taste-memory/edits/apply');
      expect(JSON.parse(mockFetch.mock.calls[1][1].body)).toEqual({
        items: [{ signalType: 'genre', value: 'Jazz', action: 'boosted' }],
      });
      expect(applied.edits.appliedCount).toBe(1);
    });
  });

  describe('isGenerationStatusComplete', () => {
    it('accepts backend and legacy completion status values', () => {
      expect(api.isGenerationStatusComplete('completed')).toBe(true);
      expect(api.isGenerationStatusComplete('complete')).toBe(true);
      expect(api.isGenerationStatusComplete('generating')).toBe(false);
    });
  });

  describe('fetchNonce', () => {
    it('sends POST to /auth/nonce with address', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ nonce: 'abc-123' }),
      });

      const result = await api.fetchNonce('0xABC');

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/auth/nonce');
      expect(opts.method).toBe('POST');
      expect(JSON.parse(opts.body)).toEqual({ address: '0xABC' });
      expect(result).toEqual({ nonce: 'abc-123' });
    });
  });

  describe('verifySignature', () => {
    it('sends POST to /auth/verify with full payload', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ accessToken: 'jwt-token-123' }),
      });

      const result = await api.verifySignature({
        address: '0xABC',
        message: 'Sign in',
        signature: '0xDEAD',
      });

      expect(result).toEqual({ accessToken: 'jwt-token-123' });
    });
  });

  describe('apiRequest error handling', () => {
    it('throws on non-OK response', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        text: async () => 'Invalid token',
      });

      await expect(api.fetchNonce('0x1')).rejects.toThrow('API 401');
    });

    it('extracts readable messages from JSON error payloads', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 400,
        statusText: 'Bad Request',
        text: async () =>
          JSON.stringify({
            message: 'Gitcoin Passport is not configured.',
            error: 'Bad Request',
            statusCode: 400,
          }),
      });

      await expect(api.fetchNonce('0x1')).rejects.toThrow('API 400: Gitcoin Passport is not configured.');
    });

    it('handles 204 No Content gracefully', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 204,
        text: async () => '',
      });

      // deletePlaylistAPI returns void (204)
      const result = await api.deletePlaylistAPI('pl-1', 'token');
      expect(result).toBeNull();
    });

    it('handles empty response body gracefully', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => '',
      });

      const result = await api.fetchNonce('0x1');
      expect(result).toBeNull();
    });

    it('invalidates stored auth when a token-backed request receives 401', async () => {
      const removedKeys: string[] = [];
      const dispatchEvent = vi.fn();
      vi.stubGlobal('window', {
        dispatchEvent,
      });
      vi.stubGlobal('localStorage', {
        getItem: vi.fn(() => null),
        removeItem: vi.fn((key: string) => removedKeys.push(key)),
      });
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        text: async () => JSON.stringify({ message: 'Unauthorized', statusCode: 401 }),
      });

      await expect(api.fetchWallet('user-1', 'stale-token')).rejects.toThrow('API 401: Unauthorized');

      expect(removedKeys).toEqual([
        'resonate.token',
        'resonate.address',
        'resonate.smartAccountAddress',
        'resonate.privy.userId',
      ]);
      expect(dispatchEvent).toHaveBeenCalledTimes(1);
      expect(dispatchEvent.mock.calls[0][0].type).toBe('resonate:auth-invalidated');
    });

    it('keeps Playwright/local mock auth sessions when a mock token receives 401', async () => {
      const dispatchEvent = vi.fn();
      vi.stubGlobal('window', {
        dispatchEvent,
      });
      vi.stubGlobal('localStorage', {
        getItem: vi.fn((key: string) => key === 'resonate.mock_auth' ? 'true' : null),
        removeItem: vi.fn(),
      });
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        text: async () => JSON.stringify({ message: 'Unauthorized', statusCode: 401 }),
      });

      await expect(api.fetchWallet('test-user', 'mock-token')).rejects.toThrow('API 401: Unauthorized');

      expect(localStorage.removeItem).not.toHaveBeenCalled();
      expect(dispatchEvent).not.toHaveBeenCalled();
    });
  });

  describe('authorization header', () => {
    it('includes Bearer token when provided', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ id: 'wallet-1' }),
      });

      await api.fetchWallet('user-1', 'my-jwt-token');

      const [, opts] = mockFetch.mock.calls[0];
      const headers = opts.headers as Headers;
      expect(headers.get('Authorization')).toBe('Bearer my-jwt-token');
    });

    it('does not include Authorization header when no token', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify([]),
      });

      await api.listPublishedReleases();

      const [, opts] = mockFetch.mock.calls[0];
      const headers = opts.headers as Headers;
      expect(headers.get('Authorization')).toBeNull();
    });
  });

  describe('getRelease', () => {
    it('appends artworkUrl when artworkMimeType present', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 'rel-1',
            title: 'Test Release',
            artworkMimeType: 'image/png',
            artworkRevision: 4,
          }),
      });

      const release = await api.getRelease('rel-1');
      expect(release!.artworkUrl).toBe(
        'http://test-api:3000/catalog/releases/rel-1/artwork/v4',
      );
    });

    it('prefers the owner-scoped endpoint when a token is provided', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 'rel-owner',
            title: 'Restricted Release',
            artworkMimeType: 'image/png',
            artworkRevision: 3,
          }),
      });

      const release = await api.getRelease('rel-owner', 'jwt-token');

      expect(release!.artworkUrl).toBe(
        'http://test-api:3000/catalog/releases/rel-owner/artwork/v3',
      );
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch.mock.calls[0][0]).toBe(
        'http://test-api:3000/catalog/me/releases/rel-owner',
      );
    });

    it('falls back to the public endpoint when the owner-scoped read is not found', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        text: async () => 'Not found',
      });
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 'rel-public',
            title: 'Public Release',
            artworkMimeType: null,
          }),
      });

      const release = await api.getRelease('rel-public', 'jwt-token');

      expect(release!.id).toBe('rel-public');
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(mockFetch.mock.calls[0][0]).toBe(
        'http://test-api:3000/catalog/me/releases/rel-public',
      );
      expect(mockFetch.mock.calls[1][0]).toBe(
        'http://test-api:3000/catalog/releases/rel-public',
      );
    });

    it('falls back to the public endpoint when the owner-scoped read is unauthorized', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        text: async () => 'Expired token',
      });
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 'rel-public',
            title: 'Public Release',
            artworkMimeType: null,
          }),
      });

      const release = await api.getRelease('rel-public', 'expired-token');

      expect(release!.id).toBe('rel-public');
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(mockFetch.mock.calls[1][0]).toBe(
        'http://test-api:3000/catalog/releases/rel-public',
      );
    });

    it('loads restricted owner artwork through the owner-scoped artwork endpoint', async () => {
      const originalCreateObjectURL = (URL as typeof URL & {
        createObjectURL?: (blob: Blob) => string;
      }).createObjectURL;
      (URL as typeof URL & { createObjectURL: (blob: Blob) => string }).createObjectURL =
        vi.fn(() => 'blob:owner-artwork');
      vi.stubGlobal('window', {} as Window & typeof globalThis);

      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 'rel-restricted',
            title: 'Restricted Release',
            rightsRoute: 'QUARANTINED_REVIEW',
            artworkMimeType: 'image/png',
            artworkRevision: 8,
          }),
      });
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: {
          get: (key: string) => (key === 'Content-Type' ? 'image/png' : null),
        },
        arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
      });

      const release = await api.getRelease('rel-restricted', 'jwt-token');

      expect(release!.artworkUrl).toBe('blob:owner-artwork');
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(mockFetch.mock.calls[1][0]).toBe(
        'http://test-api:3000/catalog/me/releases/rel-restricted/artwork/v8',
      );
      expect((mockFetch.mock.calls[1][1] as RequestInit).headers).toEqual({
        Authorization: 'Bearer jwt-token',
      });

      if (originalCreateObjectURL) {
        (URL as typeof URL & { createObjectURL: (blob: Blob) => string }).createObjectURL =
          originalCreateObjectURL;
      } else {
        Reflect.deleteProperty(URL as unknown as Record<string, unknown>, "createObjectURL");
      }
      Reflect.deleteProperty(globalThis as unknown as Record<string, unknown>, "window");
    });

    it('does not set artworkUrl when artworkMimeType is null', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 'rel-2',
            title: 'No Art',
            artworkMimeType: null,
          }),
      });

      const release = await api.getRelease('rel-2');
      expect(release!.artworkUrl).toBeUndefined();
    });
  });

  describe('getTrack', () => {
    it('enriches release artworkUrl when present', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 'track-1',
            releaseId: 'rel-1',
            release: {
              id: 'rel-1',
              artworkMimeType: 'image/jpeg',
              artworkRevision: 2,
            },
          }),
      });

      const track = await api.getTrack('track-1');
      expect(track!.release!.artworkUrl).toBe(
        'http://test-api:3000/catalog/releases/rel-1/artwork/v2',
      );
    });
  });

  describe('curator endpoints', () => {
    it('loads curator reporting policy from metadata API', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            walletAddress: '0xabc',
            reportsFiled: 4,
            requiresHumanVerification: true,
            message: 'Verification required',
            stakeTier: { key: 'trusted', label: 'Trusted Curator', description: 'desc', multiplierBps: 1500 },
            humanVerification: {
              verified: false,
              provider: null,
              status: 'unverified',
              score: null,
              threshold: null,
              verifiedAt: null,
              expiresAt: null,
              requiredAfterReports: 3,
              availableProviders: ['mock'],
              defaultProvider: 'mock',
            },
          }),
      });

      const result = await api.getCuratorReportingPolicy('0xABC');
      expect(result.walletAddress).toBe('0xabc');

      const [url] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/metadata/curators/0xabc/reporting-policy');
    });

    it('submits proof-of-humanity verification', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            walletAddress: '0xabc',
            humanVerification: {
              verified: true,
              provider: 'mock',
              status: 'verified',
              score: 1,
              threshold: 1,
              verifiedAt: '2026-04-07T00:00:00.000Z',
              expiresAt: null,
              requiredAfterReports: 3,
            },
          }),
      });

      await api.submitHumanVerification('0xABC', { provider: 'mock', proof: 'resonate-human' }, 'jwt');

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/metadata/curators/0xabc/verification');
      expect(opts.method).toBe('POST');
      expect(opts.headers.get('Authorization')).toBe('Bearer jwt');
      expect(JSON.parse(opts.body)).toEqual({ provider: 'mock', proof: 'resonate-human' });
    });

    it('submits a typed rights evidence bundle', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 'bundle-1',
            subjectType: 'dispute',
            subjectId: 'dispute_1_31337',
            submittedByRole: 'reporter',
            submittedByAddress: '0xabc',
            purpose: 'dispute_report',
            summary: 'Original publication proof.',
            evidences: [],
          }),
      });

      await api.submitRightsEvidenceBundle({
        subjectType: 'dispute',
        subjectId: 'dispute_1_31337',
        submittedByRole: 'reporter',
        submittedByAddress: '0xabc',
        purpose: 'dispute_report',
        summary: 'Original publication proof.',
        evidences: [
          {
            kind: 'prior_publication',
            title: 'Canonical release page',
            sourceUrl: 'https://example.com/original',
            claimedRightsholder: 'Meta Artist',
            strength: 'high',
          },
        ],
      }, 'test-token');

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/metadata/evidence/bundles');
      expect(opts.method).toBe('POST');
      expect(opts.headers.get('Authorization')).toBe('Bearer test-token');
      expect(JSON.parse(opts.body)).toMatchObject({
        subjectType: 'dispute',
        subjectId: 'dispute_1_31337',
        submittedByRole: 'reporter',
        purpose: 'dispute_report',
      });
    });

    it('submits a release rights-upgrade request', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 'req-1',
            releaseId: 'rel-1',
            artistId: 'artist-1',
            requestedByAddress: '0xabc',
            status: 'submitted',
            requestedRoute: 'STANDARD_ESCROW',
            currentRouteAtSubmission: 'LIMITED_MONITORING',
            summary: 'I control the official distributor dashboard.',
            createdAt: '2026-04-11T00:00:00.000Z',
            updatedAt: '2026-04-11T00:00:00.000Z',
            evidenceBundles: [],
          }),
      });

      await api.submitReleaseRightsUpgradeRequest(
        'rel-1',
        {
          summary: 'I control the official distributor dashboard.',
          requestedRoute: 'STANDARD_ESCROW',
          evidences: [
            {
              kind: 'proof_of_control',
              title: 'Distributor dashboard',
              sourceUrl: 'https://example.com/dashboard',
              claimedRightsholder: 'Meta Artist',
              strength: 'high',
            },
          ],
        },
        'test-token',
      );

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/metadata/release-rights/releases/rel-1/request');
      expect(opts.method).toBe('POST');
      expect(opts.headers.get('Authorization')).toBe('Bearer test-token');
      expect(JSON.parse(opts.body)).toMatchObject({
        summary: 'I control the official distributor dashboard.',
        requestedRoute: 'STANDARD_ESCROW',
      });
    });

    it('submits a trusted-source link request', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 'tsr-1',
            artistId: 'artist-1',
            requesterAddress: '0xabc',
            requestedSourceType: 'distributor',
            sourceName: 'Distributor Portal',
            sourceKey: 'distributor-portal',
            requestedTrustLevel: 'high',
            proofSummary: 'I control the distributor dashboard for this catalog.',
            status: 'submitted',
            createdAt: '2026-05-11T00:00:00.000Z',
            updatedAt: '2026-05-11T00:00:00.000Z',
            evidenceBundles: [],
          }),
      });

      await api.submitTrustedSourceLinkRequest(
        {
          requestedSourceType: 'distributor',
          sourceName: 'Distributor Portal',
          requestedTrustLevel: 'high',
          proofSummary: 'I control the distributor dashboard for this catalog.',
          evidences: [
            {
              kind: 'proof_of_control',
              title: 'Distributor dashboard',
              sourceUrl: 'https://example.com/dashboard',
              claimedRightsholder: 'Meta Artist',
              strength: 'high',
            },
          ],
        },
        'test-token',
      );

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/metadata/trusted-sources/link-requests');
      expect(opts.method).toBe('POST');
      expect(opts.headers.get('Authorization')).toBe('Bearer test-token');
      expect(JSON.parse(opts.body)).toMatchObject({
        requestedSourceType: 'distributor',
        sourceName: 'Distributor Portal',
        requestedTrustLevel: 'high',
      });
    });

    it('reviews a trusted-source link request', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 'tsr-1',
            artistId: 'artist-1',
            requesterAddress: '0xabc',
            requestedSourceType: 'distributor',
            sourceName: 'Distributor Portal',
            sourceKey: 'distributor-portal',
            requestedTrustLevel: 'high',
            proofSummary: 'I control the distributor dashboard for this catalog.',
            status: 'approved',
            createdAt: '2026-05-11T00:00:00.000Z',
            updatedAt: '2026-05-11T00:00:00.000Z',
          }),
      });

      await api.reviewTrustedSourceLinkRequest(
        'tsr-1',
        {
          action: 'approve',
          trustLevel: 'high',
          decisionReason: 'Distributor dashboard checked.',
        },
        'admin-token',
      );

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/metadata/trusted-sources/link-requests/tsr-1/review');
      expect(opts.method).toBe('PATCH');
      expect(opts.headers.get('Authorization')).toBe('Bearer admin-token');
      expect(JSON.parse(opts.body)).toMatchObject({
        action: 'approve',
        trustLevel: 'high',
      });
    });

    it('creates a manual rights route reassessment', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 'rr-1',
            releaseId: 'rel-1',
            trigger: 'manual_review',
            status: 'pending_review',
            previousRoute: 'STANDARD_ESCROW',
            recommendedRoute: 'QUARANTINED_REVIEW',
            reason: 'New catalog signal requires review.',
            createdAt: '2026-05-11T00:00:00.000Z',
            updatedAt: '2026-05-11T00:00:00.000Z',
          }),
      });

      await api.createRightsRouteReassessment(
        'rel-1',
        {
          trigger: 'manual_review',
          recommendedRoute: 'QUARANTINED_REVIEW',
          reason: 'New catalog signal requires review.',
        },
        'admin-token',
      );

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/metadata/rights-reassessments/releases/rel-1');
      expect(opts.method).toBe('POST');
      expect(opts.headers.get('Authorization')).toBe('Bearer admin-token');
      expect(JSON.parse(opts.body)).toMatchObject({
        trigger: 'manual_review',
        recommendedRoute: 'QUARANTINED_REVIEW',
      });
    });

    it('reviews a rights route reassessment', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 'rr-1',
            releaseId: 'rel-1',
            trigger: 'fingerprint_conflict',
            status: 'applied',
            previousRoute: 'STANDARD_ESCROW',
            nextRoute: 'QUARANTINED_REVIEW',
            reason: 'Fingerprint conflict confirmed.',
            createdAt: '2026-05-11T00:00:00.000Z',
            updatedAt: '2026-05-11T00:00:00.000Z',
          }),
      });

      await api.reviewRightsRouteReassessment(
        'rr-1',
        {
          action: 'apply_route',
          nextRoute: 'QUARANTINED_REVIEW',
          reason: 'Fingerprint conflict confirmed.',
        },
        'admin-token',
      );

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/metadata/rights-reassessments/rr-1/review');
      expect(opts.method).toBe('PATCH');
      expect(opts.headers.get('Authorization')).toBe('Bearer admin-token');
      expect(JSON.parse(opts.body)).toMatchObject({
        action: 'apply_route',
        nextRoute: 'QUARANTINED_REVIEW',
      });
    });

    it('samples low-friction releases for route audits', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify([]),
      });

      await api.sampleRightsRouteAudits(
        { limit: 10, reason: 'Weekly policy sample.' },
        'admin-token',
      );

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/metadata/rights-reassessments/audit-sample');
      expect(opts.method).toBe('POST');
      expect(opts.headers.get('Authorization')).toBe('Bearer admin-token');
      expect(JSON.parse(opts.body)).toEqual({
        limit: 10,
        reason: 'Weekly policy sample.',
      });
    });

    it('lists pending release rights-upgrade requests', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify([
            {
              id: 'req-1',
              releaseId: 'rel-1',
              artistId: 'artist-1',
              requestedByAddress: '0xabc',
              status: 'submitted',
              requestedRoute: 'STANDARD_ESCROW',
              currentRouteAtSubmission: 'LIMITED_MONITORING',
              summary: 'Please review this release.',
              createdAt: '2026-04-11T00:00:00.000Z',
              updatedAt: '2026-04-11T00:00:00.000Z',
            },
          ]),
      });

      await api.listPendingReleaseRightsUpgradeRequests('test-token', 50);

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/metadata/release-rights/requests/pending?limit=50');
      expect(opts.headers.get('Authorization')).toBe('Bearer test-token');
    });
  });

  describe('community profiles', () => {
    it('fetches public community profiles without authentication and no-store cache', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            schemaVersion: 'community-public-profile/v1',
            profile: {
              userId: 'listener-1',
              displayName: 'Ada Listener',
              bio: null,
              avatarUrl: null,
              profileVisibility: 'public',
            },
            showcase: {
              tasteBadgesVisible: false,
              ownedItemsVisible: false,
              campaignSupportVisible: false,
              campaignSupport: [],
              showAttendanceVisible: false,
              playlistsVisible: false,
              walletAddress: null,
            },
            redactions: ['wallet_address_hidden'],
          }),
      });

      const result = await api.getPublicCommunityProfile('listener 1');

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/community/profile/listener%201');
      expect(opts.cache).toBe('no-store');
      expect(opts.headers.has('Authorization')).toBe(false);
      expect(result.profile.displayName).toBe('Ada Listener');
    });
  });

  describe('community cohorts', () => {
    it('fetches authenticated cohort suggestions without cache', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            schemaVersion: 'community-cohort-suggestions/v1',
            cohorts: [],
            privacy: {
              minimumSizeEnforced: true,
              explanationScope: 'cohort_level',
              otherListenerIdentities: 'redacted',
            },
          }),
      });

      await api.getCommunityCohortSuggestions('listener-token');

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/community/cohorts/suggestions');
      expect(opts.cache).toBe('no-store');
      expect(opts.headers.get('Authorization')).toBe('Bearer listener-token');
    });

    it('fetches authenticated cohort detail without cache', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            schemaVersion: 'community-cohort-detail/v1',
            cohort: {
              id: 'cohort 1',
              cohortType: 'taste',
              reasonCode: 'taste:ambient',
              title: 'Ambient listeners',
              safeExplanation: 'A privacy-safe cohort.',
              memberCountLabel: '8+ listeners',
              status: 'suggested',
              membership: {
                status: 'suggested',
                suggestedAt: '2026-06-01T00:00:00.000Z',
                joinedAt: null,
                leftAt: null,
                hiddenAt: null,
              },
              expiresAt: null,
              createdAt: '2026-06-01T00:00:00.000Z',
              updatedAt: '2026-06-01T00:00:00.000Z',
            },
            context: {
              signalLabel: 'Shared listening signal',
              reasonCode: 'taste:ambient',
              memberCountLabel: '8+ listeners',
              visibility: 'suggested_or_joined_members_only',
              status: 'suggested',
            },
            actions: [],
            redactions: [],
            privacy: {
              minimumSizeEnforced: true,
              memberCountsAreBucketed: true,
              otherListenerIdentities: 'redacted',
              walletAddresses: 'redacted',
              rawListeningHistory: 'redacted',
              visibilityScope: 'authenticated_visible_membership',
            },
          }),
      });

      await api.getCommunityCohortDetail('listener-token', 'cohort 1');

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/community/cohorts/cohort%201');
      expect(opts.cache).toBe('no-store');
      expect(opts.headers.get('Authorization')).toBe('Bearer listener-token');
    });

    it('posts cohort membership actions to encoded endpoints', async () => {
      const response = {
        schemaVersion: 'community-cohort-membership/v1',
        cohort: {
          id: 'cohort 1',
          cohortType: 'taste',
          reasonCode: 'taste:ambient',
          title: 'Ambient listeners',
          safeExplanation: 'A privacy-safe cohort.',
          minimumSize: 5,
          visibleMemberCount: 8,
          memberCountLabel: '8+ listeners',
          status: 'suggested',
          membership: {
            status: 'joined',
            suggestedAt: '2026-06-01T00:00:00.000Z',
            joinedAt: '2026-06-01T01:00:00.000Z',
            leftAt: null,
            hiddenAt: null,
          },
          expiresAt: null,
          createdAt: '2026-06-01T00:00:00.000Z',
          updatedAt: '2026-06-01T00:00:00.000Z',
        },
        membership: {
          status: 'joined',
          suggestedAt: '2026-06-01T00:00:00.000Z',
          joinedAt: '2026-06-01T01:00:00.000Z',
          leftAt: null,
          hiddenAt: null,
        },
        privacy: {
          onChain: false,
          deletable: true,
          otherListenerIdentities: 'redacted',
        },
      };
      mockFetch
        .mockResolvedValueOnce({ ok: true, status: 200, text: async () => JSON.stringify(response) })
        .mockResolvedValueOnce({ ok: true, status: 200, text: async () => JSON.stringify(response) })
        .mockResolvedValueOnce({ ok: true, status: 200, text: async () => JSON.stringify(response) });

      await api.joinCommunityCohort('listener-token', 'cohort 1');
      await api.leaveCommunityCohort('listener-token', 'cohort 1');
      await api.hideCommunityCohort('listener-token', 'cohort 1');

      expect(mockFetch.mock.calls[0][0]).toBe('http://test-api:3000/community/cohorts/cohort%201/join');
      expect(mockFetch.mock.calls[1][0]).toBe('http://test-api:3000/community/cohorts/cohort%201/leave');
      expect(mockFetch.mock.calls[2][0]).toBe('http://test-api:3000/community/cohorts/cohort%201/hide');
      expect(mockFetch.mock.calls.every(([, opts]) => opts.method === 'POST')).toBe(true);
    });

    it('loads and joins cohort rooms through encoded authenticated endpoints', async () => {
      const roomResponse = {
        schemaVersion: 'community-cohort-room/v1',
        cohort: {
          id: 'cohort 1',
          cohortType: 'taste',
          reasonCode: 'taste:ambient',
          title: 'Ambient listeners',
          safeExplanation: 'A privacy-safe cohort.',
          memberCountLabel: '10+ listeners',
          status: 'active',
          membership: {
            status: 'joined',
            suggestedAt: '2026-06-01T00:00:00.000Z',
            joinedAt: '2026-06-01T01:00:00.000Z',
            leftAt: null,
            hiddenAt: null,
          },
          expiresAt: null,
          createdAt: '2026-06-01T00:00:00.000Z',
          updatedAt: '2026-06-01T00:00:00.000Z',
        },
        room: {
          id: 'room-1',
          roomType: 'cohort',
          ownerType: 'cohort',
          ownerId: 'cohort 1',
          artistId: null,
          title: 'Ambient listeners Room',
          description: 'Private room for joined members.',
          status: 'active',
          membership: null,
          access: { joinable: true, reason: 'cohort_joined' },
          createdAt: '2026-06-01T00:00:00.000Z',
          updatedAt: '2026-06-01T00:00:00.000Z',
        },
        emptyState: {
          title: 'Cohort room is ready',
          description: 'Start with a track.',
        },
        privacy: {
          onChain: false,
          otherListenerIdentities: 'redacted',
          memberList: 'not_exposed',
          walletAddresses: 'redacted',
          rawListeningHistory: 'redacted',
          accessDerivedServerSide: true,
          moderation: 'community_moderation_queue',
        },
      };
      mockFetch
        .mockResolvedValueOnce({ ok: true, status: 200, text: async () => JSON.stringify(roomResponse) })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            ...roomResponse,
            schemaVersion: 'community-cohort-room-membership/v1',
            membership: {
              role: 'cohort_member',
              status: 'active',
              joinedAt: '2026-06-01T01:00:00.000Z',
              endedAt: null,
            },
          }),
        });

      await api.getCommunityCohortRoom('listener-token', 'cohort 1');
      await api.joinCommunityCohortRoom('listener-token', 'cohort 1');

      expect(mockFetch.mock.calls[0][0]).toBe('http://test-api:3000/community/cohorts/cohort%201/room');
      expect(mockFetch.mock.calls[0][1].cache).toBe('no-store');
      expect(mockFetch.mock.calls[0][1].headers.get('Authorization')).toBe('Bearer listener-token');
      expect(mockFetch.mock.calls[1][0]).toBe('http://test-api:3000/community/cohorts/cohort%201/room/join');
      expect(mockFetch.mock.calls[1][1].method).toBe('POST');
    });

    it('fetches aggregate admin cohort quality without cache', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            schemaVersion: 'community-cohort-quality/v1',
            generatedAt: '2026-06-03T08:00:00.000Z',
            cohorts: {
              total: 1,
              visibleNow: 0,
              belowThreshold: 1,
              byStatus: { archived: 1 },
              byType: { taste: 1 },
              generated: {
                total: 1,
                visibleNow: 0,
                belowThreshold: 1,
                byStatus: { archived: 1 },
                byType: { taste: 1 },
              },
            },
            memberships: {
              total: 1,
              stale: 0,
              byStatus: { suggested: 1 },
              disabledConsent: { total: 0, byType: {} },
            },
            actions: {
              total: 0,
              byEvent: [],
              source: 'analytics_event_ledger',
            },
            reasonCodes: {
              limit: 12,
              total: 1,
              summaries: [],
            },
            privacy: {
              aggregateOnly: true,
              noListenerIdentifiers: true,
              noWalletAddresses: true,
              noRawListeningHistory: true,
              noFineLocation: true,
              reasonCodesAreBounded: true,
              memberCountsAreBucketed: true,
            },
          }),
      });

      await api.getCommunityCohortQuality('admin-token');

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/admin/community/cohorts/quality');
      expect(opts.cache).toBe('no-store');
      expect(opts.headers.get('Authorization')).toBe('Bearer admin-token');
    });

    it('reads catalog genre coverage from the admin route (#2777)', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(JSON.stringify({ schemaVersion: 'descriptor-coverage/v1', total: { tracks: 1 }, bySource: [] })),
      });

      await api.getDescriptorCoverage('admin-token');

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/admin/descriptors/coverage');
      expect(opts.cache).toBe('no-store');
      expect(opts.headers.get('Authorization')).toBe('Bearer admin-token');
    });

    it('posts real cohort generation with a configurable privacy floor', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            schemaVersion: 'community-cohort-generation/v1',
            generatedAt: '2026-06-03T08:00:00.000Z',
            summary: {
              candidateCohorts: 2,
              cohortsMaterialized: 2,
              cohortsReconciled: 2,
              visibleCohorts: 1,
              cohortsActivated: 1,
              cohortsArchived: 1,
              cohortsExpired: 0,
              membershipsCreated: 2,
              membershipsPreserved: 0,
              hiddenMembershipsPreserved: 0,
              staleMembershipsMarked: 0,
              staleMembershipsRestored: 0,
            },
            cohorts: [],
            privacy: {
              minimumSizeEnforced: true,
              consentGated: true,
              aggregateCountsOnly: true,
              otherListenerIdentities: 'redacted',
            },
          }),
      });

      await api.generateCommunityCohorts('admin-token', { minimumSize: 2 });

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/admin/community/cohorts/generate');
      expect(opts.method).toBe('POST');
      expect(opts.headers.get('Authorization')).toBe('Bearer admin-token');
      expect(opts.body).toBe(JSON.stringify({ minimumSize: 2 }));
    });

    it('fetches the admin community moderation queue with bounded context', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            schemaVersion: 'community-moderation-queue/v1',
            generatedAt: '2026-06-04T08:00:00.000Z',
            filters: { status: 'open', limit: 25 },
            summary: { returnedReports: 1, openReports: 1, pausedRooms: 0, archivedRooms: 0 },
            reports: [],
            actions: ['no_action', 'delete_message', 'ban_member'],
            privacy: {
              operatorOnly: true,
              noWalletAddresses: true,
              noUserEmails: true,
              noAccessPolicyPayloads: true,
              messageBodiesArePreviewed: true,
              actionNotesStored: false,
            },
          }),
      });

      await api.getCommunityModerationQueue('admin-token', { status: 'open', limit: 25 });

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/admin/community/moderation/reports?status=open&limit=25');
      expect(opts.cache).toBe('no-store');
      expect(opts.headers.get('Authorization')).toBe('Bearer admin-token');
    });

    it('resolves community moderation reports through the admin API', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            schemaVersion: 'community-moderation-resolution/v1',
            report: { id: 'report-1', status: 'resolved' },
            action: { type: 'delete_message', status: 'resolved', noteStored: false },
            privacy: { operatorOnly: true, noWalletAddresses: true },
          }),
      });

      await api.resolveCommunityModerationReport('admin-token', 'report 1', {
        action: 'delete_message',
        note: 'Confirmed report.',
      });

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/admin/community/moderation/reports/report%201');
      expect(opts.method).toBe('PATCH');
      expect(opts.headers.get('Authorization')).toBe('Bearer admin-token');
      expect(opts.body).toBe(JSON.stringify({ action: 'delete_message', note: 'Confirmed report.' }));
    });
  });

  describe('artist community rooms', () => {
    it('fetches public artist community rooms without authentication', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            schemaVersion: 'community-artist-rooms/v1',
            artist: { id: 'artist-1', displayName: 'Ada Mix', imageUrl: null },
            rooms: [],
          }),
      });

      await api.listArtistCommunityRooms('artist 1');

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/community/artists/artist%201/rooms');
      expect(opts.cache).toBe('no-store');
      expect(opts.headers.has('Authorization')).toBe(false);
    });

    it('fetches authenticated artist community rooms with membership context', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            schemaVersion: 'community-artist-rooms/v1',
            artist: { id: 'artist-1', displayName: 'Ada Mix', imageUrl: null },
            rooms: [],
          }),
      });

      await api.listArtistCommunityRooms('artist 1', 'test-token');

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/community/artists/artist%201/rooms/me');
      expect(opts.headers.get('Authorization')).toBe('Bearer test-token');
    });

    it('posts artist community messages to the selected room', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            schemaVersion: 'community-message/v1',
            message: {
              id: 'message-1',
              roomId: 'room-1',
              authorId: 'user-1',
              body: 'Hello',
              messageType: 'message',
              status: 'visible',
              createdAt: '2026-05-31T00:00:00.000Z',
              updatedAt: '2026-05-31T00:00:00.000Z',
              deletedAt: null,
            },
          }),
      });

      await api.createCommunityRoomMessage('test-token', 'room 1', { body: 'Hello' });

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/community/rooms/room%201/messages');
      expect(opts.method).toBe('POST');
      expect(opts.headers.get('Authorization')).toBe('Bearer test-token');
      expect(opts.body).toBe(JSON.stringify({ body: 'Hello' }));
    });
  });

  describe('analytics consent (#1772)', () => {
    it('reads the decision with the server-computed needsDecision flag', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            productAnalytics: false,
            decided: false,
            needsDecision: true,
            currentPolicyVersion: 'analytics-consent:2026-10-03',
          }),
      });

      const decision = await api.getAnalyticsConsent('listener-token');

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/analytics/consent');
      expect(opts.headers.get('Authorization')).toBe('Bearer listener-token');
      expect(decision.needsDecision).toBe(true);
      expect(decision.currentPolicyVersion).toBe('analytics-consent:2026-10-03');
    });

    it('sends the policy version the client displayed', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            productAnalytics: true,
            decided: true,
            needsDecision: false,
            policyVersion: 'analytics-consent:2026-10-03',
            currentPolicyVersion: 'analytics-consent:2026-10-03',
          }),
      });

      const result = await api.updateAnalyticsConsent('listener-token', {
        productAnalytics: true,
        policyVersion: 'analytics-consent:2026-10-03',
        consentTextVersion: 'analytics-consent:2026-10-03',
      });

      const [, opts] = mockFetch.mock.calls[0];
      expect(opts.method).toBe('PUT');
      expect(JSON.parse(opts.body)).toEqual({
        productAnalytics: true,
        policyVersion: 'analytics-consent:2026-10-03',
        consentTextVersion: 'analytics-consent:2026-10-03',
      });
      expect(result.status).toBe('recorded');
    });

    it('reports a stale policy version distinguishably instead of throwing', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 409,
        statusText: 'Conflict',
        text: async () =>
          JSON.stringify({
            error: 'policy_version_stale',
            currentVersion: 'analytics-consent:2027-01-01',
          }),
      });

      const result = await api.updateAnalyticsConsent('listener-token', {
        productAnalytics: true,
        policyVersion: 'analytics-consent:2026-10-03',
        consentTextVersion: 'analytics-consent:2026-10-03',
      });

      expect(result).toEqual({
        status: 'policy_version_stale',
        currentVersion: 'analytics-consent:2027-01-01',
      });
    });

    it('detects a 202 refusal on a telemetry response', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 202,
        text: async () => JSON.stringify({ recorded: false, reason: 'consent_not_granted' }),
      });

      const result = await api.recordProductAnalyticsEvent('listener-token', {
        eventName: 'search.submitted',
      });

      expect(api.isClientTelemetryRefused(result)).toBe(true);
    });
  });

  describe('rate limiting', () => {
    // #1790 turned the API's limits from inert into live, so this is the first
    // error a person can reach by simply going fast. It must not be the
    // server's phrasing for it.
    it('says a 429 in words a person can act on', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        statusText: 'Too Many Requests',
        text: async () =>
          JSON.stringify({ statusCode: 429, message: 'ThrottlerException: Too Many Requests' }),
      });

      await expect(api.getArtistAnalyticsDashboard('artist-1', 'token')).rejects.toThrow(
        /too quickly/i,
      );
    });

    it('leaks neither the exception name nor the status code into the message', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        statusText: 'Too Many Requests',
        text: async () =>
          JSON.stringify({ statusCode: 429, message: 'ThrottlerException: Too Many Requests' }),
      });

      const error = await api
        .getArtistAnalyticsDashboard('artist-1', 'token')
        .catch((caught: Error) => caught);

      expect((error as Error).message).not.toMatch(/Throttler/i);
      expect((error as Error).message).not.toMatch(/API 429/);
    });
  });

  describe('uploadOfficialStems (#1976)', () => {
    const okResponse = () => ({
      ok: true,
      status: 201,
      text: async () => JSON.stringify({ releaseId: 'r 1', trackId: 't/2', stems: [], replaced: 0 }),
    });

    it('posts one form field per stem type to the track route', async () => {
      mockFetch.mockResolvedValue(okResponse());
      const vocals = new File([new Uint8Array([1])], 'v.wav', { type: 'audio/wav' });
      const bass = new File([new Uint8Array([1])], 'b.flac', { type: 'audio/flac' });

      await api.uploadOfficialStems('tok', 'r 1', 't/2', { vocals, bass });

      const [url, options] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/ingestion/releases/r%201/tracks/t%2F2/official-stems');
      expect(options.method).toBe('POST');
      expect(options.headers.get('Authorization')).toBe('Bearer tok');
      const form = options.body as FormData;
      expect((form.get('vocals') as File).name).toBe('v.wav');
      expect((form.get('bass') as File).name).toBe('b.flac');
      expect(form.has('drums')).toBe(false);
    });

    it('refuses a lossy file and an empty package before calling the server', async () => {
      const mp3 = new File([new Uint8Array([1])], 'v.mp3', { type: 'audio/mpeg' });
      await expect(api.uploadOfficialStems('tok', 'r', 't', { vocals: mp3 })).rejects.toThrow('must be a WAV or FLAC file');
      await expect(api.uploadOfficialStems('tok', 'r', 't', {})).rejects.toThrow('Choose at least one stem file');
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('withdrawOfficialStem (#2379)', () => {
    it('sends DELETE to the part of the track', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ releaseId: 'r 1', trackId: 't/2', stemType: 'vocals', withdrawnStemIds: ['s1'], remaining: ['bass'] }),
      });

      const result = await api.withdrawOfficialStem('tok', 'r 1', 't/2', 'vocals');

      const [url, options] = mockFetch.mock.calls[0];
      expect(url).toBe('http://test-api:3000/ingestion/releases/r%201/tracks/t%2F2/official-stems/vocals');
      expect(options.method).toBe('DELETE');
      expect(options.headers.get('Authorization')).toBe('Bearer tok');
      expect(result.remaining).toEqual(['bass']);
    });
  });
});
