import {
  parseLyriaSongPlan,
  sanitizeGenerationMetadataForClient,
  resolveTargetSectionTimeSpan,
} from '../modules/generation/lyria-song-plan';

describe('lyria-song-plan (#2990)', () => {
  it('parses timestamp-first and bracket-first section headers cleanly', () => {
    const plan = parseLyriaSongPlan(
      [
        '0:00-0:20 [Intro]: Warm Rhodes chords and brushed rimshots',
        '[Chorus] (0:20-0:55): Uplifting brass stab and sub bassline\nHold on to the groove',
        '[Outro] (0:55-1:30): Strip back to vinyl crackle and Rhodes',
      ],
      90,
    );

    expect(plan.sections).toHaveLength(3);
    expect(plan.sections[0]).toMatchObject({
      label: 'Intro',
      startSeconds: 0,
      endSeconds: 20,
      timestampLabel: '0:00-0:20',
      summary: 'Warm Rhodes chords and brushed rimshots',
    });
    expect(plan.sections[1]).toMatchObject({
      label: 'Chorus',
      startSeconds: 20,
      endSeconds: 55,
      timestampLabel: '0:20-0:55',
    });
    expect(plan.sections[1].summary).toContain('Uplifting brass stab');
    expect(plan.sections[1].summary).toContain('Hold on to the groove');
    expect(plan.sections[2]).toMatchObject({
      label: 'Outro',
      startSeconds: 55,
      endSeconds: 90,
      timestampLabel: '0:55-1:30',
    });
  });

  it('builds sensible evenly-spaced fallback sections when model text lacks section headers', () => {
    const plan = parseLyriaSongPlan(['Smooth chill beat with warm synths.'], 120);

    expect(plan.rawText).toBe('Smooth chill beat with warm synths.');
    expect(plan.sections.map((s) => s.label)).toEqual(['Intro', 'Main Section', 'Outro']);
    expect(plan.sections[2].endSeconds).toBe(120);
  });

  it('handles empty text parts cleanly', () => {
    const plan = parseLyriaSongPlan([], 60);
    expect(plan.rawText).toBe('');
    expect(plan.sections).toHaveLength(3);
    expect(plan.lyrics).toEqual([]);
  });

  it('strips continuationSignature and providerInteractionId from client metadata', () => {
    const cleaned = sanitizeGenerationMetadataForClient({
      provider: 'lyria-4',
      prompt: 'afrobeat groove',
      versionNumber: 2,
      continuationSignature: 'opaque-sig-secret',
      continuationSignatureUri: 'gs://private/generated-job.continuation',
      providerInteractionId: 'ix-secret-123',
    });

    expect(cleaned).toEqual({
      provider: 'lyria-4',
      prompt: 'afrobeat groove',
      versionNumber: 2,
    });
    expect('continuationSignature' in cleaned).toBe(false);
    expect('providerInteractionId' in cleaned).toBe(false);
    expect('continuationSignatureUri' in cleaned).toBe(false);
  });

  it('resolves the time span of a section named by label or id', () => {
    const plan = parseLyriaSongPlan(
      ['[Intro] (0:00-0:15)\nWarm pads\n[Chorus] (0:15-0:45)\nDriving bass'],
      60,
    );
    expect(resolveTargetSectionTimeSpan(plan, 'chorus')).toBe('0:15-0:45');
    expect(resolveTargetSectionTimeSpan(plan, plan.sections[0].id)).toBe('0:00-0:15');
    // Already carries its span, unknown section, or no plan: nothing to add.
    expect(resolveTargetSectionTimeSpan(plan, 'Chorus (0:15-0:45)')).toBeUndefined();
    expect(resolveTargetSectionTimeSpan(plan, 'Bridge')).toBeUndefined();
    expect(resolveTargetSectionTimeSpan(undefined, 'Chorus')).toBeUndefined();
  });
});
