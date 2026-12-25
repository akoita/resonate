import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { AI_DJ_HREF } from "../../lib/aiDjRoute";
import type { YearRecap } from "../../lib/api";
import { artistProfileHref } from "../../lib/artistRoutes";
import { formatDay, formatListeningTime, topMoment } from "../../lib/listeningStats";
import {
  formatShare,
  hashSeed,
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
import type { Translator } from "../../i18n/translator";
import { useResonanceWords } from "./useResonanceWords";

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

function listNames(names: string[], total: number, t: Translator<"Resonance">) {
  if (names.length === 0) return "";
  const rest = total - names.length;
  const joined = names.length === 1 ? names[0] : t("names.and", { names: names.slice(0, -1).join(", "), last: names[names.length - 1] });
  return rest > 0 ? t("names.more", { names: names.join(", "), rest }) : joined;
}

function percentOf(part: number, whole: number) {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

/** Time together: the month dial, with the months around the peak to pick from. */
function TimeCard({ ctx }: { ctx: ResonanceCardContext }) {
  const words = useResonanceWords();
  const t = useTranslations("Resonance");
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
        {words.count("play", listening.plays)}
        {peak ? t("time.peakIn", { month: words.month(peak.index) }) : ""}
      </Tag>
      <h2 className="rz-title">{t("time.together", { text: time.text })}</h2>
      <MonthDial
        months={months}
        peak={peak?.index ?? null}
        selected={chosen}
        year={recap.year}
        centre={words.count("play", listening.plays)}
      />
      {peak && chosen !== null && (
        <>
          <MonthChips months={months} peak={peak.index} selected={chosen} onSelect={setSelected} />
          <p className="rz-cue" aria-live="polite">
            {t("time.monthCue", { month: words.month(chosen), text: formatListeningTime(months[chosen] ?? 0).text, percentOf: percentOf(months[chosen] ?? 0, total) })}
          </p>
        </>
      )}
      {!ctx.shared && days.activeDays > 0 && (
        <p className="rz-note">
          {t.rich("time.musicOn", { count: words.count("day", days.activeDays), strong: (chunks) => <strong>{chunks}</strong> })}
          {days.longestStreakDays > 1 ? (
            <>
              {t.rich("time.run", { longestStreakDays: days.longestStreakDays, strong: (chunks) => <strong>{chunks}</strong> })}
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
  const words = useResonanceWords();
  const t = useTranslations("Resonance");
  const tListening = useTranslations("Listening");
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
            words.count("artist", listening.artists),
            words.count("play", listening.plays),
            recap.making.remixesStarted > 0
              ? words.count("remix", recap.making.remixesStarted)
              : words.count("song", listening.tracks),
          ];
      return (
        <div className="rz-body rz-intro">
          <div className="rz-ring-stage">
            <ResonanceSignature months={months} seed={seed} pulse className="rz-signature-hero" />
            <IntroLabels labels={labels} />
          </div>
          <Tag>{t("intro.tag", { year: recap.year })}</Tag>
          <h2 className="rz-title is-upright">{empty ? t("intro.startsNow") : t("intro.title")}</h2>
          <p className="rz-lede">
            {empty
              ? recap.recording
                ? t("intro.noPlays")
                : t("intro.notRemembered")
              : t("intro.lede")}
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
          <Tag>{t("first.tag", { day })}</Tag>
          <h2 className="rz-title">{first.title}</h2>
          <NeedleDrop cover={cover} title={first.title} />
          <p className="rz-lede">
            {t.rich("first.lede", { year: recap.year, artistName: first.artistName, strong: (chunks) => <strong>{chunks}</strong> })}
          </p>
        </div>
      );
    }
    case "top-artist": {
      const artist = listening.topArtists[0];
      return (
        <div className="rz-body rz-spotlight">
          <Tag>{t("topArtist.tag", { text: formatListeningTime(artist.minutes).text })}</Tag>
          <StagePoster name={artist.name} cover={artist.artworkUrl}>
            <h2 className="rz-title">{artist.name}</h2>
          </StagePoster>
          <p className="rz-lede">
            {t.rich("topArtist.lede", { count: words.count("play", artist.plays), count2: words.count("song", artist.tracks), share: formatShare(artist.share), strong: (chunks) => <strong>{chunks}</strong>, strong2: (chunks) => <strong>{chunks}</strong> })}
          </p>
          {artist.artistId && (
            <Link className="rz-inline-link" href={artistProfileHref(artist.artistId)}>
              {t("topArtist.visit", { name: artist.name })}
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
          <Tag>{t("fair.tag", { count: words.count("artist", listening.artists) })}</Tag>
          <h2 className="rz-title">{t("fair.title", { count: words.count("artist", listening.artists) })}</h2>
          <RecordRow artists={top} />
          <p className="rz-cue">
            {t("fair.ranked", { isRest: (rest > 0) ? "yes" : "no", count: words.count("moreArtist", rest) })}
          </p>
        </div>
      );
    }
    case "tracks": {
      const tracks = listening.topTracks.slice(0, 5);
      return (
        <div className="rz-body rz-tracks">
          <Tag>{t("tracks.tag")}</Tag>
          <h2 className="rz-title">{t("tracks.title", { year: recap.year })}</h2>
          <Crate tracks={tracks} />
          {!ctx.shared && listening.topTracks.some((track) => track.available) && (
            <div className="rz-outro-links">
              <button type="button" className="rz-button rz-button-primary" onClick={ctx.onPlayYear}>
                {t("playYear")}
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
          <Tag>{t("stems.tag", { count: words.count("piece", track.stems.length) })}</Tag>
          <h2 className="rz-title">
            {track.title} <span className="rz-title-by">{t("stems.by", { artistName: track.artistName })}</span>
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
            {ctx.soundOn ? t("stems.press") : t("stems.every")}
          </p>
          <Link className="rz-inline-link" href={`/release/${encodeURIComponent(track.releaseId)}`}>
            {t("stems.see")}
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
              {t("sound.peak", { moment: top, hours: tListening(`hours.${top}`), percentOf: percentOf(listening.moments[top], total) })}
            </Tag>
          )}
          <h2 className="rz-title">{persona ? t("sound.youWere", { moment: persona.moment }) : t("sound.title")}</h2>
          {top && <MomentDial moments={listening.moments} top={top} />}
          {genres.length > 0 && (
            <ul className="rz-genres" aria-label={t("sound.genresAria")}>
              {genres.map((genre, index) => (
                <li key={genre.name} className={index === 0 ? "is-top" : ""}>
                  {genre.name} <span>{formatShare(genre.share)}</span>
                </li>
              ))}
            </ul>
          )}
          {moods.length > 0 && <p className="rz-cue">{t("sound.moods", { moods: moods.join(" · ") })}</p>}
        </div>
      );
    }
    case "discovery":
      return (
        <div className="rz-body rz-discovery">
          <Tag>
            {t("discovery.tag", { isReleases: (recap.earlyEar.releases > 0) ? "yes" : "no", count: words.count("release", recap.earlyEar.releases) })}
          </Tag>
          <h2 className="rz-title">
            {listening.newArtists > 0
              ? listening.newArtists === 1
                ? t("discovery.one")
                : t("discovery.many", { newArtists: listening.newArtists.toLocaleString(words.locale) })
              : t("discovery.first")}
          </h2>
          {listening.newArtists > 0 && (
            <Orbit count={listening.newArtists} seedValue={hashSeed(`${seed}-orbit`)}>
              <span className="rz-dial-value">{listening.newArtists.toLocaleString(words.locale)}</span>
              <span className="rz-dial-year">{t("discovery.newArtists")}</span>
            </Orbit>
          )}
          {recap.earlyEar.releases > 0 && (
            <div className="rz-early">
              <p className="rz-note">
                {t("discovery.early", { count: words.count("newRelease", recap.earlyEar.releases) })}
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
          <Tag>{t("support.tag")}</Tag>
          <h2 className="rz-title">{t("support.title")}</h2>
          <div className="rz-readouts">
            {support.followed > 0 && (
              <Readout value={support.followed} label={support.followed === 1 ? t("support.followedOne") : t("support.followedMany")} accent />
            )}
            {support.stemsBought > 0 && (
              <Readout value={support.stemsBought} label={support.stemsBought === 1 ? t("support.stemOne") : t("support.stemMany")} />
            )}
            {support.showsBacked > 0 && (
              <Readout value={support.showsBacked} label={support.showsBacked === 1 ? t("support.showOne") : t("support.showMany")} />
            )}
          </div>
          {support.followedArtists.length > 0 && (
            <p className="rz-note">{t("support.following", { listNames: listNames(support.followedArtists, support.followed, t) })}</p>
          )}
          {spent && <p className="rz-cue">{t("support.share")}</p>}
        </div>
      );
    }
    case "making": {
      const { making } = recap;
      return (
        <div className="rz-body rz-making">
          <Tag>
            {t("making.tag", { count: words.count("remix", making.remixesStarted), isRemixesPublished: (making.remixesPublished > 0) ? "yes" : "no", remixesPublished: making.remixesPublished.toLocaleString(words.locale) })}
          </Tag>
          <h2 className="rz-title">{t("making.title")}</h2>
          <Patchbay started={making.remixesStarted} published={making.remixesPublished} />
          <p className="rz-lede">
            {making.remixesPublished > 0
              ? t("making.kept")
              : t("making.keeps")}
          </p>
          {making.remixedArtists.length > 0 && (
            <p className="rz-cue">{t("making.builtOn", { listNames: listNames(making.remixedArtists, making.remixedArtists.length, t) })}</p>
          )}
        </div>
      );
    }
    case "dj":
      return (
        <div className="rz-body rz-dj">
          <Tag>
            {t("dj.tag", { count: words.count("set", recap.dj.sessions) })}
          </Tag>
          <h2 className="rz-title">
            {recap.dj.sessions === 1
              ? t("dj.one")
              : t("dj.many", { sessions: recap.dj.sessions.toLocaleString(words.locale) })}
          </h2>
          <Decks
            spinning={playing}
            left={<span className="rz-deck-text">{recap.dj.sessions.toLocaleString(words.locale)}<small>{recap.dj.sessions === 1 ? t("dj.set") : t("dj.sets")}</small></span>}
            right={
              recap.dj.plays > 0 ? (
                <span className="rz-deck-text">{recap.dj.plays.toLocaleString(words.locale)}<small>{recap.dj.plays === 1 ? t("dj.song") : t("dj.songs")}</small></span>
              ) : (
                <span className="rz-deck-text"><small>{t("dj.next")}</small></span>
              )
            }
          />
          {recap.dj.plays > 0 && (
            <p className="rz-cue">{t("dj.played", { count: words.count("song", recap.dj.plays) })}</p>
          )}
          <Link className="rz-inline-link" href={AI_DJ_HREF}>
            {t("dj.start")}
          </Link>
        </div>
      );
    case "outro": {
      if (listening.plays === 0) {
        return (
          <div className="rz-body rz-outro">
            <ResonanceSignature months={months} seed={seed} className="rz-signature-outro" />
            <Tag>{t("outro.yourYear", { year: recap.year })}</Tag>
            <h2 className="rz-title is-upright">{t("outro.emptyTitle")}</h2>
            <p className="rz-lede">
              {recap.recording
                ? t("outro.emptyBody")
                : t("outro.allow")}
            </p>
            <div className="rz-outro-links">
              <Link className="rz-button rz-button-primary" href="/catalog">
                {t("outro.find")}
              </Link>
              {!recap.recording && (
                <Link className="rz-button" href="/settings?section=privacy">
                  {t("outro.privacy")}
                </Link>
              )}
            </div>
          </div>
        );
      }
      if (ctx.sharing) {
        return (
          <div className="rz-body rz-outro is-sharing">
            <Tag>{t("outro.share")}</Tag>
            <h2 className="rz-title is-upright">{t(`archetype.${archetype.key}.name`)}</h2>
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
            <Tag>{t("outro.yourYear", { year: recap.year })}</Tag>
            <h2 className="rz-title is-upright">{t(`archetype.${archetype.key}.name`)}</h2>
            <p className="rz-lede">{t(`archetype.${archetype.key}.line`, { name: listening.topArtists[0]?.name ?? "" })}</p>
            <div className="rz-readouts">
              <Readout value={time.text} label={t("readout.listened")} />
              <Readout
                value={listening.artists.toLocaleString(words.locale)}
                label={listening.artists === 1 ? t("readout.artist") : t("readout.artists")}
                accent
              />
              {recap.making.remixesStarted > 0 ? (
                <Readout
                  value={recap.making.remixesStarted.toLocaleString(words.locale)}
                  label={recap.making.remixesStarted === 1 ? t("readout.remix") : t("readout.remixes")}
                />
              ) : (
                <Readout value={listening.plays.toLocaleString(words.locale)} label={t("readout.plays")} />
              )}
            </div>
            {ctx.outroActions}
          </div>
          <figure className="rz-signature-card" aria-hidden="true">
            <span className="rz-signature-card-head">
              <span>{t("outro.signature", { year: recap.year })}</span>
              {peak && <span>{t("outro.peak", { monthShort: words.monthShort(peak.index) })}</span>}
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
