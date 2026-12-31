import {
  NearNames,
  artistKey,
  artistNames,
  compareNames,
  readTitle,
  sameLength,
  type OwnSong,
  type ReleasedSong,
} from "../modules/library/catalog_match_text";

/** #3180: reading a listener's file names against an artist's release. */
const released = (title: string, artists: string[], album?: string, duration?: number): ReleasedSong =>
  ({ title, artists, album, duration });
const confidence = (own: OwnSong, song: ReleasedSong) => compareNames(own, song)?.confidence ?? null;

describe("reading a title", () => {
  it("drops what a file or an edition adds around the song", () => {
    expect(readTitle("01 - Bohemian Rhapsody (Remastered 2011).flac"))
      .toEqual({ core: "bohemian rhapsody", bare: "bohemian rhapsody", versions: [], featured: [] });
    expect(readTitle("2-07. Get Lucky [feat. Pharrell Williams] - Album Version"))
      .toMatchObject({ core: "get lucky", versions: [], featured: ["pharrell williams"] });
    expect(readTitle("Song_Name (Explicit) (Official Video)").core).toBe("song name");
  });

  it("keeps what makes it another recording, and brackets it does not know", () => {
    expect(readTitle("Clair de lune - Radio Edit").versions).toEqual(["radio edit"]);
    expect(readTitle("Moon (Kygo Remix)").versions).toEqual(["kygo remix"]);
    expect(readTitle("I Want You (She’s So Heavy) [2019 Mix]"))
      .toEqual({ core: "i want you shes so heavy", bare: "i want you", versions: ["2019 mix"], featured: [] });
    // A number that is the title stays.
    expect(readTitle("99 Luftballons").core).toBe("99 luftballons");
    expect(readTitle("1979").core).toBe("1979");
  });
});

describe("reading artists", () => {
  it("names each artist of a credit, however they are joined", () => {
    expect(artistNames("Simon & Garfunkel")).toEqual(["simon", "garfunkel"]);
    expect(artistNames("The Roots feat. Erykah Badu")).toEqual(["roots", "erykah badu"]);
    expect(artistKey("Zoé Lune, Max Roy")).toBe(artistKey("Max Roy & Zoe Lune"));
  });
});

describe("the same recording, by its names", () => {
  it("is sure when only the writing differs", () => {
    expect(confidence({ title: "01 - Bohemian Rhapsody (Remastered 2011)", artist: "Queen", duration: 354 },
      released("Bohemian Rhapsody", ["Queen"], "A Night at the Opera", 355))).toBe("sure");
    expect(confidence({ title: "Mrs. Robinson", artist: "Simon and Garfunkel" },
      released("Mrs Robinson", ["Simon & Garfunkel"]))).toBe("sure");
    expect(confidence({ title: "Get Lucky (feat. Pharrell Williams)", artist: "Daft Punk" },
      released("Get Lucky", ["Daft Punk", "Pharrell Williams"]))).toBe("sure");
  });

  it("is likely through a typo or a file name", () => {
    expect(confidence({ title: "Bohemian Rapsody", artist: "Queen" }, released("Bohemian Rhapsody", ["Queen"]))).toBe("likely");
    expect(confidence({ title: "Queen - Bohemian Rhapsody", artist: null }, released("Bohemian Rhapsody", ["Queen"]))).toBe("likely");
    expect(confidence({ title: "Track 7", artist: null, sourcePath: "Music/07 Queen - Bohemian Rhapsody.mp3" },
      released("Bohemian Rhapsody", ["Queen"]))).toBe("likely");
    expect(confidence({ title: "12 Moonlight", artist: "Zoé" }, released("Moonlight", ["Zoé"]))).toBe("likely");
    expect(confidence({ title: "99 Luftballons", artist: "Nena" }, released("99 Luftballons", ["Nena"]))).toBe("sure");
    expect(confidence({ title: "Nuits blanches a Paris", artist: "Zoe Lunete" },
      released("Nuits blanches à Paris", ["Zoé Lunette"]))).toBe("likely");
    expect(confidence({ title: "Moon Light", artist: "Zoé" }, released("Moonlight", ["Zoé"]))).toBe("likely");
  });

  it("asks the listener when names or lengths leave a doubt", () => {
    expect(confidence({ title: "Moon", artist: "Zoé", duration: 200 }, released("Moon", ["Zoé"], "x", 260))).toBe("check");
    expect(confidence({ title: "Les nuits blanches de Paris", artist: "Zoé Lune" },
      released("Nuits blanches de Paris", ["Zoé Lune"]))).toBe("check");
    // One letter off in a short name: perhaps a mistake, perhaps someone else.
    expect(confidence({ title: "Moonlight", artist: "Zoe Lunne" }, released("Moonlight", ["Zoé Lune"]))).toBe("check");
    expect(confidence({ title: "Moonlight", artist: null, album: "Night Album" },
      released("Moonlight", ["Zoé"], "Night Album"))).toBe("check");
  });

  it("trusts the album and the length when the file names no artist", () => {
    expect(confidence({ title: "Moonlight", artist: null, album: "Night Album", duration: 200 },
      released("Moonlight", ["Zoé"], "Night Album (Deluxe Edition)", 201))).toBe("likely");
  });

  it("never takes another version, another artist or a short look-alike for the song", () => {
    expect(confidence({ title: "Bohemian Rhapsody (Live)", artist: "Queen" }, released("Bohemian Rhapsody", ["Queen"]))).toBeNull();
    expect(confidence({ title: "Clair de lune - Radio Edit", artist: "Zoé" }, released("Clair de lune", ["Zoé"]))).toBeNull();
    expect(confidence({ title: "Moon (Kygo Remix)", artist: "Zoé" }, released("Moon (Tiësto Remix)", ["Zoé"]))).toBeNull();
    expect(confidence({ title: "Moonlight", artist: "Someone Else" }, released("Moonlight", ["Zoé Lune"]))).toBeNull();
    expect(confidence({ title: "Home", artist: "Zoé" }, released("Rome", ["Zoé"]))).toBeNull();
    expect(confidence({ title: "Lune", artist: "Zoé" }, released("Lunne", ["Zoé"]))).toBeNull();
    // Long titles one word apart are two songs, and so are two parts or two numbers.
    expect(confidence({ title: "Symphony No. 5 in C minor: Allegro", artist: "Zoé" },
      released("Symphony No. 5 in C minor: Andante", ["Zoé"]))).toBeNull();
    expect(confidence({ title: "The Long Night, Pt. 1", artist: "Zoé" }, released("The Long Night, Pt. 2", ["Zoé"]))).toBeNull();
    expect(confidence({ title: "Suite II", artist: "Zoé" }, released("Suite III", ["Zoé"]))).toBeNull();
    expect(confidence({ title: "Moonlight", artist: "Zoé" }, released("Moonlight Sonata", ["Zoé"]))).toBeNull();
    // Two brackets that say different things are two songs; one bracket only is the same song.
    expect(confidence({ title: "Suite (Part II)", artist: "Zoé" }, released("Suite (Part I)", ["Zoé"]))).toBeNull();
    expect(confidence({ title: "Sonata (Adagio)", artist: "Zoé", duration: 200 }, released("Sonata (Allegro)", ["Zoé"], undefined, 203))).toBeNull();
    expect(confidence({ title: "Sonata (Adagio)", artist: "Zoé" }, released("Sonata (adagio)", ["Zoé"]))).toBe("sure");
    expect(confidence({ title: "Sonata", artist: "Zoé" }, released("Sonata (Adagio)", ["Zoé"]))).toBe("likely");
    expect(confidence({ title: "Moonlight", artist: "Zoé Lune" }, released("Moonlight", ["Zoé Soleil"]))).toBeNull();
    expect(confidence({ title: "Track 03", artist: null, album: "Night Album", duration: 200 },
      released("Moonlight", ["Zoé"], "Night Album", 200))).toBeNull();
  });

  it("says when the names were written differently", () => {
    expect(compareNames({ title: "Moon", artist: "Zoé" }, released("Moon", ["Zoé"]))?.namesDiffer).toBe(false);
    expect(compareNames({ title: "01 Moon", artist: "Zoé" }, released("Moon", ["Zoé"]))?.namesDiffer).toBe(true);
  });
});

describe("lengths", () => {
  it("allows a few seconds of silence, and says nothing without both", () => {
    expect(sameLength(200, 203)).toBe(true);
    expect(sameLength(200, 230)).toBe(false);
    expect(sameLength(200, null)).toBeNull();
  });
});

describe("names one mistake away", () => {
  it("finds a letter more, less or changed, and nothing further", () => {
    const names = new NearNames(["zoe lune", "queen", "abba"]);
    expect(names.near("zoe lunne")).toEqual(["zoe lune"]);
    expect(names.near("zoe lume")).toEqual(["zoe lune"]);
    expect(names.near("quen")).toEqual(["queen"]);
    expect(names.near("zoe moon")).toEqual([]);
    // Short names are told apart by every letter.
    expect(names.near("abbe")).toEqual([]);
  });
});
