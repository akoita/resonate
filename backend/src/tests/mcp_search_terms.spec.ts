import { mcpEnergyAsk, mcpFitsAWholeWord, mcpSearchTerms, mcpTermScore, moodSpellings, MCP_SEARCH_TERMS_MAX } from "../modules/catalog/mcp_search_terms";

describe("plain-words catalog search terms (#2853)", () => {
  it("keeps the words that describe the music and drops filler", () => {
    expect(mcpSearchTerms("Find some calm electronic music")).toEqual(["calm", "electronic"]);
    expect(mcpSearchTerms("Play me something by Booba, please!")).toEqual(["booba"]);
    expect(mcpSearchTerms("lo-fi hip-hop R&B")).toEqual(["lo-fi", "hip-hop", "r&b"]);
    expect(mcpSearchTerms("Calm calm CALM")).toEqual(["calm"]);
    expect(mcpSearchTerms("  ")).toEqual([]);
  });

  it("caps the number of words searched", () => {
    expect(mcpSearchTerms("one two three four five six seven eight")).toHaveLength(MCP_SEARCH_TERMS_MAX);
  });

  it("looks for a mood in the spellings artists type", () => {
    expect(moodSpellings("dreamy")).toEqual(["dreamy", "Dreamy", "DREAMY"]);
  });

  it("ranks genre and mood fits above title and name fits", () => {
    const terms = ["calm", "electronic"];
    const both = mcpTermScore({ title: "Still Water", genre: "Electronic", moods: ["Calm"], names: [] }, terms);
    const genreOnly = mcpTermScore({ title: "Rush", genre: "Electronic", moods: ["Energetic"], names: [] }, terms);
    const titleOnly = mcpTermScore({ title: "Calm Down", genre: "Rap", moods: [], names: [] }, terms);
    const trackOnly = mcpTermScore({ title: "Other", genre: null, moods: [], names: [] }, terms);
    expect(both).toBeGreaterThan(genreOnly);
    expect(genreOnly).toBeGreaterThan(titleOnly);
    expect(trackOnly).toBe(1);
  });

  it("fits whole words only", () => {
    const trap = mcpTermScore({ title: "Night", genre: "Trap", moods: ["Chill"], names: [] }, ["chill", "rap"]);
    const rap = mcpTermScore({ title: "Night", genre: "Rap", moods: ["Chill"], names: [] }, ["chill", "rap"]);
    expect(rap).toBeGreaterThan(trap);
    expect(mcpTermScore({ title: "x", genre: "Hip-Hop", moods: [], names: [] }, ["hip-hop"])).toBe(2);
  });

  it("reads the energy a request asks for, in English and French", () => {
    expect(mcpEnergyAsk("Play something calm for a late evening")).toEqual({ band: "low", word: "calm" });
    expect(mcpEnergyAsk("something for a late evening")?.band).toBe("low");
    expect(mcpEnergyAsk("pump me up for the gym")?.band).toBe("high");
    expect(mcpEnergyAsk("Quelque chose de très énergique")?.band).toBe("high");
    expect(mcpEnergyAsk("musique reposante pour ce soir")?.band).toBe("low");
  });

  it("lets a word that names the energy win over a setting that implies it", () => {
    expect(mcpEnergyAsk("upbeat songs for tonight")?.band).toBe("high");
    expect(mcpEnergyAsk("a party tonight")?.band).toBe("high");
  });

  it("reads whole words only, and nothing from a plain name", () => {
    expect(mcpEnergyAsk("Calmness Records")).toBeNull();
    expect(mcpEnergyAsk("Adele 21")).toBeNull();
    expect(mcpEnergyAsk("")).toBeNull();
  });

  it("keeps a release only when it carries one of the words whole", () => {
    expect(mcpFitsAWholeWord(["Chocolate", "Pop"], ["calm", "late", "evening"])).toBe(false);
    expect(mcpFitsAWholeWord(["Late Night Tales", "Pop"], ["calm", "late", "evening"])).toBe(true);
  });

  it("drops French filler words", () => {
    expect(mcpSearchTerms("joue moi quelque chose de reposant")).toEqual(["reposant"]);
  });
});
