import Link from "next/link";
import { useState, type CSSProperties, type ReactNode } from "react";
import { AI_DJ_HREF } from "../../lib/aiDjRoute";
import type { YearRecap } from "../../lib/api";
import { artistProfileHref } from "../../lib/artistRoutes";
import { formatDay, formatListeningTime, pluralize } from "../../lib/listeningStats";
import {
  fairShareSlices,
  formatShare,
  momentPersona,
  peakMonth,
  type ResonanceArchetype,
  type ResonanceCardKind,
  stemLabel,
  type yearDays,
} from "../../lib/resonance";
import { ResonanceSignature } from "./ResonanceSignature";

export interface ResonanceCardContext {
  recap: YearRecap;
  months: number[];
  seed: string;
  days: ReturnType<typeof yearDays>;
  archetype: ResonanceArchetype;
  /** Stems that have joined the mix so far on the stems card. */
  stemsIn: number;
  soundOn: boolean;
  onPlayYear: () => void;
  /** The share panel and closing actions, rendered on the last card. */
  outroActions: ReactNode;
  /** The start buttons, rendered on the first card until the story starts. */
  startActions: ReactNode;
  /** The closing card shows the share panel instead of the summary. */
  sharing: boolean;
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "♪"
  );
}

function Cover({ src, name, className = "" }: { src: string | null; name: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`rz-cover ${className}`} aria-hidden="true">
      {src && !failed ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <span className="rz-cover-fallback">{initials(name)}</span>
      )}
    </span>
  );
}

function Kicker({ children }: { children: ReactNode }) {
  return <p className="rz-kicker">{children}</p>;
}

const SLICE_COLORS = ["#7C5CFF", "#FF6B4A", "#B79CFF", "#FFB199", "#5A3FD9", "rgba(244, 242, 255, 0.22)"];

function FairShareRing({ recap }: { recap: YearRecap }) {
  const slices = fairShareSlices(recap);
  const stops = slices.map((slice, index) => {
    const start = slices.slice(0, index).reduce((sum, item) => sum + item.share * 360, 0);
    const end = start + slice.share * 360;
    const color = slice.rest ? SLICE_COLORS[5] : SLICE_COLORS[index % 5];
    return `${color} ${start.toFixed(1)}deg ${end.toFixed(1)}deg`;
  });
  const style = { "--rz-ring": `conic-gradient(${stops.join(", ")})` } as CSSProperties;
  return (
    <div className="rz-fair">
      <div className="rz-fair-ring" style={style} aria-hidden="true">
        <span>{pluralize(recap.listening.artists, "artist")}</span>
      </div>
      <ul className="rz-fair-legend">
        {slices.map((slice, index) => (
          <li key={slice.name}>
            <span
              className="rz-dot"
              style={{ background: slice.rest ? SLICE_COLORS[5] : SLICE_COLORS[index % 5] }}
              aria-hidden="true"
            />
            <span className="rz-fair-name">{slice.name}</span>
            <span className="rz-fair-share">{formatShare(slice.share)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Static bar heights for a stem lane: a fixed pattern per stem kind. */
function laneBars(type: string): number[] {
  let seed = 7;
  for (const char of type) seed = (seed * 31 + char.charCodeAt(0)) % 9973;
  return Array.from({ length: 28 }, (_, index) => {
    seed = (seed * 48271) % 2147483647;
    const base = type === "drums" ? (index % 4 === 0 ? 0.95 : 0.35) : 0.4 + 0.5 * Math.abs(Math.sin(index / 3 + seed));
    return Math.max(0.15, Math.min(1, base * (0.75 + (seed % 100) / 400)));
  });
}

function StemLanes({ recap, stemsIn, soundOn }: { recap: YearRecap; stemsIn: number; soundOn: boolean }) {
  const stems = recap.soundtrack?.stems ?? [];
  return (
    <ol className={`rz-lanes${soundOn ? "" : " is-silent"}`}>
      {stems.map((stem, index) => {
        const on = soundOn ? index < stemsIn : true;
        return (
          <li
            key={stem.id}
            className={`rz-lane${on ? " is-on" : ""}`}
            style={{ "--rz-lane-delay": `${index * 0.5}s` } as CSSProperties}
          >
            <span className="rz-lane-name">{stemLabel(stem.type)}</span>
            <span className="rz-lane-bars" aria-hidden="true">
              {laneBars(stem.type).map((height, bar) => (
                <span key={bar} style={{ transform: `scaleY(${height})` }} />
              ))}
            </span>
            <span className="visually-hidden">{on ? "playing" : "waiting"}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Stat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="rz-stat">
      <span className="rz-stat-value">{value}</span>
      <span className="rz-stat-label">{label}</span>
    </div>
  );
}

function listNames(names: string[], total: number) {
  if (names.length === 0) return "";
  const rest = total - names.length;
  const joined = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return rest > 0 ? `${names.join(", ")} and ${rest.toLocaleString("en")} more` : joined;
}

/** The content of one card. Headings are h2 so each card reads as a section. */
export function ResonanceCardContent({ kind, ctx }: { kind: ResonanceCardKind; ctx: ResonanceCardContext }) {
  const { recap, months, seed, days, archetype } = ctx;
  const { listening } = recap;
  const time = formatListeningTime(listening.minutes);

  switch (kind) {
    case "intro": {
      const empty = listening.plays === 0;
      return (
        <div className="rz-body rz-intro">
          <ResonanceSignature months={months} seed={seed} pulse className="rz-signature-hero" />
          <Kicker>Your {recap.year}, played back</Kicker>
          <h2 className="rz-title">{empty ? "Your Resonance starts now" : "Your year in resonance"}</h2>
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
    case "time": {
      const peak = peakMonth(months);
      return (
        <div className="rz-body rz-time">
          <Kicker>Time together</Kicker>
          <p className="rz-giant">
            {time.value}
            <span>{time.unit}</span>
          </p>
          <h2 className="rz-title">of music in {recap.year}</h2>
          <div className="rz-stats">
            <Stat value={listening.plays.toLocaleString("en")} label={listening.plays === 1 ? "play" : "plays"} />
            <Stat value={days.activeDays.toLocaleString("en")} label={days.activeDays === 1 ? "day with music" : "days with music"} />
            {days.longestStreakDays > 1 && <Stat value={days.longestStreakDays} label="days in a row, at best" />}
          </div>
          {peak && (
            <p className="rz-note">
              Your loudest month was <strong>{peak.name}</strong>.
            </p>
          )}
          <div className="rz-months" aria-hidden="true">
            {months.map((minutes, index) => {
              const max = Math.max(...months, 1);
              return <span key={index} className={peak?.index === index ? "is-peak" : ""} style={{ transform: `scaleY(${Math.max(0.04, minutes / max)})` }} />;
            })}
          </div>
        </div>
      );
    }
    case "first": {
      const first = recap.firstPlay!;
      return (
        <div className="rz-body rz-first">
          <Kicker>Where it began</Kicker>
          <h2 className="rz-title">Your first song of {recap.year}</h2>
          <p className="rz-big-name">{first.title}</p>
          <p className="rz-lede">by {first.artistName}</p>
          <p className="rz-note">Played {formatDay(first.playedAt.slice(0, 10), { weekday: "long", day: "numeric", month: "long" })}.</p>
        </div>
      );
    }
    case "top-artist": {
      const artist = listening.topArtists[0];
      return (
        <div className="rz-body rz-spotlight">
          <Kicker>Your artist of the year</Kicker>
          <Cover src={artist.artworkUrl} name={artist.name} className="rz-cover-xl" />
          <h2 className="rz-title rz-artist-name">{artist.name}</h2>
          <div className="rz-stats">
            <Stat value={formatListeningTime(artist.minutes).text} label="together" />
            <Stat value={formatShare(artist.share)} label="of your listening" />
            <Stat value={artist.tracks} label={artist.tracks === 1 ? "song" : "songs"} />
          </div>
          {artist.artistId && (
            <Link className="rz-inline-link" href={artistProfileHref(artist.artistId)}>
              Visit {artist.name}
            </Link>
          )}
        </div>
      );
    }
    case "fair-share":
      return (
        <div className="rz-body rz-fair-card">
          <Kicker>Where your listening went</Kicker>
          <h2 className="rz-title">Your year reached {pluralize(listening.artists, "artist")}</h2>
          <FairShareRing recap={recap} />
          <p className="rz-note rz-fair-note">
            <strong>Fair by design.</strong> On Resonate your listening counts for the artists you actually play, never
            pooled with everyone else&apos;s.
          </p>
        </div>
      );
    case "tracks":
      return (
        <div className="rz-body rz-tracks">
          <Kicker>On repeat</Kicker>
          <h2 className="rz-title">Your songs of {recap.year}</h2>
          <ol className="rz-track-list">
            {listening.topTracks.slice(0, 5).map((track, index) => (
              <li key={track.trackId} style={{ "--rz-i": index } as CSSProperties}>
                <span className="rz-rank">{index + 1}</span>
                <Cover src={track.artworkUrl} name={track.title} className="rz-cover-sm" />
                <span className="rz-track-text">
                  <span className="rz-track-title">{track.title}</span>
                  <span className="rz-track-artist">{track.artistName}</span>
                </span>
                <span className="rz-track-plays">{pluralize(track.plays, "play")}</span>
              </li>
            ))}
          </ol>
          {listening.topTracks.some((track) => track.available) && (
            <button type="button" className="rz-button rz-button-primary" onClick={ctx.onPlayYear}>
              Play your year
            </button>
          )}
        </div>
      );
    case "stems": {
      const track = recap.soundtrack!;
      return (
        <div className="rz-body rz-stems">
          <Kicker>Taken apart</Kicker>
          <h2 className="rz-title">Your #1, layer by layer</h2>
          <p className="rz-lede">
            <strong>{track.title}</strong> by {track.artistName}. Every song on Resonate opens up into stems you can
            remix. {ctx.soundOn ? "Listen to it build." : "Here are its layers."}
          </p>
          <StemLanes recap={recap} stemsIn={ctx.stemsIn} soundOn={ctx.soundOn} />
          <Link className="rz-inline-link" href={`/release/${encodeURIComponent(track.releaseId)}`}>
            See its stems
          </Link>
        </div>
      );
    }
    case "sound": {
      const persona = momentPersona(listening.moments);
      return (
        <div className="rz-body rz-sound">
          <Kicker>Your sound</Kicker>
          <h2 className="rz-title">{persona ? `You were ${persona.persona}` : "How your year sounded"}</h2>
          {listening.genres.length > 0 && (
            <ul className="rz-pills" aria-label="Top genres">
              {listening.genres.slice(0, 3).map((genre) => (
                <li key={genre.name} className="rz-pill is-genre">
                  {genre.name} <span>{formatShare(genre.share)}</span>
                </li>
              ))}
            </ul>
          )}
          {listening.moods.length > 0 && (
            <ul className="rz-pills" aria-label="Top moods">
              {listening.moods.slice(0, 4).map((mood) => (
                <li key={mood.name} className="rz-pill is-mood">
                  {mood.name}
                </li>
              ))}
            </ul>
          )}
          {persona && (
            <p className="rz-note">
              Most of your plays came in the <strong>{persona.label.toLowerCase()}</strong>.
            </p>
          )}
        </div>
      );
    }
    case "discovery":
      return (
        <div className="rz-body rz-discovery">
          <Kicker>Discoveries</Kicker>
          {listening.newArtists > 0 ? (
            <>
              <p className="rz-giant">{listening.newArtists.toLocaleString("en")}</p>
              <h2 className="rz-title">{listening.newArtists === 1 ? "new artist met this year" : "new artists met this year"}</h2>
            </>
          ) : (
            <h2 className="rz-title">You heard it first</h2>
          )}
          {recap.earlyEar.releases > 0 && (
            <div className="rz-early">
              <p className="rz-note">
                <strong>Early ear:</strong> you were one of the first listeners of{" "}
                {pluralize(recap.earlyEar.releases, "new release")}.
              </p>
              <ul className="rz-early-list">
                {recap.earlyEar.picks.map((pick) => (
                  <li key={pick.releaseId}>
                    <Cover src={pick.artworkUrl} name={pick.releaseTitle} className="rz-cover-md" />
                    <span className="rz-track-title">{pick.releaseTitle}</span>
                    <span className="rz-track-artist">{pick.artistName}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      );
    case "support": {
      const { support } = recap;
      const spent = support.stemsBought + support.showsBacked > 0;
      return (
        <div className="rz-body rz-support">
          <Kicker>Beyond the play button</Kicker>
          <h2 className="rz-title">You backed artists directly</h2>
          <div className="rz-stats rz-stats-stack">
            {support.followed > 0 && (
              <Stat
                value={support.followed}
                label={`${support.followed === 1 ? "artist" : "artists"} followed${support.followedArtists.length ? `: ${listNames(support.followedArtists, support.followed)}` : ""}`}
              />
            )}
            {support.stemsBought > 0 && (
              <Stat
                value={support.stemsBought}
                label={`${support.stemsBought === 1 ? "stem" : "stems"} bought, from ${pluralize(Math.max(1, support.stemArtists), "artist")}`}
              />
            )}
            {support.showsBacked > 0 && <Stat value={support.showsBacked} label={support.showsBacked === 1 ? "live show backed" : "live shows backed"} />}
          </div>
          {spent && <p className="rz-note">At least 85% of every purchase on Resonate goes to the artist.</p>}
        </div>
      );
    }
    case "making": {
      const { making } = recap;
      return (
        <div className="rz-body rz-making">
          <Kicker>You made music too</Kicker>
          <p className="rz-giant">{making.remixesStarted}</p>
          <h2 className="rz-title">{making.remixesStarted === 1 ? "remix started" : "remixes started"}</h2>
          {making.remixesPublished > 0 && (
            <p className="rz-lede">{pluralize(making.remixesPublished, "remix", "remixes")} published, credited to the original artists.</p>
          )}
          {making.remixedArtists.length > 0 && (
            <p className="rz-note">Built on music by {listNames(making.remixedArtists, making.remixedArtists.length)}.</p>
          )}
        </div>
      );
    }
    case "dj":
      return (
        <div className="rz-body rz-dj">
          <Kicker>Your AI DJ</Kicker>
          <p className="rz-giant">{recap.dj.sessions}</p>
          <h2 className="rz-title">{recap.dj.sessions === 1 ? "set built around your taste" : "sets built around your taste"}</h2>
          {recap.dj.plays > 0 && (
            <p className="rz-lede">It played you {pluralize(recap.dj.plays, "song")}, each one counted for its artist.</p>
          )}
          <Link className="rz-inline-link" href={AI_DJ_HREF}>
            Start a new set
          </Link>
        </div>
      );
    case "outro":
      if (listening.plays === 0) {
        return (
          <div className="rz-body rz-outro">
            <ResonanceSignature months={months} seed={seed} className="rz-signature-outro" />
            <Kicker>Your {recap.year} in Resonance</Kicker>
            <h2 className="rz-title">Your story starts with one song</h2>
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
            <Kicker>Share your year</Kicker>
            <h2 className="rz-title">{archetype.name}</h2>
            {ctx.outroActions}
          </div>
        );
      }
      return (
        <div className="rz-body rz-outro">
          <ResonanceSignature months={months} seed={seed} className="rz-signature-outro" />
          <Kicker>Your {recap.year} in Resonance</Kicker>
          <h2 className="rz-title">{archetype.name}</h2>
          <p className="rz-lede">{archetype.line}</p>
          {listening.plays > 0 && (
            <div className="rz-stats rz-stats-compact">
              <Stat value={time.text} label="listened" />
              <Stat value={listening.artists.toLocaleString("en")} label={listening.artists === 1 ? "artist reached" : "artists reached"} />
            </div>
          )}
          {ctx.outroActions}
        </div>
      );
  }
}
