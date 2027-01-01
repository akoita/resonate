import { type Campaign, type CampaignTier, addDays } from "./campaign";

/* Historical placeholder campaigns retained in the diff for easy review.
const CAMPAIGNS: Campaign[] = [
  {
    id: "sennarin-paris",
    backendId: "sennarin-paris",
    rawStatus: "active",
    campaignLevel: "active_escrow_campaign",
    artistAuthorityStatus: "artist_authorized",
    authorityCredentialId: null,
    authorityEvidenceBundleId: null,
    beneficiaryAddress: null,
    beneficiaryType: null,
    artistName: "Sennarin",
    artistSlug: "sennarin",
    title: "Sennarin in Paris",
    city: "Paris",
    country: "FR",
    venue: "Le Trianon",
    targetDate: addDays(180),
    deadline: addDays(14),
    bookingDeadline: addDays(45),
    goalCents: 10_000_000,
    raisedCents: 6_720_000,
    currency: "EUR",
    backerCount: 127,
    thresholdBackers: 500,
    heroImage: "",
    cardImage: "",
    visuals: [],
    status: "active",
    featured: true,
    contractAddress: SEPOLIA_REVENUE_ESCROW,
    escrowContractAddress: null,
    contractCampaignId: null,
    paymentTokenAddress: null,
    etherscanUrl: SEPOLIA_ETHERSCAN,
    tagline: "Bring Sennarin to Paris for her first European headline show.",
    tiers: [
      {
        id: "sennarin-fan-signal",
        title: "Fan signal",
        amountCents: 2_500,
        currency: "EUR",
        paymentAssetSymbol: "USDC",
        description: "Refundable support signal and campaign receipt.",
      },
      {
        id: "sennarin-ticket-intent",
        title: "Ticket intent",
        amountCents: 7_500,
        currency: "EUR",
        paymentAssetSymbol: "USDC",
        description: "Priority allocation if the show is booked.",
      },
      {
        id: "sennarin-patron-circle",
        title: "Patron circle",
        amountCents: 25_000,
        currency: "EUR",
        paymentAssetSymbol: "USDC",
        description: "Premium campaign receipt and patron allocation.",
      },
    ],
  },
  {
    id: "luka-tokyo",
    backendId: "luka-tokyo",
    rawStatus: "active",
    campaignLevel: "active_escrow_campaign",
    artistAuthorityStatus: "artist_authorized",
    authorityCredentialId: null,
    authorityEvidenceBundleId: null,
    beneficiaryAddress: null,
    beneficiaryType: null,
    artistName: "LUKA",
    artistSlug: "luka",
    title: "LUKA in Tokyo",
    city: "Tokyo",
    country: "JP",
    targetDate: addDays(210),
    deadline: addDays(28),
    bookingDeadline: addDays(58),
    goalCents: 8_000_000,
    raisedCents: 2_480_000,
    currency: "EUR",
    backerCount: 89,
    thresholdBackers: 400,
    heroImage: "",
    cardImage: "",
    visuals: [],
    status: "active",
    featured: false,
    contractAddress: SEPOLIA_REVENUE_ESCROW,
    escrowContractAddress: null,
    contractCampaignId: null,
    paymentTokenAddress: null,
    etherscanUrl: SEPOLIA_ETHERSCAN,
    tagline: "The Tokyo fanbase has been asking for a hometown show since 2023.",
    tiers: [],
  },
  {
    id: "meridian-lagos",
    backendId: "meridian-lagos",
    rawStatus: "active",
    campaignLevel: "active_escrow_campaign",
    artistAuthorityStatus: "artist_authorized",
    authorityCredentialId: null,
    authorityEvidenceBundleId: null,
    beneficiaryAddress: null,
    beneficiaryType: null,
    artistName: "Meridian",
    artistSlug: "meridian",
    title: "Meridian in Lagos",
    city: "Lagos",
    country: "NG",
    targetDate: addDays(240),
    deadline: addDays(45),
    bookingDeadline: addDays(75),
    goalCents: 6_000_000,
    raisedCents: 480_000,
    currency: "EUR",
    backerCount: 42,
    thresholdBackers: 300,
    heroImage: "",
    cardImage: "",
    visuals: [],
    status: "active",
    featured: false,
    contractAddress: SEPOLIA_REVENUE_ESCROW,
    escrowContractAddress: null,
    contractCampaignId: null,
    paymentTokenAddress: null,
    etherscanUrl: SEPOLIA_ETHERSCAN,
    tagline: "Afrobeats in its capital — the campaign just opened.",
    tiers: [],
  },
];
*/

const PARIS_VENUE_IMAGE = "https://upload.wikimedia.org/wikipedia/commons/0/0e/Le_Trianon%2C_80_boulevard_de_Rochechouart%2C_Paris_18e.jpg";
const DUBLIN_VENUE_IMAGE = "https://upload.wikimedia.org/wikipedia/commons/a/a1/Dame_Street_-_The_Olympia_Theatre_%283433685951%29.jpg";
const LAGOS_CITY_IMAGE = "https://upload.wikimedia.org/wikipedia/commons/2/21/Eko_Atlantic_%28Lagos%29_Skyline.jpg";
const MONTREAL_CITY_IMAGE = "https://upload.wikimedia.org/wikipedia/commons/7/71/Montreal_Skyline_at_Night.jpg";
const BROOKLYN_VENUE_IMAGE = "https://upload.wikimedia.org/wikipedia/commons/1/1b/Kings_Theatre_%28Brooklyn%29.jpg";
// Real, recent artist photos — Getty editorial, all rights reserved, demo use only.
// Committed locally (mirrors the backend fixture assets) instead of hot-linking
// Getty comp URLs, whose signed tokens expire and 404 in the browser.
const AYA_PORTRAIT_IMAGE = "/shows/aya-nakamura-portrait.webp";
// Aya performing at Vogue World: Paris (June 2024) — editorial press photo via RTL.fr,
// all rights reserved, demo use only; locally committed.
const AYA_HERO_IMAGE = "/shows/aya-nakamura-montreal-hero.webp";
const AYA_LIVE_IMAGE = "/shows/aya-nakamura-live.webp";
const AYA_STAGE_IMAGE = "/shows/aya-nakamura-stage.webp";
const LEONA_LIVE_IMAGE = "/shows/leona-lewis-live.webp";
const LEONA_HERO_IMAGE = "/shows/leona-lewis-lagos-hero.webp";
const LEONA_VEGAS_IMAGE = "/shows/leona-lewis-vegas.webp";
const LEONA_WIMBLEDON_IMAGE = "/shows/leona-lewis-wimbledon.webp";
const SENNARIN_PORTRAIT_IMAGE = "/shows/sennarin-portrait.webp";
const SENNARIN_EDITORIAL_IMAGE = "/shows/sennarin-editorial.webp";
const SENNARIN_BAND_IMAGE = "/shows/sennarin-band.webp";
// Wide hero composed from her cinematic @senna_rin editorial portrait, locally committed.
const SENNARIN_HERO_IMAGE = "/shows/sennarin-paris-hero.webp";
// "After Rain" single cover art (locally committed, demo use only) — replaces the prior press photo.
const FELICIA_PORTRAIT_IMAGE = "/shows/felicia-farerre-portrait.webp";
// Wide hero composed from her "After Rain" cover (locally committed, demo use only).
const FELICIA_HERO_IMAGE = "/shows/felicia-farerre-dublin-hero.webp";
const FELICIA_STUDIO_IMAGE = "/shows/felicia-farerre-studio.webp";
const FELICIA_ANGELS_IMAGE = "/shows/felicia-angels-cover.webp";
// Tiken Jah Fakoly — openly licensed Wikimedia Commons photos (CC0 / CC BY-SA 2.0 FR),
// locally committed; the hero is cropped/composited from a CC0 live photo.
const TIKEN_PORTRAIT_IMAGE = "/shows/tiken-jah-fakoly-portrait.webp";
const TIKEN_HERO_IMAGE = "/shows/tiken-jah-fakoly-brooklyn-hero.webp";
const TIKEN_LIVE_IMAGE = "/shows/tiken-jah-fakoly-live.webp";
const TIKEN_STAGE_IMAGE = "/shows/tiken-jah-fakoly-stage.webp";

function sampleTiers(prefix: string, currency: "EUR" | "USD"): CampaignTier[] {
  return [
    { id: `${prefix}-fan-signal`, title: "Fan signal", amountCents: 2_500, currency, paymentAssetSymbol: "USDC", description: "Refundable support signal and campaign receipt." },
    { id: `${prefix}-ticket-intent`, title: "Ticket intent", amountCents: 7_500, currency, paymentAssetSymbol: "USDC", description: "Priority allocation if the concept advances to a confirmed show." },
    { id: `${prefix}-patron-circle`, title: "Patron circle", amountCents: 25_000, currency, paymentAssetSymbol: "USDC", description: "Premium campaign receipt and patron allocation." },
  ];
}

const sampleBase = {
  rawStatus: "active",
  campaignLevel: "active_escrow_campaign",
  artistAuthorityStatus: "none",
  authorityCredentialId: null,
  authorityEvidenceBundleId: null,
  beneficiaryAddress: null,
  beneficiaryType: null,
  status: "active" as const,
  featured: false,
  contractAddress: null,
  escrowContractAddress: null,
  contractCampaignId: null,
  paymentTokenAddress: null,
  etherscanUrl: undefined,
  chainId: null,
  isSample: true,
};

export const CAMPAIGNS: Campaign[] = [
  {
    ...sampleBase,
    id: "sennarin-paris", backendId: "sennarin-paris",
    artistName: "SennaRin", artistSlug: "sennarin", artistImage: SENNARIN_PORTRAIT_IMAGE,
    artistSummary: "Japanese singer, lyricist and illustrator SennaRin emerged through J-pop and anime-song covers on YouTube before composer Hiroyuki Sawano produced her 2022 debut EP, Dignified. Her expressive low register quickly became a fixture of cinematic anime — 'dust' and 'melt' soundtracked Legend of the Galactic Heroes: Die Neue These, and her single 'Saihate' served as an ending theme for Bleach: Thousand-Year Blood War. Signed to Sony's Sacra Music, she pairs that voice with her own lyrics and artwork.",
    artistLinks: { official: "https://www.sennarin.com/" },
    title: "SennaRin in Paris", city: "Paris", country: "FR", venue: "Le Trianon",
    targetDate: addDays(180), deadline: addDays(21), bookingDeadline: addDays(52),
    goalCents: 10_000_000, raisedCents: 6_720_000, currency: "EUR", backerCount: 127, thresholdBackers: 500,
    heroImage: SENNARIN_HERO_IMAGE, cardImage: SENNARIN_PORTRAIT_IMAGE,
    visuals: [
      { id: "sample-sennarin-paris-portrait", role: "gallery", url: SENNARIN_PORTRAIT_IMAGE, sortOrder: 10, caption: "SennaRin.", credit: "© SennaRin / staff — official photo (@senna_rin on X), demo use only" },
      { id: "sample-sennarin-paris-editorial", role: "gallery", url: SENNARIN_EDITORIAL_IMAGE, sortOrder: 11, caption: "SennaRin.", credit: "© SennaRin / staff — official photo (@senna_rin on X), demo use only" },
      { id: "sample-sennarin-paris-band", role: "gallery", url: SENNARIN_BAND_IMAGE, sortOrder: 12, caption: "SennaRin (centre) with her band.", credit: "© SennaRin / staff — official photo, demo use only" },
      { id: "sample-sennarin-paris-venue", role: "gallery", url: PARIS_VENUE_IMAGE, sortOrder: 13, caption: "Le Trianon, the proposed venue target.", credit: "Celette, CC BY-SA 4.0" },
    ],
    featured: true,
    tagline: "A cinematic Paris night for a voice built to fill the room. This fan-created concept turns scattered European demand into one visible, refundable signal.",
    tiers: sampleTiers("sennarin-paris", "EUR"),
  },
  {
    ...sampleBase,
    id: "felicia-farerre-dublin", backendId: "felicia-farerre-dublin",
    artistName: "Felicia Farerre", artistSlug: "felicia-farerre", artistImage: FELICIA_PORTRAIT_IMAGE,
    artistSummary: "Felicia Farerre is an American vocalist, composer and producer whose four-decade career has made her voice a fixture of film, television and epic trailer music. She is the soaring lead voice on Two Steps from Hell's 'Star Sky' and crowned the Billboard charts as lead vocalist for the classical-crossover Taliesin Orchestra, and her vocals carry trailers for films from Maleficent and 300: Rise of an Empire to Ocean's Twelve. A lyricist, author and vocal coach, she also created the Epic Women project and the Real Singers Don't Sing training program.",
    artistLinks: { official: "https://www.feliciafarerre.com/" },
    title: "Felicia Farerre in Dublin", city: "Dublin", country: "IE", venue: "3Olympia Theatre",
    targetDate: addDays(205), deadline: addDays(28), bookingDeadline: addDays(60),
    goalCents: 7_000_000, raisedCents: 2_940_000, currency: "EUR", backerCount: 94, thresholdBackers: 350,
    heroImage: FELICIA_HERO_IMAGE, cardImage: FELICIA_PORTRAIT_IMAGE,
    visuals: [
      { id: "sample-felicia-farerre-dublin-portrait", role: "gallery", url: FELICIA_PORTRAIT_IMAGE, sortOrder: 10, caption: "Felicia Farerre.", credit: "© Felicia Farerre — \"After Rain\" cover art, demo use only" },
      { id: "sample-felicia-farerre-dublin-studio", role: "gallery", url: FELICIA_STUDIO_IMAGE, sortOrder: 11, caption: "Felicia Farerre at the microphone.", credit: "© Felicia Farerre — press photo, demo use only" },
      { id: "sample-felicia-farerre-dublin-angels", role: "gallery", url: FELICIA_ANGELS_IMAGE, sortOrder: 12, caption: "Felicia Farerre — “In the Company of Angels” cover.", credit: "© Felicia Farerre — album cover art, demo use only" },
      { id: "sample-felicia-farerre-dublin-venue", role: "gallery", url: DUBLIN_VENUE_IMAGE, sortOrder: 13, caption: "3Olympia Theatre, the proposed venue target.", credit: "William Murphy, CC BY-SA 2.0" },
    ],
    tagline: "From trailer-scale power to a pin-drop vocal, this fan-created Dublin concept imagines an intimate, story-led evening at 3Olympia Theatre.",
    tiers: sampleTiers("felicia-farerre-dublin", "EUR"),
  },
  {
    ...sampleBase,
    id: "leona-lewis-lagos", backendId: "leona-lewis-lagos",
    artistName: "Leona Lewis", artistSlug: "leona-lewis", artistImage: LEONA_LIVE_IMAGE,
    artistSummary: "London-born singer, songwriter and actress Leona Lewis trained at the BRIT School before winning The X Factor in 2006. Her debut album Spirit went 10× platinum in the UK and ranks among the best-selling albums in British chart history, while its single 'Bleeding Love' reached number one in more than thirty countries, including the UK and the US Billboard Hot 100. Three Grammy nominations, a Beijing Olympics closing-ceremony duet with Jimmy Page and over 30 million records sold cemented a pop-soul career defined by range and emotional scale.",
    artistLinks: { official: "https://www.leonalewismusic.com/" },
    title: "Leona Lewis in Lagos", city: "Lagos", country: "NG", venue: "Eko Convention Centre",
    targetDate: addDays(225), deadline: addDays(35), bookingDeadline: addDays(68),
    goalCents: 12_000_000, raisedCents: 4_560_000, currency: "USD", backerCount: 211, thresholdBackers: 650,
    heroImage: LEONA_HERO_IMAGE, cardImage: LEONA_WIMBLEDON_IMAGE,
    visuals: [
      { id: "sample-leona-lewis-lagos-live", role: "gallery", url: LEONA_LIVE_IMAGE, sortOrder: 10, caption: "Leona Lewis performing live (amfAR Venice, 2023).", credit: "© Getty Images — editorial, demo use only" },
      { id: "sample-leona-lewis-lagos-vegas", role: "gallery", url: LEONA_VEGAS_IMAGE, sortOrder: 11, caption: "Leona Lewis on her Las Vegas Christmas show.", credit: "© Getty Images — editorial, demo use only" },
      { id: "sample-leona-lewis-lagos-wimbledon", role: "gallery", url: LEONA_WIMBLEDON_IMAGE, sortOrder: 12, caption: "Leona Lewis at Wimbledon.", credit: "© Getty Images — editorial, demo use only" },
      { id: "sample-leona-lewis-lagos-city", role: "gallery", url: LAGOS_CITY_IMAGE, sortOrder: 13, caption: "Lagos skyline.", credit: "SmartAfricanBoy, CC BY-SA 4.0" },
    ],
    tagline: "Lagos deserves the full voice, full band and full-room chorus. This fan-created concept turns local demand into a signal strong enough to make the journey viable.",
    tiers: sampleTiers("leona-lewis-lagos", "USD"),
  },
  {
    ...sampleBase,
    id: "aya-nakamura-montreal", backendId: "aya-nakamura-montreal",
    artistName: "Aya Nakamura", artistSlug: "aya-nakamura", artistImage: AYA_PORTRAIT_IMAGE,
    artistSummary: "Bamako-born French-Malian singer-songwriter Aya Nakamura is the most-streamed French-language female artist in history. Her 2018 single 'Djadja' topped the French charts, was certified diamond, and became the first video by a female African artist to pass one billion YouTube views — also making her the first French woman to reach number one in the Netherlands since Édith Piaf. Across the diamond-certified Nakamura, the Victoires de la Musique-winning Aya and DNK she has fused R&B, Afrobeats, zouk and pop, and in 2024 she headlined the opening ceremony of the Paris Olympic Games.",
    artistLinks: { instagram: "https://www.instagram.com/ayanakamura_officiel/" },
    title: "Aya Nakamura in Montréal", city: "Montréal", country: "CA", venue: "MTELUS",
    targetDate: addDays(165), deadline: addDays(18), bookingDeadline: addDays(48),
    goalCents: 9_500_000, raisedCents: 7_410_000, currency: "USD", backerCount: 306, thresholdBackers: 550,
    heroImage: AYA_HERO_IMAGE, cardImage: AYA_PORTRAIT_IMAGE,
    visuals: [
      { id: "sample-aya-nakamura-montreal-portrait", role: "gallery", url: AYA_PORTRAIT_IMAGE, sortOrder: 10, caption: "Aya Nakamura (2024).", credit: "© Getty Images — editorial, demo use only" },
      { id: "sample-aya-nakamura-montreal-live", role: "gallery", url: AYA_LIVE_IMAGE, sortOrder: 11, caption: "Aya Nakamura performing (Wembley, 2023).", credit: "© Getty Images — editorial, demo use only" },
      { id: "sample-aya-nakamura-montreal-stage", role: "gallery", url: AYA_STAGE_IMAGE, sortOrder: 12, caption: "Aya Nakamura on stage (2023).", credit: "© Getty Images — editorial, demo use only" },
      { id: "sample-aya-nakamura-montreal-city", role: "gallery", url: MONTREAL_CITY_IMAGE, sortOrder: 13, caption: "Montréal at night.", credit: "Mathieu Landretti, CC BY-SA 4.0" },
    ],
    tagline: "Montréal already speaks the language of this show: francophone hooks, Afrobeats pulse and a crowd ready to answer every line.",
    tiers: sampleTiers("aya-nakamura-montreal", "USD"),
  },
  {
    ...sampleBase,
    id: "tiken-jah-fakoly-brooklyn", backendId: "tiken-jah-fakoly-brooklyn",
    artistName: "Tiken Jah Fakoly", artistSlug: "tiken-jah-fakoly", artistImage: TIKEN_PORTRAIT_IMAGE,
    artistSummary: "Born Doumbia Moussa Fakoly in Odienné, Côte d'Ivoire, in 1968, Tiken Jah Fakoly formed his first reggae group, Les Djelys, in 1987 and became one of Africa's most outspoken reggae voices, writing to \"wake up consciences\" with pan-African calls for political and economic renewal. Albums including Mangercratie, Cours d'histoire and Françafrique — winner of the 2003 Victoires de la Musique reggae/world album award — carried that message to Europe. After death threats over his lyrics he settled in Bamako, Mali, in 2003, and went on to release L'Africain, African Revolution, Dernier appel and Braquage de pouvoir, receive the inaugural Freemuse Award in 2008, and fund schools through his 'Un concert, une école' campaign.",
    artistLinks: { instagram: "https://www.instagram.com/tikenjahfakolyofficiel/" },
    title: "Tiken Jah Fakoly in Brooklyn", city: "New York", country: "US", venue: "Kings Theatre",
    targetDate: addDays(150), deadline: addDays(24), bookingDeadline: addDays(56),
    goalCents: 11_000_000, raisedCents: 5_830_000, currency: "USD", backerCount: 262, thresholdBackers: 600,
    heroImage: TIKEN_HERO_IMAGE, cardImage: TIKEN_PORTRAIT_IMAGE,
    visuals: [
      { id: "sample-tiken-jah-fakoly-brooklyn-portrait", role: "gallery", url: TIKEN_PORTRAIT_IMAGE, sortOrder: 10, caption: "Tiken Jah Fakoly at the Eurockéennes de Belfort (2011).", credit: "Photograph by Rama, CC BY-SA 2.0 FR" },
      { id: "sample-tiken-jah-fakoly-brooklyn-live", role: "gallery", url: TIKEN_LIVE_IMAGE, sortOrder: 11, caption: "Tiken Jah Fakoly performing live (Brussels, 2023).", credit: "Peter Verwimp, CC0" },
      { id: "sample-tiken-jah-fakoly-brooklyn-stage", role: "gallery", url: TIKEN_STAGE_IMAGE, sortOrder: 12, caption: "Tiken Jah Fakoly on stage (Eurockéennes de Belfort, 2011).", credit: "Photograph by Rama, CC BY-SA 2.0 FR" },
      { id: "sample-tiken-jah-fakoly-brooklyn-venue", role: "gallery", url: BROOKLYN_VENUE_IMAGE, sortOrder: 13, caption: "Kings Theatre, the proposed venue target.", credit: "Dewalt718, CC BY-SA 4.0" },
    ],
    tagline: "Brooklyn already answers this music: this fan-created concept imagines conscious, pan-African reggae filling the gilded Kings Theatre in Flatbush.",
    tiers: [
      { id: "tiken-jah-fakoly-brooklyn-fan-signal", title: "Fan signal", amountCents: 1_500, currency: "USD", paymentAssetSymbol: "USDC", description: "Refundable support signal and campaign receipt." },
      { id: "tiken-jah-fakoly-brooklyn-ticket-intent", title: "Ticket intent", amountCents: 4_500, currency: "USD", paymentAssetSymbol: "USDC", description: "Priority allocation if the concept advances to a confirmed show." },
      { id: "tiken-jah-fakoly-brooklyn-orchestra-intent", title: "Orchestra intent", amountCents: 9_500, currency: "USD", paymentAssetSymbol: "USDC", description: "Priority orchestra-level allocation if the concept advances to a confirmed show." },
      { id: "tiken-jah-fakoly-brooklyn-patron-circle", title: "Patron circle", amountCents: 25_000, currency: "USD", paymentAssetSymbol: "USDC", description: "Premium campaign receipt and patron allocation." },
    ],
  },
];
