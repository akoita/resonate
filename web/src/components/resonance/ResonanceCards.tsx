import Link from "next/link";
import { useState, type ReactNode } from "react";
import { AI_DJ_HREF } from "../../lib/aiDjRoute";
import type { YearRecap } from "../../lib/api";
import { artistProfileHref } from "../../lib/artistRoutes";
import { formatDay, formatListeningTime, MOMENT_LABELS, pluralize, topMoment } from "../../lib/listeningStats";
import {
  formatShare,
  hashSeed,
  MONTH_NAMES,
  momentPersona,
  peakMonth,
  type ResonanceArchetype,
  type ResonanceCardKind,
  type yearDays,
} from "../../lib/resonance";
import { ResonanceSignature } from "./ResonanceSignature";
import {
  Cover,
  Crate,
  Decks,
  IntroLabels,
  MomentDial,
  MonthChips,
  MonthDial,
  NeedleDrop,
  Orbit,
  Patchbay,
  Readout,
  RecordRow,
  StagePoster,
  Tag,
  Turntable,
} from "./ResonanceVisuals";

export interface ResonanceCardContext {
  recap: YearRecap;
  months: number[];
  seed: string;
  days: ReturnType<typeof yearDays>;
  archetype: ResonanceArchetype;
  /** Stems that have joined the mix so far on the stems card. */
  stemsIn: number;
  soundOn: boolean;
  /** Sound is on and the story is not paused: records may turn. */
  playing?: boolean;
  /** The stem playing on its own on the stems card, or null for the whole song. */
  soloStem?: number | null;
  onSoloStem?: (index: number | null) => void;
  onPlayYear: () => void;
  /** "Save as a playlist" (or a link to the saved one) for the year's top songs; null when there is nothing to save. */
  saveYearAction?: ReactNode;
  /** The share panel and closing actions, rendered on the last card. */
  outroActions: ReactNode;
  /** The start buttons, rendered on the first card until the story starts. */
  startActions: ReactNode;
  /** The closing card shows the share panel instead of the summary. */
  sharing: boolean;
  /** Someone else's year from a public link: only month-level activity, nothing to play. */
  shared?: boolean;
}

function listNames(names: string[], total: number) {
  if (names.length === 0) return "";
  const rest = total - names.length;
  const joined = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return rest > 0 ? `${names.join(", ")} and ${rest.toLocaleString("en")} more` : joined;
}

function percentOf(part: number, whole: number) {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

/** Time together: the month dial, with the months around the peak to pick from. */
function TimeCard({ ctx }: { ctx: ResonanceCardContext }) {
  const { recap, months, days } = ctx;
  const { listening } = recap;
  const time = formatListeningTime(listening.minutes);
  const peak = peakMonth(months);
  const [selected, setSelected] = useState<number | null>(peak?.index ?? null);
  const total = months.reduce((sum, value) => sum + value, 0);
  const chosen = selected ?? peak?.index ?? null;
  return (
    <div className="rz-body rz-time">
      <Tag>
        {pluralize(listening.plays, "play")}
        {peak ? ` · peak in ${peak.name}` : ""}
      </Tag>
      <h2 className="rz-title">{time.text} together</h2>
      <MonthDial
        months={months}
        peak={peak?.index ?? null}
        selected={chosen}
        year={recap.year}
        centre={pluralize(listening.plays, "play")}
      />
      {peak && chosen !== null && (
        <>
          <MonthChips months={months} peak={peak.index} selected={chosen} onSelect={setSelected} />
          <p className="rz-cue" aria-live="polite">
            {MONTH_NAMES[chosen]} · {formatListeningTime(months[chosen] ?? 0).text} ({percentOf(months[chosen] ?? 0, total)}% of
            your year)
          </p>
        </>
      )}
      {!ctx.shared && days.activeDays > 0 && (
        <p className="rz-note">
          Music on <strong>{pluralize(days.activeDays, "day")}</strong>
          {days.longestStreakDays > 1 ? (
            <>
              , with a run of <strong>{days.longestStreakDays} days in a row</strong>
            </>
          ) : null}
          .
        </p>
      )}
    </div>
  );
}

/** The content of one card. Headings are h2 so each card reads as a section. */
export function ResonanceCardContent({ kind, ctx }: { kind: ResonanceCardKind; ctx: ResonanceCardContext }) {
  const { recap, months, seed, archetype } = ctx;
  const { listening } = recap;
  const time = formatListeningTime(listening.minutes);
  const playing = Boolean(ctx.playing);

  switch (kind) {
    case "intro": {
      const empty = listening.plays === 0;
      const labels = empty
        ? []
        : [
            time.text,
            pluralize(listening.artists, "artist"),
            pluralize(listening.plays, "play"),
            recap.making.remixesStarted > 0
              ? pluralize(recap.making.remixesStarted, "remix", "remixes")
              : pluralize(listening.tracks, "song"),
          ];
      return (
        <div className="rz-body rz-intro">
          <div className="rz-ring-stage">
            <ResonanceSignature months={months} seed={seed} pulse className="rz-signature-hero" />
            <IntroLabels labels={labels} />
          </div>
          <Tag>Your {recap.year}, played back</Tag>
          <h2 className="rz-title is-upright">{empty ? "Your Resonance starts now" : "Your year in resonance"}</h2>
          <p className="rz-lede">
            {empty
              ? recap.recording
                ? "No plays this year yet. Play something and your story starts writing itself."
                : "Resonate isn't remembering your plays, so there is no story to tell yet. You can allow it in Privacy settings."
              : "The music you played, the artists it reached, and what you made of it."}
          </p>
          {ctx.startActions}
        </div>
      );
    }
    case "time":
      return <TimeCard ctx={ctx} />;
    case "first": {
      const first = recap.firstPlay!;
      const cover =
        first.artworkUrl ?? listening.topTracks.find((track) => track.trackId === first.trackId)?.artworkUrl ?? null;
      const day = formatDay(first.playedAt.slice(0, 10), { weekday: "short", day: "numeric", month: "short" });
      return (
        <div className="rz-body rz-first">
          <Tag>{day} · first needle drop</Tag>
          <h2 className="rz-title">{first.title}</h2>
          <NeedleDrop cover={cover} title={first.title} />
          <p className="rz-lede">
            Your first song of {recap.year}, by <strong>{first.artistName}</strong>.
          </p>
        </div>
      );
    }
    case "top-artist": {
      const artist = listening.topArtists[0];
      return (
        <div className="rz-body rz-spotlight">
          <Tag>Nº 1 · {formatListeningTime(artist.minutes).text} together</Tag>
          <StagePoster name={artist.name} cover={artist.artworkUrl}>
            <h2 className="rz-title">{artist.name}</h2>
          </StagePoster>
          <p className="rz-lede">
            Your artist of the year: <strong>{pluralize(artist.plays, "play")}</strong> across{" "}
            <strong>{pluralize(artist.tracks, "song")}</strong>, {formatShare(artist.share)} of your listening time.
          </p>
          {artist.artistId && (
            <Link className="rz-inline-link" href={artistProfileHref(artist.artistId)}>
              Visit {artist.name}
            </Link>
          )}
        </div>
      );
    }
    case "fair-share": {
      const top = listening.topArtists.slice(0, 5);
      const rest = Math.max(0, listening.artists - top.length);
      return (
        <div className="rz-body rz-fair-card">
          <Tag>Fair by design · {pluralize(listening.artists, "artist")}</Tag>
          <h2 className="rz-title">Your year reached {pluralize(listening.artists, "artist")}</h2>
          <RecordRow artists={top} />
          <p className="rz-cue">
            Ranked by plays{rest > 0 ? ` · and ${pluralize(rest, "more artist")}, each counted on their own` : ""}
          </p>
          <p className="rz-note">
            On Resonate your listening counts for the artists you actually play, never pooled with everyone
            else&apos;s.
          </p>
        </div>
      );
    }
    case "tracks": {
      const tracks = listening.topTracks.slice(0, 5);
      return (
        <div className="rz-body rz-tracks">
          <Tag>On repeat</Tag>
          <h2 className="rz-title">Your songs of {recap.year}</h2>
          <Crate tracks={tracks} />
          {!ctx.shared && listening.topTracks.some((track) => track.available) && (
            <div className="rz-outro-links">
              <button type="button" className="rz-button rz-button-primary" onClick={ctx.onPlayYear}>
                Play your year
              </button>
              {ctx.saveYearAction}
            </div>
          )}
        </div>
      );
    }
    case "stems": {
      const track = recap.soundtrack!;
      return (
        <div className="rz-body rz-stems">
          <Tag>Taken apart · your #1 in {pluralize(track.stems.length, "piece")}</Tag>
          <h2 className="rz-title">
            {track.title} <span className="rz-title-by">by {track.artistName}</span>
          </h2>
          <Turntable
            stems={track.stems}
            cover={track.artworkUrl}
            title={track.title}
            stemsIn={ctx.stemsIn}
            soundOn={ctx.soundOn}
            spinning={playing}
            solo={ctx.soundOn ? (ctx.soloStem ?? null) : null}
            onSolo={ctx.onSoloStem}
          />
          <p className="rz-cue">
            {ctx.soundOn ? "Press a stem to hear it on its own" : "Every song on Resonate opens up into stems you can remix"}
          </p>
          <Link className="rz-inline-link" href={`/release/${encodeURIComponent(track.releaseId)}`}>
            See its stems
          </Link>
        </div>
      );
    }
    case "sound": {
      const persona = momentPersona(listening.moments);
      const top = topMoment(listening.moments);
      const total = Object.values(listening.moments).reduce((sum, value) => sum + value, 0);
      const genres = listening.genres.slice(0, 3);
      const moods = listening.moods.slice(0, 4).map((mood) => mood.name);
      return (
        <div className="rz-body rz-sound">
          {top && (
            <Tag>
              Peak: {MOMENT_LABELS[top].label.toLowerCase()}, {MOMENT_LABELS[top].hours} ·{" "}
              {percentOf(listening.moments[top], total)}% of plays
            </Tag>
          )}
          <h2 className="rz-title">{persona ? `You were ${persona.persona}` : "How your year sounded"}</h2>
          {top && <MomentDial moments={listening.moments} top={top} />}
          {genres.length > 0 && (
            <ul className="rz-genres" aria-label="Your top genres">
              {genres.map((genre, index) => (
                <li key={genre.name} className={index === 0 ? "is-top" : ""}>
                  {genre.name} <span>{formatShare(genre.share)}</span>
                </li>
              ))}
            </ul>
          )}
          {moods.length > 0 && <p className="rz-cue">Moods: {moods.join(" · ")}</p>}
        </div>
      );
    }
    case "discovery":
      return (
        <div className="rz-body rz-discovery">
          <Tag>
            Discoveries
            {recap.earlyEar.releases > 0 ? ` · early ear on ${pluralize(recap.earlyEar.releases, "release")}` : ""}
          </Tag>
          <h2 className="rz-title">
            {listening.newArtists > 0
              ? listening.newArtists === 1
                ? "One new voice met"
                : `${listening.newArtists.toLocaleString("en")} new voices met`
              : "You heard it first"}
          </h2>
          {listening.newArtists > 0 && (
            <Orbit count={listening.newArtists} seedValue={hashSeed(`${seed}-orbit`)}>
              <span className="rz-dial-value">{listening.newArtists.toLocaleString("en")}</span>
              <span className="rz-dial-year">new artists</span>
            </Orbit>
          )}
          {recap.earlyEar.releases > 0 && (
            <div className="rz-early">
              <p className="rz-note">
                You were one of the first listeners of {pluralize(recap.earlyEar.releases, "new release")}.
              </p>
              {recap.earlyEar.picks.length > 0 && (
                <ul className="rz-early-list">
                  {recap.earlyEar.picks.map((pick) => (
                    <li key={pick.releaseId}>
                      <Cover src={pick.artworkUrl} name={pick.releaseTitle} className="rz-cover-md" />
                      <span className="rz-crate-title">{pick.releaseTitle}</span>
                      <span className="rz-crate-artist">{pick.artistName}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      );
    case "support": {
      const { support } = recap;
      const spent = support.stemsBought + support.showsBacked > 0;
      return (
        <div className="rz-body rz-support">
          <Tag>Beyond the play button</Tag>
          <h2 className="rz-title">You backed artists directly</h2>
          <div className="rz-readouts">
            {support.followed > 0 && (
              <Readout value={support.followed} label={support.followed === 1 ? "artist followed" : "artists followed"} accent />
            )}
            {support.stemsBought > 0 && (
              <Readout value={support.stemsBought} label={support.stemsBought === 1 ? "stem bought" : "stems bought"} />
            )}
            {support.showsBacked > 0 && (
              <Readout value={support.showsBacked} label={support.showsBacked === 1 ? "live show backed" : "live shows backed"} />
            )}
          </div>
          {support.followedArtists.length > 0 && (
            <p className="rz-note">Following {listNames(support.followedArtists, support.followed)}.</p>
          )}
          {spent && <p className="rz-cue">At least 85% of every purchase goes to the artist</p>}
        </div>
      );
    }
    case "making": {
      const { making } = recap;
      return (
        <div className="rz-body rz-making">
          <Tag>
            {pluralize(making.remixesStarted, "remix", "remixes")} started
            {making.remixesPublished > 0 ? ` · ${making.remixesPublished.toLocaleString("en")} published` : ""}
          </Tag>
          <h2 className="rz-title">From listener to maker</h2>
          <Patchbay started={making.remixesStarted} published={making.remixesPublished} />
          <p className="rz-lede">
            {making.remixesPublished > 0
              ? "Every stem you reshaped kept its original artist's credit, all the way to your release."
              : "Every stem you reshape keeps its original artist's credit."}
          </p>
          {making.remixedArtists.length > 0 && (
            <p className="rz-cue">Built on music by {listNames(making.remixedArtists, making.remixedArtists.length)}</p>
          )}
        </div>
      );
    }
    case "dj":
      return (
        <div className="rz-body rz-dj">
          <Tag>
            Your AI DJ · {pluralize(recap.dj.sessions, "set")}
          </Tag>
          <h2 className="rz-title">
            {recap.dj.sessions === 1
              ? "One set built around your taste"
              : `${recap.dj.sessions.toLocaleString("en")} sets built around your taste`}
          </h2>
          <Decks
            spinning={playing}
            left={<span className="rz-deck-text">{recap.dj.sessions.toLocaleString("en")}<small>{recap.dj.sessions === 1 ? "set" : "sets"}</small></span>}
            right={
              recap.dj.plays > 0 ? (
                <span className="rz-deck-text">{recap.dj.plays.toLocaleString("en")}<small>{recap.dj.plays === 1 ? "song" : "songs"}</small></span>
              ) : (
                <span className="rz-deck-text"><small>Next set</small></span>
              )
            }
          />
          {recap.dj.plays > 0 && (
            <p className="rz-cue">{pluralize(recap.dj.plays, "song")} played, each one counted for its artist</p>
          )}
          <Link className="rz-inline-link" href={AI_DJ_HREF}>
            Start a new set
          </Link>
        </div>
      );
    case "outro": {
      if (listening.plays === 0) {
        return (
          <div className="rz-body rz-outro">
            <ResonanceSignature months={months} seed={seed} className="rz-signature-outro" />
            <Tag>Your {recap.year} in Resonance</Tag>
            <h2 className="rz-title is-upright">Your story starts with one song</h2>
            <p className="rz-lede">
              {recap.recording
                ? "Every play from now on finds its place here: your artists, your sound, and where your listening went."
                : "Allow Resonate to remember your plays in Privacy settings, and your year starts filling in."}
            </p>
            <div className="rz-outro-links">
              <Link className="rz-button rz-button-primary" href="/catalog">
                Find something to play
              </Link>
              {!recap.recording && (
                <Link className="rz-button" href="/settings?section=privacy">
                  Open Privacy settings
                </Link>
              )}
            </div>
          </div>
        );
      }
      if (ctx.sharing) {
        return (
          <div className="rz-body rz-outro is-sharing">
            <Tag>Share your year</Tag>
            <h2 className="rz-title is-upright">{archetype.name}</h2>
            {ctx.outroActions}
          </div>
        );
      }
      const peak = peakMonth(months);
      const topTrack = listening.topTracks[0];
      const topArtist = listening.topArtists[0];
      return (
        <div className="rz-body rz-outro is-summary">
          <div className="rz-outro-text">
            <Tag>Your {recap.year} in Resonance</Tag>
            <h2 className="rz-title is-upright">{archetype.name}</h2>
            <p className="rz-lede">{archetype.line}</p>
            <div className="rz-readouts">
              <Readout value={time.text} label="listened" />
              <Readout
                value={listening.artists.toLocaleString("en")}
                label={listening.artists === 1 ? "artist reached" : "artists reached"}
                accent
              />
              {recap.making.remixesStarted > 0 ? (
                <Readout
                  value={recap.making.remixesStarted.toLocaleString("en")}
                  label={recap.making.remixesStarted === 1 ? "remix" : "remixes"}
                />
              ) : (
                <Readout value={listening.plays.toLocaleString("en")} label="plays" />
              )}
            </div>
            {ctx.outroActions}
          </div>
          <figure className="rz-signature-card" aria-hidden="true">
            <span className="rz-signature-card-head">
              <span>Sonic signature · {recap.year}</span>
              {peak && <span>{peak.name.slice(0, 3)} peak</span>}
            </span>
            <ResonanceSignature months={months} seed={seed} className="rz-signature-outro" />
            <span className="rz-signature-card-foot">
              {[topTrack?.title, topArtist?.name].filter(Boolean).join(" · ")}
            </span>
          </figure>
        </div>
      );
    }
  }
}
