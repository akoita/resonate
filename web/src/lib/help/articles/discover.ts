import type { HelpArticle } from "../types";
import { DJ_PICK_RULES, DJ_PICK_RULES_INTRO, DJ_PICK_RULES_TITLE } from "../../djPickRules";
import { SHOT, STAGING, LOCAL } from "./shared";

/** Discover and listen, with the AI DJ. */
export const discoverArticles: HelpArticle[] = [
  // ─────────────────────────── Discover & listen ──────────────────────────
  {
    slug: "discover-music",
    title: "Discover & browse music",
    summary:
      "Find new releases and stems from the home page, by mood, or in the full catalog — with personalized picks and clear AI-contribution labels.",
    category: "discover",
    audiences: ["listener"],
    status: "partial",
    keywords: ["jump back in", "request access", "open catalog", "approved testers", "recently played", "recently viewed", "recent", "history", "resume", "continue listening", "pick up where you left off", "clear recent", "search bar", "top bar search", "find an artist", "find a release", "find a song", "keyboard shortcut", "ctrl+k", "discover", "home", "browse", "catalog", "trending", "top artists", "charts", "charts empty", "empty charts", "my plays don't count", "my listens don't count", "listens not counted", "not enough listening", "minimum listeners", "why am I not trending", "mood", "vibe", "search", "recommended", "feed", "personalized", "explore", "exploration", "genre", "playlists", "stems", "recently added", "cover art", "ai-assisted", "ai-generated", "ai disclosure", "badge", "tuner", "energy", "stem lab", "mixer", "solo", "live events", "shows", "studio"],
    sections: [
      {
        id: "home",
        heading: "The Discover home page",
        blocks: [
          {
            kind: "paragraph",
            text: "Home is your starting point. From the top:",
          },
          {
            kind: "steps",
            items: [
              "Play: one tap starts a short set from the artists on Resonate, with or without an account. The covers are the songs it plays, and the set changes a little every day.",
              "When a show is open for pledges, it leads, with Play beside it.",
              "The Tuner: genre and mood chips with a small energy meter.",
              "Your personalized feed: shelves such as Because you save a lot of Afrobeat, New from artists you play and Trending in your genre.",
            ],
          },
          {
            kind: "list",
            items: [
              "Each shelf says why it's there, always about your taste in general (a genre you save, artists you play), never exactly what you played and when.",
            ],
          },
          {
            kind: "list",
            items: [
              "Every section below the top banner is a shelf: swipe it on a phone, or use the arrow buttons on a computer.",
              "On a personalized pick, the round AI DJ button starts a session from that track. On a computer it appears when you point at the cover.",
            ],
          },
          {
            kind: "list",
            items: [
              "Every visit includes a small Step outside your lanes row: one track each from new releases almost nobody has played yet, so your feed never becomes an echo chamber.",
              "Rows rotate between visits instead of repeating the same picks.",
              "If your recent listening differs from the genres you asked for, a Because you've been playing row appears after your saved-taste row. Your Taste Memory genres always come first.",
              "New here? The feed says Catalog signal until it knows your taste. Play a few tracks, or tell it what you want in Settings → Taste Memory.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/discover-home.png`,
              alt: "The Discover home page with a featured 'Aya Nakamura in Montréal' campaign over its banner artwork, a rail of other campaigns with their funding progress, and the catalog section with release cover art.",
              caption: "Discover while signed out: a featured Shows campaign, then the catalog, where you find something to play. Signed in, your personalized rows appear under the chips.",
              width: 1440,
              height: 1200,
              source: STAGING,
            },
          },
        ],
      },
      {
        id: "catalog-access",
        heading: "When part of the catalog is for approved testers",
        blocks: [
          {
            kind: "paragraph",
            text: "On a test version of Resonate, some artists may be open to approved testers only. A banner above the catalog then says you are seeing the open catalog.",
          },
          {
            kind: "steps",
            items: [
              "Signed out: choose Sign in.",
              "Choose Request access. The banner says your request was sent.",
              "Once an admin approves it, the bell tells you and the rest of the catalog appears everywhere: Home, Catalog, search, charts and the AI DJ. The bell also tells you if the request is declined or your access ends.",
            ],
          },
        ],
      },
      {
        id: "jump-back-in",
        heading: "Jump back in",
        blocks: [
          {
            kind: "paragraph",
            text: "Signed in, a Jump back in row sits under the featured campaign. It gathers what you played or opened lately, from hours to months ago, newest first, and each tile says when.",
          },
          {
            kind: "table",
            columns: ["Tile", "Press it to"],
            rows: [
              ["Album, single, EP, remix or playlist", "Play it. An album or playlist picks up at the track you were on."],
              ["Artist", "Play it."],
              ["Show, stem or a release's stem mixer", "Open its page."],
              ["Your Remix Studio draft", "Reopen it in Remix Studio. Once published, it shows as a remix you can play."],
            ],
          },
          {
            kind: "list",
            items: [
              "Plays come from the same history as Your listening, so they appear only if you let Resonate remember your plays. Files from your own device never show.",
              "The row is the same on every device you sign in to, usually within half a minute. If you don't let Resonate remember your plays, the pages you open stay in this browser.",
              "Clear empties the row on all your devices. To forget your plays too, reset Taste Memory in Settings.",
              "With nothing played or opened yet, the row stays hidden.",
            ],
          },
        ],
      },
      {
        id: "search",
        heading: "Search from any page",
        blocks: [
          {
            kind: "paragraph",
            text: "The search field at the top of every page finds artists, releases, tracks and public playlists by name. Type two letters or more; results appear in groups. A track opens its release.",
          },
          {
            kind: "list",
            items: [
              "Artists include names credited on releases who have no Resonate account yet. Those open a page listing the releases that credit them.",
              "Search shows only what you can open and play: never withdrawn or unfinished releases, tracks taken down after a rights claim, or private playlists.",
            ],
          },
          {
            kind: "table",
            columns: ["Key", "Does"],
            rows: [
              ["/ or Ctrl+K (Cmd+K)", "Jumps to the search field from anywhere."],
              ["Up / Down", "Moves through results."],
              ["Enter", "Opens a result."],
              ["Escape", "Closes the list; press again to clear the field."],
            ],
          },
          {
            kind: "list",
            items: [
              "Screen readers announce how many results were found. On a phone, tap the magnifying glass in the top bar.",
            ],
          },
          {
            kind: "paragraph",
            text: "Search shows only what you can open and play: releases an artist has withdrawn, releases that are not finished yet, tracks taken down after a rights claim and private playlists never appear.",
          },
        ],
      },
      {
        id: "trending",
        heading: "Trending Now & Top Artists",
        blocks: [
          {
            kind: "paragraph",
            text: "The Trending Now and Top Artists rails rank tracks and artists by what listeners actually played over the last 7 days — completed listens and playlist saves, not upload dates. Each card shows its chart position and how many people listened.",
          },
          {
            kind: "paragraph",
            text: "These charts are honest: if not enough different people have listened yet (overall or in a genre you selected), the rail says \"not enough listening yet\" instead of showing a made-up ranking. Charts fill in as the community listens more. If the charts cannot load, the page says \"Charts are unavailable right now\" rather than showing an empty chart.",
          },
          {
            kind: "paragraph",
            text: "Artist links follow the credited profile when the music has a clear artist identity. If a credit could refer to more than one artist, it opens a catalog page for the credited name until the identity is reviewed.",
          },
        ],
      },
      {
        id: "charts-listens",
        heading: "Why don't my listens show up in the charts?",
        blocks: [
          {
            kind: "paragraph",
            text: "If you listened and the charts still say \"not enough listening yet\", the charts are probably working as designed. Only some listens count toward Trending Now and Top Artists:",
          },
          {
            kind: "list",
            items: [
              "Different people, not more plays. A track charts only when enough different listeners (three by default) played it in the last 7 days. One person's repeat plays count once.",
              "Listens spread across different tracks don't add up for one track. Top Artists adds different listeners across an artist's tracks, with the same minimum.",
              "A listen means playing past 30 seconds, or 80% of a track shorter than 30 seconds. A track you start and then skip does not count.",
              "Your own releases do not count. Plays from the account that uploaded a release, or from an artist credited on it, are left out.",
              "Usage measurement must be on, under the current wording. When the wording changes meaningfully, everyone is asked again and listens don't count until you answer. Check it in Settings → Privacy.",
              "Fully AI-generated tracks are left out of the charts. See Understanding AI labels below; AI-assisted tracks can still appear.",
              "Charts refresh periodically, so a new listen can take a while to show up.",
            ],
          },
          {
            kind: "callout",
            tone: "tip",
            title: "Testing with several accounts?",
            text: "Each account needs usage measurement turned on, must listen past 30 seconds to the same track, and must not be the track's uploader or a credited artist.",
          },
        ],
      },
      {
        id: "mood",
        heading: "Browse by mood & vibe",
        blocks: [
          {
            kind: "paragraph",
            text: "Use the Tuner near the top of Home: tap a genre chip (Electronic, Hip-Hop, Jazz…) or a mood chip (Focus, Hype, Chill, Late Night…).",
          },
          {
            kind: "list",
            items: [
              "It shows how many catalog releases match, and its energy meter shows the pace of that pick.",
              "Start session begins a vibe session that queues matching tracks and hands off to your AI DJ. With All Trending selected, it opens the AI DJ instead.",
              "Genre chips also re-rank Trending Now and Top Artists for that genre, and the shelves below retune.",
            ],
          },
        ],
      },
      {
        id: "home-sections",
        heading: "Stem Lab, live events & your studio",
        blocks: [
          {
            kind: "definitions",
            items: [
              { term: "Find something to play", description: "The catalog section, right under the featured campaign: newest releases, artists, stems and public playlists. Pick a genre to narrow the releases, or Open the catalog. Catalog is also second in the sidebar." },
              { term: "Stem Lab", description: "Releases split into layers, each with a channel strip of the layers that exist (Vocals, Drums, Bass…). Select a channel to open the mixer with just that layer, or Open mixer for everything. The mixer needs a connected wallet; signed out, it opens the release page." },
              { term: "Upcoming Live Events", description: "Fan-funded shows as ticket cards: date, venue or city, percentage raised, backers and days left. A card opens the campaign so you can review its terms. Pledges are held in escrow and refunded if the goal isn't met." },
              { term: "Your studio", description: "Further down, once signed in: the artists and releases you manage." },
            ],
          },
        ],
      },
      {
        id: "catalog",
        heading: "The full catalog",
        blocks: [
          {
            kind: "paragraph",
            text: "Open Catalog to browse the latest public releases, their stems and listeners' public playlists. Switch between Releases, Artists, Stems and Playlists, and search by name.",
          },
          {
            kind: "definitions",
            items: [
              { term: "Releases", description: "A grid of covers with title, artist, type, genre and when it was added. Press a cover's play button to listen (always shown on a phone), or the title for the release page. Genre chips narrow the grid and work with search. AI labels stay visible." },
              { term: "Artists", description: "Latest cover, number of releases and stems, and main genre. Point at a portrait for the same buttons as a release: queue, Add to playlist, Save to library (all their tracks) and Play. Once saved, a release or artist shows a filled check: press it to remove." },
              { term: "Stems", description: "Grouped by track: each row lists the parts it offers (Full mix, Vocals, Drums, Bass…) and opens the release mixer." },
              { term: "Playlists", description: "Point at a cover for the same buttons as a release: queue, Add to playlist, Add to library (press again to remove it) and Play. Or open it." },
            ],
          },
          {
            kind: "list",
            items: [
              "Release covers, here and on Home, also have buttons to add the release to a playlist or save it to your library.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/catalog.png`,
              alt: "The catalog page titled 'Browse recent catalog' with a search field, tabs for Releases, Artists, Stems, and Playlists, a row of genre chips, and a grid of release cover art.",
              caption: "Catalog: search and filter recent releases, artists, stems, and public playlists.",
              width: 1440,
              height: 900,
              source: STAGING,
            },
          },
        ],
      },
      {
        id: "release-page",
        heading: "On a release or artist page",
        blocks: [
          {
            kind: "definitions",
            items: [
              { term: "Play, Save, Share", description: "First under the title. Save keeps the release in your library, once you are signed in; Share opens your channels and a link to copy. Queue and Add to playlist sit beside them." },
              { term: "The artist's note", description: "Their words about the opening track or, without one, from their profile." },
              { term: "Credits and More by", description: "Below the tracks: label, date and songwriters, then the artist's other releases." },
              { term: "About this release", description: "One plain line on the rights. Open See every detail for each signal, and use Report this release if something is wrong." },
              { term: "Artist page", description: "Play and Follow, the artist's first tracks, then every release. The tracks are headed Popular when people are playing them now." },
            ],
          },
        ],
      },
      {
        id: "ai-disclosure",
        heading: "Understanding AI labels",
        blocks: [
          {
            kind: "definitions",
            items: [
              {
                term: "AI-assisted",
                description: "The artist declared that AI contributed to part of the track, such as vocals, instruments, writing, production, or post-production.",
              },
              {
                term: "AI-generated",
                description: "The artist or Resonate's own creation tools declared that the track was fully AI-generated.",
              },
              {
                term: "AI disclosure unavailable",
                description: "The track is older or its declaration is incomplete. This does not mean Resonate verified it as human-made.",
              },
            ],
          },
          {
            kind: "paragraph",
            text: "The AI-assisted and AI-generated labels also appear in the player bar, before the artist name, on every page. The audio you stream from such a track carries the same information in its file tags, and audio made with Resonate's creation tools also carries an inaudible mark.",
          },
          {
            kind: "paragraph",
            text: "Some older recordings carry a Resonate attestation instead: for well-known releases whose human origin is publicly established, Resonate records them as human-made, so they no longer show AI disclosure unavailable.",
          },
          {
            kind: "list",
            items: [
              "It is a catalog attestation, not the artist's declaration. Resonate doesn't attest recordings whose origin it can't establish from public knowledge.",
              "Artists who claim a track can still correct its declaration.",
            ],
          },
          {
            kind: "table",
            columns: ["Fully AI-generated tracks are", "Where"],
            rows: [
              ["Available", "Search, artist pages, playlists, direct links and playback."],
              ["Hidden unless you ask", "Home and the catalog. Turn on Show AI-generated music in Settings → Taste memory to see them there."],
              ["Left out", "Personalized recommendations, AI DJ picks, Trending and the activity that ranks Top Artists."],
              ["Never sold or paid", "No Buy, List or price controls, no marketplace listing, stem sale, paid licence or payout. Their stems show Not for sale."],
            ],
          },
          {
            kind: "list",
            items: [
              "AI-assisted tracks stay eligible everywhere, earn as usual and keep their label.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Labels are declarations",
            text: "A label records the disclosed creative process. Automated detection, declaration disputes, enforcement, and appeals are still being developed.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Discover", href: "/", description: "Featured, trending, and recommended music." },
      { label: "Browse the catalog", href: "/catalog", description: "Recent releases, artists, stems, and public playlists." },
    ],
    related: ["playing-music", "ai-dj", "library-playlists", "product-analytics"],
  },
  {
    slug: "playing-music",
    title: "Playing music & the Now Playing console",
    summary:
      "Play any track and use the Now Playing console to manage a fair persistent queue, mute or go immersive, save tracks, inspect stems, and take available actions.",
    category: "discover",
    audiences: ["listener"],
    keywords: ["A–B", "passage", "finite repeats", "set repeats", "select", "multi-select", "select several tracks", "shift click", "range", "loop these", "bulk", "save queue", "play", "player", "now playing", "queue", "shuffle", "mute", "fullscreen", "full screen", "immersive", "visualizer", "stems", "solo", "hear one part", "controls", "keyboard", "screen reader", "accessibility", "stem", "listen", "playback", "saved", "live sync", "shows", "campaign", "support a show", "ai-assisted", "ai-generated", "ai disclosure", "badge", "share", "broadcast signal", "ai dj queue", "steer", "outside your request", "picked by your ai dj", "add to queue", "play next", "queue from catalog", "album", "go to album", "go to artist", "dock", "undock", "minimize", "fold the dock", "hide the queue", "queue chip", "move console", "float", "console layout", "session dock", "session", "capsule", "drag and drop", "drag to queue", "drop", "play now", "up next", "later", "every page", "reorder queue", "move in queue", "insert", "playlists tab", "pause playlist", "resume", "play all", "lock screen", "notification controls", "headphone buttons", "media keys", "car controls", "offline", "no connection", "home screen", "ask the dj", "about this track", "credits", "key", "measured tempo", "not known yet", "artist note"],
    sections: [
      {
        id: "playing",
        heading: "Start playing",
        blocks: [
          {
            kind: "paragraph",
            text: "Press play on any track in Discover, the catalog, a release page or your library. The Player opens a Now Playing console with your queue and actions for the track.",
          },
          {
            kind: "list",
            items: [
              "Play, pause, skip, progress and volume stay on the player bar at the bottom of the screen. The console and the Session dock always end above it.",
              "Album and artist names, and the artwork, are links: to the album or the artist's page. This works in the player, the queue and playlist rows.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/player.png`,
              alt: "The Player page with a large play control, progress and output sliders, and a 'Queue' panel for an AI DJ set: a strip naming the AI DJ and its request, World Music and Afrobeats, with a Steer link, a sparkle mark on each pick the DJ chose, and a muted 'Outside your request' note on one pick.",
              caption: "The Now Playing console: per-track actions, and a queue that shows when it is an AI DJ set.",
              width: 1440,
              height: 900,
              source: STAGING,
            },
          },
          { kind: "subheading", text: "The Play button on playlists and albums" },
          {
            kind: "table",
            columns: ["The button says", "When"],
            rows: [
              ["Play", "Nothing from this playlist, album, release or artist is playing."],
              ["Pause", "It is what's playing. Adding, removing or reordering queue tracks keeps the link."],
              ["Resume", "You paused it. It carries on where you stopped."],
              ["Play again", "Something else is playing, such as a track you added from elsewhere. It starts from the top."],
            ],
          },
          { kind: "subheading", text: "Outside the app" },
          {
            kind: "list",
            items: [
              "Your lock screen, notifications, headphone and car buttons, and keyboard media keys show the track and cover. They play, pause, skip and seek.",
              "On a computer, in Chrome, Edge or the desktop app, Open the mini player keeps a small player on top of your other windows. See The Resonate desktop app.",
              "Added Resonate to your home screen? Opened without a connection, it shows a short You're offline page and reloads by itself once you're back online.",
            ],
          },
        ],
      },
      {
        id: "song-parts",
        heading: "See and hear a song's parts",
        blocks: [
          {
            kind: "paragraph",
            text: "Choose Full screen under the title. Voice, drums, bass and everything else each have their own moving shape, in the colours of the cover. What comes next arrives from the right.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/song-stage.png`,
              alt: "The full-screen player for Glass Rivers by Aya Lune: small cover and title at the top, then four rows labelled Voice, Drums, Bass and Everything else, each with its own shape in a colour from the cover.",
              caption: "Each shape is as big as that part is loud.",
              width: 1440,
              height: 900,
              source: LOCAL,
            },
          },
          {
            kind: "definitions",
            items: [
              { term: "Hold a shape", description: "Hear that part alone. Let go and the song comes back. On a keyboard, hold Space or Enter." },
              { term: "Tap a shape", description: "Keep it alone until you tap again." },
              { term: "Hearing nothing?", description: "A part can be silent for a while: its row is flat and says Silent right now. A part the song doesn't have says Not in this song." },
              { term: "Song parts or Cover", description: "Prefer the big cover? Choose Cover in the player panel, or use the picture button on the folded panel. Your choice is kept on this device." },
              { term: "Stay still", description: "The controls step aside after a few seconds. Move, tap or press a key to bring them back, and Escape to leave." },
            ],
          },
          {
            kind: "paragraph",
            text: "New songs show their cover until their parts are measured, a few minutes after they go live. Your own files always do. A part that is still loading says so, and the whole song plays on until you hear it.",
          },
        ],
      },
      {
        id: "queue-controls",
        heading: "Build your queue",
        blocks: [
          {
            kind: "list",
            items: [
              "Use Play next or Add to queue on a track, selected tracks, an album or a playlist. Tracks keep their displayed order, and ones already queued are skipped.",
              "Queue a card without opening it: in the catalog and on Home, point at a card and select its queue button (always shown on touch screens), or right-click it.",
              "Queuing an artist adds all their tracks, newest release first. Add to queue never starts playback.",
              "Shuffle plays every queued track once before Repeat All starts another cycle. Tracks added during shuffle join the current cycle.",
              "Previous starts the playing song again. Press it a second time, in the song's first 3 seconds, to go to the song before it.",
              "Signed in, Saved shows in green when the track is in your library. Select it to remove the track.",
            ],
          },
          {
            kind: "definitions",
            items: [
              {
                term: "Save queue as playlist",
                description: "The first icon beside the Up next heading. Keeps the whole queue in order, played tracks included, under a name and folder you choose. Review any tracks that can't be saved before confirming. An unchanged playlist offers View playlist instead; a changed one saves as new, leaving the original alone.",
              },
              {
                term: "Clear queue",
                description: "The second icon beside the Up next heading. Removes every track except the one playing, which keeps playing. Undo puts them back, until you add or play something else.",
              },
            ],
          },
          { kind: "subheading", text: "Work on several tracks at once" },
          {
            kind: "table",
            columns: ["To", "Mouse", "Keyboard"],
            rows: [
              ["Select a range", "Shift-click", "Shift + arrow keys"],
              ["Add or remove one track", "Ctrl-click (Cmd-click on a Mac)", "—"],
              ["Move through the list", "—", "Arrow keys"],
              ["Select everything", "—", "Ctrl+A (Cmd+A)"],
              ["Play", "Plain click", "Enter"],
              ["Remove the selection", "Remove in the bar", "Delete"],
              ["Clear the selection", "—", "Escape"],
            ],
          },
          {
            kind: "list",
            items: [
              "Click in the list or Tab to it first to use the keyboard.",
              "A bar above the list then offers Play next, Loop these, Set repeats, Add to playlist and Remove (plus Play and Add to queue on a playlist). Right-click a selected track for the same actions.",
              "Loop these replaces the queue with the selection and repeats it. Set repeats gives every selected track the same count.",
              "In your Library, tick the boxes beside tracks instead. The bar offers Play now, Play next and Add to queue, or drag the selection onto the dock.",
            ],
          },
        ],
      },
      {
        id: "drag-and-drop",
        heading: "Drag music into your queue",
        blocks: [
          {
            kind: "list",
            items: [
              "Drag a library track or selection, a release track or its artwork, a catalog or Home card, a playlist track or a whole playlist. Three drop zones open in the dock: Play now, Up next (after the current track) and Later (end of the queue).",
              "Drag a queue row up or down to reorder it, or drop a track between two rows to insert it. A coral line shows where it lands. With a keyboard, focus a track in the dock and press Alt with the up or down arrow.",
              "Drag a queue row onto a playlist in the playlists panel to add it there.",
              "Every drag has a menu equivalent: Play next, Add to queue and Add to playlist.",
            ],
          },
        ],
      },
      {
        id: "loop-repeat",
        heading: "Loop a passage and repeat tracks",
        blocks: [
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/player-listening-controls.png`,
              alt: "The player with Save queue as playlist and Clear queue actions, a five-to-ten-second passage loop, and one additional track repeat configured.",
              caption: "Loop and repeat controls with a sample listening queue.",
              width: 1440,
              height: 1100,
              source: LOCAL,
            },
          },
          {
            kind: "paragraph",
            text: "Open Loop and repeat in the Session dock or the full player. With the dock folded, it is a button on the player bar; it closes when you click elsewhere or press Esc. On a phone, it is in the Session sheet (tap the queue button on the player bar), with shuffle and the repeat mode.",
          },
          {
            kind: "steps",
            items: [
              "To loop a passage, set A and B in seconds, or mark your position with Set A here and Set B here.",
              "Choose Loop passage. Seeking stays inside it until you clear it; changing tracks clears it.",
            ],
          },
          {
            kind: "steps",
            items: [
              "To repeat, choose Current track or Entire queue.",
              "Set the number of additional repeats: type it or use − and +. One additional repeat means one replay after the current pass.",
            ],
          },
          {
            kind: "list",
            items: [
              "The count goes down only at a natural track end or a complete queue cycle. A passage loop pauses it.",
              "Update or cancel repeats at any time. Choosing an infinite repeat mode replaces the count.",
              "For a track that isn't playing, open its menu (right-click, or ⋮) and choose Set repeats. The count starts when the track next plays, and the queue shows ↻ with the number. If a queue repeat is running, it waits until that ends.",
              "Skipping to another track cancels a track repeat. Replacing or clearing the queue cancels a queue repeat.",
              "Repeats last while you move around the app, but not into a new browser session.",
            ],
          },
        ],
      },
      {
        id: "flow",
        heading: "Blend one track into the next",
        blocks: [
          {
            kind: "paragraph",
            text: "Resonate can let the end of a track overlap the start of the next one for a few seconds, so there is no silence between them. Both recordings play as they are; nothing is changed or generated.",
          },
          {
            kind: "steps",
            items: [
              "Play something with at least one track after it.",
              "In the Session dock or the full player, look under the playing track in the queue. One line says what happens next, such as \"Blends into the next track over 8 beats\", and why.",
              "Select that line and choose Off, Gentle, Long or By parts.",
            ],
          },
          {
            kind: "definitions",
            items: [
              { term: "Off", description: "The next track starts when this one ends." },
              { term: "Gentle", description: "A short blend of about 4 to 7 seconds. This is the default." },
              { term: "Long", description: "About 8 to 13 seconds when the two tempos and keys suit each other, and a short blend when they don't." },
              { term: "By parts", description: "Like Long. When the track that is ending has separated parts, its beat and bass leave first and its voice and melody carry over the next track. Other tracks blend as in Long." },
            ],
          },
          {
            kind: "subheading",
            text: "When there is no blend",
          },
          {
            kind: "list",
            items: [
              "Two tracks of the same album play as the artist sequenced them.",
              "A track that repeats, a looping passage, or the stem mixer being on.",
              "An artist intro before the next track in an AI DJ session.",
              "A track shorter than 45 seconds.",
              "iPhones and iPads, which don't let a web page fade audio.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            text: "A blend only starts in the last seconds of a track, and the track is still heard to its end. It counts for the artist exactly as before. Your choice is kept on this device.",
          },
          {
            kind: "subheading",
            text: "Order a playlist so it flows",
          },
          {
            kind: "list",
            items: [
              "Your playlists show each track's measured tempo (BPM), key and energy when Resonate has measured them. A dash means not measured, which is always the case for files from your device.",
              "Keys are shown as codes such as 8A. Two tracks mix well with the same number, or with the next number and the same letter.",
              "Choose Order for flow to reorder the playlist: keys that fit, tempos in small steps, energy building gently. Select the confirmation message to put the old order back.",
            ],
          },
        ],
      },
      {
        id: "console-dock",
        heading: "Arrange the console and the Session dock",
        blocks: [
          {
            kind: "paragraph",
            text: "Away from the Player, the Session dock keeps what's playing and your queue in view on every page. It shares the console's layout, so a change in one place applies everywhere, and this device remembers it.",
          },
          {
            kind: "definitions",
            items: [
              { term: "Minimize", description: "The button in the header folds the console to its header. Select it again to restore it." },
              { term: "Layout button", description: "On a computer: dock to the left or right edge, float over the artwork, or reset." },
              { term: "Move", description: "Drag the header or its dotted handle anywhere. Drop against the left or right edge to dock there. Drag a floating console's corner to resize it." },
              { term: "Keyboard", description: "Focus the dotted handle and use the arrow keys: left and right dock a docked console to that side and move a floating one. Shift makes larger steps." },
              { term: "Queue chip", description: "On the player bar, showing your place in the queue and the minutes left. It folds the dock into the bar, with Loop and repeat as a small button beside it. Select it again to bring the dock back." },
            ],
          },
          {
            kind: "list",
            items: [
              "In the dock, select a queue row to play it, its × to remove it, or the expand button to open the full player.",
              "On a phone, the console stays under the artwork and only minimize applies. Tap the queue count on the player bar to slide up your session.",
              "Select the sound icon to mute, and again to restore your volume.",
            ],
          },
          { kind: "subheading", text: "Your playlists in the dock" },
          {
            kind: "list",
            items: [
              "Open them with the dock's Playlists tab, the playlists button in the top bar, or Ctrl+J (Cmd+J on a Mac). Drop tracks on a playlist to add them.",
              "Each playlist shows a cover mosaic and its track count. Drag over the Session tab to switch back to the queue mid-drag.",
              "Playlists you saved from others sit under Saved from others, with who made them. Play, queue or drag them; right-click to open or remove one. Only their owner can add tracks.",
              "On the full Player page and smaller screens, playlists open as a side panel.",
            ],
          },
          { kind: "subheading", text: "Keyboard and screen readers" },
          {
            kind: "list",
            items: [
              "Tab reaches every named control and the position and volume sliders; arrow keys adjust a slider.",
              "A Skip to main content link appears when focused. The current page and an open playlist panel are announced.",
            ],
          },
        ],
      },
      {
        id: "about-this-track",
        heading: "About this track and Ask the DJ",
        blocks: [
          {
            kind: "paragraph",
            text: "Under the actions, About this track shows what Resonate knows about what's playing. Each fact says where it comes from; one nobody has given yet reads Not known yet. Nothing in it is written by AI.",
          },
          {
            kind: "list",
            items: [
              "Who is credited, linked to their page with Follow.",
              "The release, year, genre and label the artist entered.",
              "Tempo, key and energy measured from the full mix.",
              "The artist's AI-use declaration.",
              "The artist's note about the track and an intro in their own voice you can play, each with a link to report it.",
              "A short note from the artist's profile, and why your AI DJ picked the track, when it did.",
              "A link to the artist's live show campaign, when there is one.",
            ],
          },
          { kind: "subheading", text: "Ask the DJ" },
          {
            kind: "paragraph",
            text: "Under About this track, open Ask the DJ (it starts closed and stays open once you open it). It takes one sentence. Ask about the track (who is this, how fast is it, is it made with AI) and it answers from the same facts, with their sources. What you type is not saved.",
          },
          {
            kind: "list",
            items: [
              "While your AI DJ set plays, you can also save the session as a playlist (it asks first) or tell the DJ something to remember about your taste (you confirm the edit).",
              "A sentence that steers or starts a session takes you to the AI DJ page with it.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Speaking instead of typing",
            text: "In browsers that turn speech into text (such as Chrome, Edge and Safari), press the microphone, say your sentence, and check the words in the box before you press Ask. Nothing is sent on its own. Press the button again, or Escape, to stop.",
          },
          {
            kind: "list",
            items: [
              "Your browser does the listening and may use its maker's speech service. Resonate never receives the audio.",
              "The first time, Resonate says where your voice goes, then your browser asks for the microphone. If you blocked it, allow it in your browser's site settings.",
              "Where the browser can't do this, there is no microphone button; type as usual.",
            ],
          },
        ],
      },
      {
        id: "ai-dj-queue",
        heading: "When your queue is an AI DJ set",
        blocks: [
          {
            kind: "paragraph",
            text: "While an AI DJ session's picks are in your queue, a strip above it shows the AI DJ and what the session was asked for: genres, mood, energy, or the track, artist or playlist it started from. The sentence you typed is never shown.",
          },
          {
            kind: "list",
            items: [
              "Steer, in the strip, opens Now & Up next on the AI DJ page, where you can Skip, say Not this or ask for More like this.",
              "Each DJ pick has a small sparkle mark. Hover or focus it to read why it was chosen; screen readers announce the same reason.",
              "Outside your request marks a track your DJ added when matches ran out: a similar one if you turned on Fill with similar sounds, or the nearest energy when nothing has the one you asked for. Unmarked picks matched, or the session had no filters.",
              "Tracks you added yourself carry no mark. The strip and marks go once you stop the session or none of its picks are left.",
            ],
          },
        ],
      },
      {
        id: "actions",
        heading: "Actions while you listen",
        blocks: [
          {
            kind: "paragraph",
            text: "Every track shows the same actions in the same places. One that isn't available stays in place, dimmed: select it to see why.",
          },
          {
            kind: "definitions",
            items: [
              { term: "Save / Add to playlist", description: "Keep the track in your library or a playlist." },
              { term: "Inspect stems", description: "Opens the release page with every stem of the track, so you can hear the parts." },
              { term: "Remix", description: "Opens Remix Studio when you may remix the track, or the license you need first." },
              { term: "AI-contribution badge", description: "Shows the artist's AI-use declaration without leaving the player." },
              { term: "Licensing", description: "Shown when a stem can be collected or licensed in Browse stems. Fully AI-generated music is never sold or licensed." },
              { term: "Support a show", description: "Shown when the artist has a live campaign. Opens the campaign so you can review it before pledging." },
              { term: "Share", description: "Open Share at the bottom of the console. Links to the track's release page with its cover. Tracks with a public Resonate release can be shared; files from your device can't." },
            ],
          },
          {
            kind: "list",
            items: [
              "A shared post invites friends to back the artist's live show campaign when there is one.",
              "It mentions what the artist keeps from a sale only when something of theirs is actually for sale.",
            ],
          },
          { kind: "subheading", text: "More room for the queue" },
          {
            kind: "list",
            items: [
              "Select the arrow at the end of Now playing actions to fold them into one row of icons. About this track and Ask the DJ step aside too, and the queue fills the space.",
              "Select the arrow again to bring everything back. This device remembers your choice.",
              "A file from your own device shows only Add to playlist: stems, remix and Ask the DJ need a catalog track.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Live sync & AI DJ",
            text: "When the console shows it is an active device, a trusted AI DJ session can queue and start playback for you — and you always confirm before sound starts.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Fully AI-generated music",
            text: "You can still open and play fully AI-generated tracks directly. The AI DJ does not choose them as its next promoted pick.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Open the Player", href: "/player", description: "The Now Playing console." },
    ],
    related: ["discover-music", "ai-dj", "marketplace-buy", "shows-back", "library-playlists"],
  },
  {
    slug: "ai-dj",
    title: "AI DJ & Sonic Radar",
    summary:
      "Let an AI DJ build a continuous session around a mood or goal, and use Sonic Radar to look back at the tracks that resonated with you.",
    category: "discover",
    audiences: ["listener"],
    status: "partial",
    keywords: ["ai dj", "right now", "time of day", "agent", "session", "sonic radar", "recommendations", "neural flow", "pulse raid", "hip-hop", "rap", "r&b", "pop", "afrobeats", "reggae", "latin", "world music", "genres", "moods", "taste", "home", "settings", "sidebar", "ai dj page", "discovery", "now and up next", "up next", "skip", "not this", "more like this", "steering", "less like the tracks you skipped", "more like what you saved", "next pick", "ai-generated", "ai disclosure", "no automatic buying", "no prices", "saved vibes", "starters", "moments", "sounds", "track counts", "missing sound", "adjust", "fine-tune", "try again", "first track", "resume", "follow artist", "energy filter", "club", "late night", "warm", "calm", "focus", "taste memory", "starting point", "no filters", "describe session", "what's this session for", "quick start", "filters", "chips", "bpm", "tempo", "energy", "didn't catch", "not used for listening", "update session", "coverage", "my mix", "listening lanes", "boost lane", "session history", "play again", "save as playlist", "listening time", "see all", "almost there", "save", "played through", "resonated", "one save away", "new releases", "new from artists you discovered", "artists you discovered", "explicit", "explicit tracks", "explicit lyrics", "include explicit tracks", "start from a track", "start from an artist", "start from a playlist", "seed", "from chip", "start a dj session from this", "ai dj queue", "ask the dj", "ask", "question", "voice", "microphone", "speak", "speech", "dictation", "voice input", "make a playlist", "remember", "about this track", "credits", "why the dj picked it", "not known yet", "steer", "steer the dj", "slower", "faster", "calmer", "no more", "undo", "vocals", "outside your request", "fill with similar sounds", "similar sounds", "shorter set", "fewer tracks", "only what you asked for", "request", "catalog has few matches", "variety", "from this session", "session discoveries", "saved", "replayed", "familiar", "mixed", "new artists", "find new artists", "tempo filter", "bpm range", "measured tempo", "tip", "combine filters", "trending", "trending this week", "how your dj picks", "dj rules", "paid placement", "no paid ranking", "no generated filler", "synthetic voice", "ai voice", "fair picks", "artist intro", "intro", "skip intro", "play artist intros", "intro by"],
    sections: [
      {
        id: "sessions",
        heading: "Start a session",
        blocks: [
          {
            kind: "paragraph",
            text: "Your AI DJ plays a continuous set from the catalog, chosen for you, and says why each track fits. You steer it while it plays.",
          },
          {
            kind: "steps",
            items: [
              "Open AI DJ in the sidebar, right under Catalog, and sign in if asked.",
              "The first time, tap a moment, such as Discover something new, Focus or Late night, or type a few words and press Play. The music starts, with nothing to set up.",
              "After that, tap a starter, or type what the session is for under What's this session for? and press Start session. Enter does the same; Shift+Enter adds a line.",
              "The first tracks play within seconds. Browse anywhere in the app: your DJ adds picks as the queue runs low.",
              "Press Stop session, next to your DJ's name, to stop adding picks. What is already in your queue stays.",
            ],
          },
          { kind: "subheading", text: "Good to know" },
          {
            kind: "list",
            items: [
              "Home's Your AI DJ card opens the same page. A moment on the card, such as Focus, Chill or Late night, starts that session right away. So do the Home tuner and feed prompts.",
              "Your DJ says in one sentence why it opened with the first track. The sentence goes once that track ends.",
              "Name your DJ and choose its vibes whenever you like, in Settings → AI DJ. The page offers it after your first session.",
              "Signed out, the page has a short set you can play without an account.",
              "Start without choosing anything and your DJ starts from Right now, or from your saved vibes. The page shows those vibes with an Edit link.",
              "What you type or choose steers this session only. Your saved vibes in Settings → AI DJ stay as they are.",
              "Once a session is live, Start session becomes Update session.",
              "Before a session starts, Resume restarts your last session's starter or filters in one tap. It is not offered for My Mix or a session started from a track, artist or playlist.",
              "You have one session at a time. Starting a new one, on any device, ends the last one, and Session history shows it as ended. A session left open in a closed tab never blocks you.",
              "Explicit tracks are left out by default. Turn on Include explicit tracks under Fine-tune. It is saved to your DJ and applies from the next pick.",
            ],
          },
        ],
      },
      {
        id: "session-problems",
        heading: "If a session doesn't go as expected",
        blocks: [
          {
            kind: "table",
            columns: ["You see", "What it means"],
            rows: [
              ["A note with Try again", "Your DJ couldn't choose tracks. Anything already playing keeps playing."],
              ["A message that nothing was found", "Nothing fits these filters. Try other filters or another starter."],
              ["Picks made from your filters", "The AI curator is briefly unavailable. Your DJ picks from your taste and filters with its built-in rules."],
            ],
          },
          {
            kind: "paragraph",
            text: "When the AI curator returns fewer tracks than a full set, built-in picks for the same filters fill the rest, so a session never comes up short while matching tracks remain.",
          },
        ],
      },
      {
        id: "page-layout",
        heading: "Find your way around the page",
        blocks: [
          {
            kind: "table",
            columns: ["Part", "Where", "What it holds"],
            rows: [
              ["How your DJ picks", "Under the title", "The rules your DJ follows."],
              ["What's this session for?", "Left column", "Starters, the session box, filter chips and Fine-tune."],
              ["Now & Up next", "Right column, stays in view as you scroll", "Your DJ's status, the track playing, the next picks, Ask the DJ and About this track."],
              ["Session history", "Below both", "Your recent sessions, and how many sessions and tracks your DJ has picked in total."],
            ],
          },
          { kind: "paragraph", text: "On a phone the columns stack." },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/ai-dj.png`,
              alt: "The AI DJ page: a closed How your DJ picks section under the title, then the session panel with My Mix selected, two listening lanes labelled Soul · Warm and Ambient · Zen, and controls to boost, remove or add music preferences for the session.",
              caption: "Before a session: the session box and starters on the left, your DJ and Now & Up next on the right. Here My Mix is selected, with its lanes open for editing.",
              width: 1440,
              height: 1200,
              source: LOCAL,
            },
          },
        ],
      },
      {
        id: "describe-session",
        heading: "Describe the session in your own words",
        blocks: [
          {
            kind: "paragraph",
            text: "Type what the session is for, for example \"Warm deep house around 122 BPM\". Your DJ shows what it understood as filter chips: genres, moods, energy and a tempo range. While the box is empty, it suggests real examples.",
          },
          {
            kind: "list",
            items: [
              "Everyday words and French work: \"something calm to read\", \"pump me up for the gym\", \"musique classique calme\".",
              "A one-letter typo in a genre, such as \"techo\", is forgiven.",
              "Name an artist on Resonate: \"like Nadia Okoro\", \"more from Hana Mori\", \"Kofi Amarteifio-style\". Spelling, capitals and accents don't matter. A Like: chip appears, and your DJ plays some of their tracks and music close to them.",
              "The rest of your sentence, such as \"for cooking\" or \"for a long run\", still guides this session without becoming a chip. Removing a chip stops this.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Your sentence isn't saved",
            text: "Your sentence sets the filters and finds music for this session. It is held in memory only while the session runs: never stored, logged, used for analytics or shared with listeners or artists. Removing a chip stops your DJ using its wording.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Optional AI reading",
            text: "Where it is switched on, a sentence the simple reader couldn't fully understand may be sent once, when you start, to an AI model provider. Nothing else about you is sent. If your DJ can't read it, your current filters stay and you can start with them or try again.",
          },
        ],
      },
      {
        id: "starters",
        heading: "Starters",
        blocks: [
          {
            kind: "paragraph",
            text: "Not sure what to type? Tap a starter. It writes its sentence into the box, shows the chips and starts the session, so you learn how to ask. Edit either and press Update session. My Mix is the exception: shape its lanes first, then press Start session.",
          },
          {
            kind: "table",
            columns: ["Row", "Starters"],
            rows: [
              ["For you", "Right now, More like your last find, New artists in your style and My Mix, each once your DJ has what it needs."],
              ["Moments", "Moods and moments: Focus, High energy, Chill, Dark, Calm, Club, Late night and Warm."],
              ["Sounds", "Genre families the catalog can fill, such as Hip-Hop & Rap, R&B & Soul, Pop Hits, Afrobeats & Amapiano, Reggae & Dancehall, Latin & Reggaeton, World Music, Electronic, Jazz, Rock & Indie, Ambient & Lo-fi and Classical."],
            ],
          },
          {
            kind: "list",
            items: [
              "Moments and Sounds show one row at a time. Switch with the buttons above them.",
              "Each starter shows how many tracks you can hear, such as World Music · 40+: the exact number under 10, then 10+, 20+ or 40+. The ones you play most come first.",
              "A sound appears only when the catalog has enough playable tracks for it, so sounds come and go. Explicit tracks you haven't allowed and fully AI-generated tracks are not counted.",
            ],
          },
        ],
      },
      {
        id: "fine-tune",
        heading: "Chips and Fine-tune",
        blocks: [
          {
            kind: "list",
            items: [
              "The genres, moods, energy and tempo you choose decide which tracks play. Your usual taste only orders them, and your hidden and downranked preferences still apply.",
              "Remove a chip with its × to drop that filter. Typing or removing a chip makes the filters yours, so they no longer count as a starter.",
              "Fine-tune, under the chips, is closed until you open it. Its title lists what is set, such as High energy or 120–128 BPM. Its filters combine with any starter or sentence.",
              "Energy is Low, Medium or High, or Any to leave it to your DJ. For example, tap Afrobeats & Amapiano, then set Energy to Low.",
              "Fine-tune also holds Tempo, Discovery, Include explicit tracks and Fill with similar sounds (see below).",
              "While a session is live, editing a chip re-plans your DJ's unplayed picks. Tracks you heard, the one playing and anything you queued yourself stay. Rapid edits re-plan once; Update session applies what you typed straight away.",
              "Didn't catch lists words your DJ couldn't turn into a filter, including artists who aren't on Resonate. Rephrase them, or name a genre.",
              "You can name a region or a style, such as african music, salsa or songs from Senegal. A country widens to its region: Senegal plays African music.",
              "Not used for listening lists things that don't apply to a session, such as a key, stems, a license, a price or verified human artists only. They have no effect.",
            ],
          },
        ],
      },
      {
        id: "right-now",
        heading: "Play what fits this time of day with Right now",
        blocks: [
          {
            kind: "paragraph",
            text: "Right now is the first starter in the For you row, and what your DJ uses when you start without choosing anything. It sets no filters: it plays what you usually listen to at this time of day, and says so, for example \"Your usual weekday-evening mix: Deep House, Jazz.\"",
          },
          {
            kind: "list",
            items: [
              "Not enough listening yet, or none at this time of day? Right now says so and starts from your saved vibes.",
              "Only the broad time of day leaves your device: night, morning, afternoon or evening, on a weekday or a weekend. Your exact time, time zone and location are never sent or saved.",
              "What you ask for comes before the clock: a starter, a sentence, a starting point or My Mix replaces Right now.",
            ],
          },
        ],
      },
      {
        id: "for-you-starters",
        heading: "More like your last find, and new artists in your style",
        blocks: [
          {
            kind: "paragraph",
            text: "The For you row offers two more starters, each shown only once your DJ has what it needs.",
          },
          {
            kind: "definitions",
            items: [
              {
                term: "More like (your last find)",
                description: "Starts from the last track that resonated with you, shown as a From chip you can remove. It appears once you have played a track through and then replayed or saved it.",
              },
              {
                term: "New artists in (your style)",
                description: "For example New artists in Jazz. Plays that style, only from artists you have never played, skipped or saved. A New artists only chip shows the limit; remove it to include artists you know.",
              },
            ],
          },
          {
            kind: "list",
            items: [
              "New artists in appears once your listening, not your saved vibes, points to a style the catalog has enough music for.",
              "With few new artists in that style, the session can be shorter. Your DJ says so instead of filling it with artists you know.",
              "Choosing another starter, or removing the chip, ends the limit.",
            ],
          },
        ],
      },
      {
        id: "my-mix",
        heading: "Blend your listening lanes with My Mix",
        blocks: [
          {
            kind: "paragraph",
            text: "Once repeated listening reveals different sides of your taste, My Mix appears in the For you row. It blends your listening lanes, giving more room to your strongest habits and the ones that fit this time of day.",
          },
          {
            kind: "list",
            items: [
              "Choose My Mix, then remove a lane, boost its share, or add a genre or mood from the catalog. You can make the same edits while listening to change the upcoming picks.",
              "Edits stay in this session. Choose Save to Taste Memory only to keep a preference for future recommendations.",
              "Your DJ still leaves room for new human artists and keeps variety across artists. Each pick says which lane it fits.",
              "If there isn't enough new music for a lane, your DJ tells you. Other lanes may fill the space, but those picks never count as matching the missing lane.",
              "My Mix stays in a style for a few tracks, then follows your habits to choose where to go next. With little history, it starts with your strongest styles and eases between tracks when energy has been measured.",
            ],
          },
          {
            kind: "paragraph",
            text: "Not there yet? The For you row says why in one sentence, for example to play and keep a few more sessions. The same sentence shows under Your listening lanes in Settings → Taste Memory. If My Mix couldn't load, it says so; reload the page.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Not available yet",
            text: "Basic My Mix is free. Saved named mixes, energy changes within a lane, and advanced length or ordering controls are not available yet.",
          },
        ],
      },
      {
        id: "start-from",
        heading: "Start from a track, artist or playlist",
        blocks: [
          {
            kind: "paragraph",
            text: "Choose Start a DJ session from this in a track's menu on its release page, on an artist's page, or on one of your playlists. The AI DJ page opens with a From chip, such as From: Late night, and the session starts.",
          },
          {
            kind: "table",
            columns: ["Start from", "Your DJ plays"],
            rows: [
              ["A track", "Music close in sound to it."],
              ["An artist", "Their own tracks first, then music close to them."],
              ["A playlist", "Each style that makes up at least one track in ten gets its share, matched on genre, energy and mood. At most three of the playlist's own tracks per batch, so it isn't a replay."],
            ],
          },
          {
            kind: "list",
            items: [
              "If a session is playing, it keeps going and its upcoming picks follow the new starting point.",
              "Not set up yet? The chip waits until you set up your DJ and press Start session.",
              "The starting point lasts the whole session. Remove the chip to drop it.",
              "Your explicit-tracks choice, hidden taste and variety limits still apply.",
              "Only your own playlists or public ones can be used. A playlist saved on this device only is not offered.",
            ],
          },
        ],
      },
      {
        id: "now-up-next",
        heading: "Steer the set from Now & Up next",
        blocks: [
          {
            kind: "paragraph",
            text: "Now & Up next shows the track playing and the next few picks. Each leads with the artist, linked to their page with a Follow button, then the track and one plain reason it fits. While a session starts, it says it is picking your first tracks.",
          },
          {
            kind: "definitions",
            items: [
              { term: "Skip", description: "Plays the next pick." },
              { term: "Not this", description: "Removes the track and puts one new pick in its place. That track won't come back this session." },
              { term: "More like this", description: "Swaps the unplayed picks for tracks close in sound to this one. The track you chose stays queued." },
            ],
          },
          {
            kind: "list",
            items: [
              "Your DJ adds more picks as the queue runs low. If it has run out or can't be reached, a message says so, and it tries again after a connection problem.",
              "If the music ran out first, new picks start by themselves. After five minutes of silence a message tells you they are ready instead: press Next.",
              "Your reactions count from the next pick. Your DJ leans away from the genres and artists you skip or reject, and toward what you save or play to the end. The pull fades a little with each pick.",
              "A pick shaped this way says so: Less like the tracks you skipped, or More like what you saved.",
              "The buttons pause briefly while your DJ answers. Press too fast and a short note appears; your music keeps playing.",
            ],
          },
          {
            kind: "paragraph",
            text: "The player marks a DJ queue too: a strip with a Steer link back here, an AI DJ mark next to the artist, and a reason on each pick. See Playing music & the Now Playing console → When your queue is an AI DJ set.",
          },
        ],
      },
      {
        id: "ask-the-dj",
        heading: "Ask the DJ",
        blocks: [
          {
            kind: "paragraph",
            text: "Below the picks, Ask the DJ takes one sentence. Where your browser turns speech into text, use the microphone instead; the words appear in the box for you to check before you press Ask (see Now Playing).",
          },
          {
            kind: "table",
            columns: ["You say", "Your DJ"],
            rows: [
              ["A question: who is this, what key is it in, why did you pick this", "Answers from what Resonate knows, names the source of each fact, and says not known yet when it doesn't know."],
              ["A steer: a bit slower, calmer, more energy, more like this artist, no more drill, no more of this artist", "Replaces the upcoming picks and says how many changed. If nothing fits, it says so and leaves Up next as it was."],
              ["Make a playlist from this session", "Asks before saving one."],
              ["Remember that I don't like drill", "Shows the taste edit it would make. Nothing changes until you apply it."],
              ["Something new", "Puts it in the session box for you to start."],
            ],
          },
          {
            kind: "list",
            items: [
              "A steer stays as a chip and keeps shaping the next picks until you remove it. Undo puts back the picks the last steer replaced.",
              "Your DJ can't tell vocals from instrumentals yet, and says so if you ask for fewer vocals.",
              "Your sentence is read once and never saved.",
            ],
          },
        ],
      },
      {
        id: "about-this-track",
        heading: "About this track",
        blocks: [
          {
            kind: "paragraph",
            text: "Under the picks, About this track shows what Resonate knows about the track playing now:",
          },
          {
            kind: "list",
            items: [
              "The credited artists and release details.",
              "Measured tempo, key and energy.",
              "The AI-use declaration.",
              "The artist's own note about the track, and a note from their profile.",
              "Why your DJ picked it.",
            ],
          },
          {
            kind: "paragraph",
            text: "Every fact names its source, unknown facts read Not known yet, and nothing is generated. A link opens Now Playing to save the track or add it to a playlist, and the artist's live show campaign is linked when there is one.",
          },
        ],
      },
      {
        id: "only-what-you-asked",
        heading: "Only what you asked for",
        blocks: [
          {
            kind: "paragraph",
            text: "Ask for a genre, an artist, or a track or playlist to start from, and your DJ plays only music that matches. Your usual taste orders what matches; it never brings in music you didn't ask for.",
          },
          {
            kind: "list",
            items: [
              "Only a mood, energy or tempo? Your DJ searches every genre for tracks that fit. A clear opposite, such as a high-energy track for a calm session, is left out even if it suits your taste, as is a track with no such information.",
              "A track you played recently only moves a little down.",
              "It never repeats a track in the same session.",
              "Fewer matches than a full set means a shorter set, and the line under your filters says so.",
              "Nothing has the energy you asked for? Your DJ plays the nearest, such as the calmest tracks in the catalog for Focus, marked Outside your request.",
              "Variety: at most two tracks per artist at a time. When only a few tracks match, your DJ may play a third by the same artist, and says the catalog has few matches.",
              "If nothing fits or every match has played, your DJ says so.",
            ],
          },
          {
            kind: "definitions",
            items: [
              {
                term: "Fill with similar sounds",
                description: "Under Fine-tune, off until you turn it on. When the matches run out, your DJ adds similar tracks after them, each marked Outside your request in the player queue. Offered when you name a genre, mood, energy, tempo, artist or starting point, but not for My Mix.",
              },
            ],
          },
          { kind: "subheading", text: "The match line" },
          {
            kind: "paragraph",
            text: "While a session is live, one line under your chips says how well the picks match your request. It ends with How your DJ picks, which opens the rules below.",
          },
          {
            kind: "table",
            columns: ["The line says", "What it means"],
            rows: [
              ["All picks matched your request", "Every pick fits."],
              ["Only 1 of 5 picks matched 120–125 BPM", "Some picks fall short. A tempo only counts for tracks whose tempo was measured, so some good picks may not count."],
              ["Nothing in the catalog matched World yet, playing the closest picks", "Nothing fit. You hear the nearest music, and it isn't counted as a match."],
              ["…2 more held back: 1 for variety, 1 explicit", "Good matches left out of this batch, by the two-per-artist rule or because you excluded explicit tracks. The explicit choice is never bypassed."],
              ["3 from Fabolous: the catalog has few matches", "No other matches were left, so one artist repeats rather than something unrelated playing."],
              ["8 new tracks match your request", "The set couldn't be filled; this many tracks match."],
            ],
          },
        ],
      },
      {
        id: "how-your-dj-picks",
        heading: DJ_PICK_RULES_TITLE,
        blocks: [
          {
            kind: "paragraph",
            text: `${DJ_PICK_RULES_INTRO} The same rules are on the AI DJ page: tap How your DJ picks under the page title.`,
          },
          {
            kind: "definitions",
            items: DJ_PICK_RULES.map(({ term, description }) => ({ term, description })),
          },
        ],
      },
      {
        id: "discovery-tempo",
        heading: "Familiar, mixed or new, and a tempo range",
        blocks: [
          {
            kind: "paragraph",
            text: "Two more controls under Fine-tune. Each starts on its default, which leaves the choice to your DJ, and combines with any starter or sentence.",
          },
          {
            kind: "table",
            columns: ["Discovery", "Picks from verified artists you haven't played"],
            rows: [
              ["Familiar", "None: what fits your request and taste best."],
              ["Mixed (default)", "About one in five. The same for everyone; it isn't based on your history yet."],
              ["New", "About two in five."],
            ],
          },
          {
            kind: "list",
            items: [
              "New artists are chosen only among tracks that fit your request, so a Jazz session stays Jazz. A set can hold fewer when the catalog has few that fit.",
              "A pick from a new artist says so in its reason.",
              "For a session of only artists you have never played, use New artists in your style.",
            ],
          },
          {
            kind: "definitions",
            items: [
              {
                term: "Tempo",
                description: "A range in beats per minute. Type the lowest and highest, or one of them for over or under. A sentence such as around 122 BPM sets the same range. It shows as a BPM chip; remove the chip or choose Clear tempo to drop it.",
              },
            ],
          },
          {
            kind: "paragraph",
            text: "Only tracks with a measured tempo can match a tempo range. Unmeasured tracks never count as matches and come after them.",
          },
          {
            kind: "callout",
            tone: "tip",
            title: "Combine filters",
            text: "After your first finished session, the page suggests combining filters, for example Afrobeats, chill. Tap the example to try it, or dismiss it. It doesn't come back on this browser once you dismiss it, try it or start another session.",
          },
        ],
      },
      {
        id: "starting-taste",
        heading: "Where your DJ starts: saved vibes, Taste memory and My Mix",
        blocks: [
          {
            kind: "paragraph",
            text: "Three things shape what your DJ plays, each with a different job.",
          },
          {
            kind: "definitions",
            items: [
              {
                term: "Saved vibes",
                description: "The vibes you choose in Settings → AI DJ. Your DJ's starting point when you give it no filters, and the only one of the three that stands in for them.",
              },
              {
                term: "Taste memory",
                description: "What Resonate learned from your listening and what you told it, in Settings → Taste memory. It helps rank the picks of every session.",
              },
              {
                term: "My Mix",
                description: "Sessions built from your listening habits, grouped into lanes. Used only when you choose the My Mix starter.",
              },
            ],
          },
          {
            kind: "paragraph",
            text: "Name a mood or energy but no genre, such as \"calm\", and your saved vibes don't narrow the session: your DJ looks across all genres for what fits the mood and your learned taste.",
          },
        ],
      },
      {
        id: "trending",
        heading: "Trending picks",
        blocks: [
          {
            kind: "list",
            items: [
              "Your DJ can slip in a few tracks trending this week in the genre families you play, or the one you asked for. They are labelled, for example Trending in World this week.",
              "They fill a small share of what your DJ considers: about a fifth at most.",
              "When you ask for something specific, only trending tracks that match it count, so a popular track never replaces a match.",
              "Trending reflects what listeners play, never what anyone paid. Without enough listening data, nothing is shown as trending.",
            ],
          },
        ],
      },
      {
        id: "artist-intros",
        heading: "Artist intros",
        blocks: [
          {
            kind: "paragraph",
            text: "Some artists record a few words before a track, in their own voice. Your DJ can play one just before that track, and the player bar shows Intro by and the artist's name.",
          },
          {
            kind: "list",
            items: [
              "Skip it with Skip intro, Next, or the next button on your headset or lock screen.",
              "At most one intro every three tracks, and never the same one twice in a session, so the music stays the point.",
              "Intros never count as plays: they add nothing to play counts, your listening stats or artist payouts.",
              "Always the artist's own voice, never synthetic or cloned.",
              "Turn them off with Play artist intros in Settings → AI DJ. The choice is kept on this device.",
            ],
          },
        ],
      },
      {
        id: "session-history",
        heading: "Session history",
        blocks: [
          {
            kind: "paragraph",
            text: "Session history on the AI DJ page shows your three most recent sessions; See all shows the rest of the recent list. The totals count every session you have had.",
          },
          {
            kind: "list",
            items: [
              "Each session shows the covers of its first tracks, a title from its starter or filters, the date, how many tracks it picked and what it started from.",
              "Listening time comes from your plays in that session, so it shows only when your listening is recorded.",
              "Open Tracks and filters to see what the session asked for (or Saved taste, with no filters), then each track and why it was picked. After Update session it shows the latest filters.",
              "Older sessions show today's starter names. The sentence you typed is never shown or saved.",
            ],
          },
          {
            kind: "definitions",
            items: [
              { term: "Play again", description: "Starts a new session with the same starter or filters. Not offered while a session is playing, for My Mix, or for a session started from a track, artist or playlist." },
              { term: "Save as playlist", description: "Saves the session's tracks, in order, as a new private playlist and links to it." },
            ],
          },
        ],
      },
      {
        id: "dj-promises",
        heading: "What your DJ promotes, counts and never does",
        blocks: [
          {
            kind: "callout",
            tone: "note",
            title: "What the AI DJ promotes",
            text: "The AI DJ can recommend human-made and AI-assisted tracks. Tracks declared fully AI-generated stay available for direct listening but are not selected as promoted AI DJ picks.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "The AI DJ never buys for you",
            text: "The AI DJ picks and plays music. Its sessions show no prices and no spending, and it never buys anything on your behalf. A purchase only happens when you choose to buy something yourself, for example from Browse stems in Crates & Stems.",
          },
          {
            kind: "list",
            items: [
              "If you allowed usage measurement, your steers and requests are counted for artists as fixed choices only: genre family, mood, energy, tempo and vocals, and whether anything fit.",
              "What you typed is never kept. Artists see only totals that at least three listeners share, and counts are forgotten after 28 days.",
              "Turning off usage measurement, or AI DJ playback trains taste in Taste memory, stops this counting.",
              "If you share product analytics, Resonate counts how intros end (played through, skipped or failed) and how often they are turned off, never who listened.",
            ],
          },
        ],
      },
      {
        id: "sonic-radar",
        heading: "Sonic Radar",
        blocks: [
          {
            kind: "paragraph",
            text: "Sonic Radar is your discovery journal: the tracks that resonated with you. A track resonates when you play at least 90% of it, then replay or save it within seven days. It lists only music you have actually heard, and never shows prices.",
          },
          {
            kind: "paragraph",
            text: "It appears in the sidebar under Library once it has something to show. Until then, open it from the AI DJ page.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/sonic-radar.png`,
              alt: "The Sonic Radar page with a radar icon, the heading 'Sonic Radar', a description of your discovery journal, two headline numbers (resonant discoveries this week and new artists this week), a 'New from artists you discovered' section with two recent tracks labelled with when they were added, an 'Almost there' section with two played-through tracks that each show how many days are left to save them, Play and Save buttons on every card in both sections, and below them the resonant tracks grouped by day with an Add to Playlist button.",
              caption: "Sonic Radar: new tracks from artists you discovered, tracks one save away under Almost there, then your resonant discoveries grouped by day or session.",
              width: 1440,
              height: 900,
              source: LOCAL,
            },
          },
          {
            kind: "table",
            columns: ["Part", "What it shows"],
            rows: [
              ["Weekly numbers", "Resonant discoveries and new artists this week. A discovery is a resonant track by an artist you hadn't heard before."],
              ["New from artists you discovered", "Recent releases from artists who resonated with you, up to two per artist, minus anything you already played or saved. Play or save from the card."],
              ["Almost there", "Tracks you played through in the last seven days that haven't resonated yet, with the time left. Save or play one again in time and it joins your journal. Saving also adds it to your library."],
              ["Your journal", "Resonant tracks grouped by AI DJ session, or by day when you listened on your own. Each has a short reason it fits you, whether you replayed or saved it, and New to you for a first-time artist."],
            ],
          },
          {
            kind: "list",
            items: [
              "Each artist gets one suggested next step on their first track: their artist page, or their open show campaign. Nothing happens unless you open it.",
              "Use Add to Playlist on a track or a whole group to keep the music.",
              "During a session, a line on the AI DJ page counts that session's saves and replays, for example From this session: 2 saved, 1 replayed, or how many of its tracks are one save away. It is hidden when there is nothing to report.",
              "Nothing yet? Sonic Radar says so and offers to start a session. Play a track all the way through, then save or replay it.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Purchases are not listed here",
            text: "Sonic Radar is about listening, not buying. The AI DJ does not buy music for you. Anything you purchase yourself appears in your wallet and library.",
          },
          {
            kind: "callout",
            tone: "tip",
            title: "You control what trains your taste",
            text: "Whether AI DJ playback trains your taste profile is up to you. Manage it any time under Settings → privacy. If you turn it off, tracks the AI DJ played stay out of Sonic Radar, and resetting your taste memory starts Sonic Radar fresh. See Settings & privacy controls.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Your AI DJ", href: "/dj", description: "Start an AI-guided listening session." },
      { label: "AI DJ settings", href: "/settings?section=dj", description: "Your DJ name and the vibes it starts from." },
      { label: "Sonic Radar", href: "/sonic-radar", description: "Your resonant discoveries." },
    ],
    related: ["discover-music", "playing-music", "marketplace-buy", "settings-privacy", "how-recommendations-work"],
  },
  {
    slug: "crate-digger",
    surfaces: ["stemPurchases"],
    title: "Crate Digger",
    summary:
      "Describe what your DJ set needs and get a crate of tracks you can reorder, lock, swap and save, then get a quote and buy the stems with one signature, export the stems you own to rekordbox or Serato, and watch a saved crate for new tracks that fit it.",
    category: "discover",
    audiences: ["listener", "curator"],
    status: "partial",
    keywords: ["export", "rekordbox", "serato", "rekordbox xml", "serato crate", "cue", "download stems", "crate digger", "crate", "dj set", "dj", "set", "bpm", "key", "camelot", "energy", "stems", "license", "transition", "crossfade", "more like this", "reorder", "lock", "swap", "playlist builder", "quote", "buy", "receipt", "budget", "one signature", "watch", "notify", "new releases", "notification"],
    sections: [
      {
        id: "build",
        heading: "Build a crate",
        blocks: [
          {
            kind: "paragraph",
            text: "Crate Digger, under Crates & Stems in the sidebar (signed in), turns what your set needs into a crate of tracks. Describe it in your own words: tempo range, key, energy, the stems you need and what you can spend.",
          },
          {
            kind: "list",
            items: [
              "Ask for 1 to 25 lines, in the Lines box or in your sentence (\"4 tracks\"). Left empty, Lines uses your sentence's number, or 8.",
            ],
          },
          {
            kind: "steps",
            items: [
              "Open Crates & Stems, stay on the Build a crate tab and describe your set. To start from an idea, tap one of the examples under the box, then edit it to fit your set.",
              "Choose how many lines you want, or leave Lines empty to use the number in your sentence, and press Build crate.",
              "Check the banner at the top of your crate. It tells you how many tracks were found out of how many you asked for, and which parts of your request held tracks back.",
              "If part of your request could not be understood, it is shown back to you word for word so nothing is silently ignored.",
              "To remove a crate, press the bin on its card under Your crates and confirm. Its lines are deleted; stems you bought stay yours.",
              "A crate can't be deleted while a purchase from it is still going through.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/crate-digger-request.png`,
              alt: "The Crate Digger page with a 'What does your set need?' box holding a sentence about melodic house tracks around 122 to 128 BPM, a Lines field showing 8, a Build crate button, and, beside it, a Your crates list with two earlier crates.",
              caption: "Describe your set in your own words, choose how many lines you want, and press Build crate. Your earlier crates are listed underneath.",
              width: 1440,
              height: 900,
              source: LOCAL,
            },
          },
          {
            kind: "paragraph",
            text: "You can also start from a track you like. On a stem page, choose Start a crate from this track to get a crate of tracks that sit close to it.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Fully AI-generated tracks stay out unless you allow them",
            text: "A crate leaves out tracks declared fully AI-generated unless your request allows them. Paying for a listing never moves a track up your crate.",
          },
        ],
      },
      {
        id: "browse-and-add",
        heading: "Browse stems and add to a crate",
        blocks: [
          {
            kind: "paragraph",
            text: "Crate Digger lives under Crates & Stems in the sidebar, with two tabs: Build a crate and Browse stems. Browse stems is open to everyone, even without signing in. Every listing there has an Add to crate control.",
          },
          {
            kind: "steps",
            items: [
              "Open Crates & Stems and choose the Browse stems tab.",
              "Choose Add to crate on a listing you like. You need to be signed in for this.",
              "Pick one of your crates to add the track to it, or choose New crate from this track to start a fresh one.",
            ],
          },
          {
            kind: "paragraph",
            text: "If the track is already in that crate, or the crate is full (a crate holds up to 25 lines), you are told and nothing changes.",
          },
        ],
      },
      {
        id: "shape",
        heading: "Shape your crate",
        blocks: [
          {
            kind: "paragraph",
            text: "Your crate is ordered like a set, moving through energy and keys that fit together. Make it yours:",
          },
          {
            kind: "list",
            items: [
              "Move a line up or down with its buttons.",
              "Lock a line to keep it exactly where it is. Locked lines stay put when you move other lines around them, and they are not swapped out.",
              "Swap for similar replaces a line with another track that fits the same filters. If nothing fits better, you are told and the line stays.",
              "Remove a line you do not want. You are asked to confirm first.",
              "Give the crate a title and press Save crate. Changes are kept only when you save.",
            ],
          },
          {
            kind: "paragraph",
            text: "The filters above your crate show what it was built with. Remove a filter or change the tempo range or number of lines, then build a new crate from them. Your original crate stays in your list.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/crate-digger-crate.png`,
              alt: "A saved crate titled Friday warm-up. A banner says 6 of 8 found and lists what held lines back and the part of the request that could not be read. Below are filter chips such as 122-128 BPM and Key 8A, a title box with a Saved button, and the first line, Neon Drift, showing tempo, key, energy, stems with quality scores, open license options with what each license grants, and Move up, Move down, Lock, Swap for similar and Remove buttons.",
              caption: "A crate: the match banner, the filters it was built with, your title, and each line with its measured details, stems and license options.",
              width: 1440,
              height: 1376,
              source: LOCAL,
            },
          },
        ],
      },
      {
        id: "lines",
        heading: "What each line shows",
        blocks: [
          {
            kind: "definitions",
            items: [
              { term: "Tempo, key and energy", description: "Measured from the audio. When something could not be measured it says unknown instead of guessing." },
              { term: "Stems", description: "The parts you can license, such as vocals, drums or bass, each with a quality score where one has been measured." },
              { term: "License options", description: "For each license type, what it lets you do and an indicative price. If a license has no standard terms yet, the line says so and asks you to check the listing before buying." },
              { term: "Unavailable", description: "A track that is no longer available stays in your crate, clearly marked, until you remove or swap it." },
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Prices are indicative",
            text: "Prices in a crate are a guide. The quote you get when you buy sets the final price, read from the network when you ask for it.",
          },
        ],
      },
      {
        id: "transitions",
        heading: "Preview a transition",
        blocks: [
          {
            kind: "paragraph",
            text: "Between two lines, Preview transition plays a short crossfade from the end of one track into the next, blended over about eight beats.",
          },
          {
            kind: "list",
            items: [
              "It nudges the two tempos together, within a small limit.",
              "It mixes only the two tracks' own audio; nothing is generated or saved.",
              "Lines without a preview show no button.",
            ],
          },
        ],
      },
      {
        id: "quote-and-buy",
        heading: "Get a quote and buy",
        blocks: [
          {
            kind: "paragraph",
            text: "At the bottom of a saved crate, Buy this crate prices the stems you want and lets you buy them all with one signature. Nothing is bought until you approve the exact stems and the total.",
          },
          {
            kind: "steps",
            items: [
              "Save your crate, then press Get a quote. A quote prices the crate as it is saved.",
              "Check the quote. Each line shows its license and what it allows, then each stem with its price, the artist side's share and the platform fee.",
              "Change a line's license or switch stems on or off, and it is priced again.",
              "Stems that cannot be bought are listed with the reason, for example sold out, expired or not for sale at that license. They are not part of the total.",
              "Look at the total in each currency and in dollars. If your crate has a budget and the quote is above it, you are told.",
              "Press Approve and buy. A confirm step lists exactly what will be bought and the total. Press Confirm and sign and approve once with your passkey.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/crate-digger-quote.png`,
              alt: "The Buy this crate panel with a quote. A countdown reads Prices are good for 10:00. Each line shows its track, a license menu, what the license grants, stem checkboxes and every stem with its price, the artist side and the platform fee. A sold-out vocals stem and a track that is not for sale at this license are marked Not in this quote with the reason. At the bottom are the total in USDC and dollars and the Approve and buy and Get a new quote buttons.",
              caption: "A quote: every line with its license, stems and prices, the stems that could not be quoted and why, and the total you approve.",
              width: 929,
              height: 1650,
              source: LOCAL,
            },
          },
          {
            kind: "paragraph",
            text: "A quote lasts about ten minutes; then press Get a new quote. Before you sign, every stem is checked against the network again.",
          },
          {
            kind: "list",
            items: [
              "If something changed (sold out, price moved, or your balance doesn't cover every stem), you see what was left out and why, and are asked whether to buy the rest. Nothing is sent until you say yes.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "You are never charged for a stem that cannot be bought",
            text: "A stem that was left out, or that does not appear in the purchase, is not charged. If you cancel the signature, nothing is charged and your quote stays open until it runs out.",
          },
          {
            kind: "paragraph",
            text: "When the purchase is confirmed, you see a receipt for each stem: bought, not bought, or left out with the reason, and a link to the transaction. Reopen the crate later and the receipts of your latest quote are still there. If it says it is still confirming, press Check again in a minute.",
          },
        ],
      },
      {
        id: "export",
        heading: "Export to rekordbox or Serato",
        blocks: [
          {
            kind: "paragraph",
            text: "Below the quote, Export to rekordbox or Serato takes the stems you already own from this crate into your DJ software. It lists only stems you own under a personal, remix or commercial license. Exporting never buys or licenses anything, and a track you have not bought is shown under Left out with the reason.",
          },
          {
            kind: "steps",
            items: [
              "Press Download stems. Your browser saves one file per stem, named with the artist, the track and the stem. If it asks, allow multiple downloads.",
              "Move those files into one folder on your computer.",
              "Type that folder in Folder where you saved these files, for example /Users/you/Music/Resonate on a Mac or C:\\Users\\you\\Music\\Resonate on Windows. It is remembered in this browser only; Resonate does not keep it.",
              "Press rekordbox XML or Serato crate and save the file.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/crate-digger-export.png`,
              alt: "The Export to rekordbox or Serato panel. It lists three stems you own, such as Neon Drift Vocals with its license, tempo, key, a cue time and the file name it is saved as. Below are a Download stems button, a Folder where you saved these files box holding a folder path, rekordbox XML and Serato crate buttons with short instructions, and a Left out list that explains why four tracks are not in the export.",
              caption: "Export: the stems you own with their file names, the folder box, the two export buttons, and the lines that were left out and why.",
              width: 929,
              height: 1101,
              source: LOCAL,
            },
          },
          {
            kind: "definitions",
            items: [
              { term: "rekordbox", description: "In rekordbox choose File > Import > rekordbox xml, or point Preferences > Advanced > rekordbox xml at the file. Each stem comes with its measured tempo and key, and a cue at the first beat when we measured one. Nothing is guessed: a stem without a measured tempo or first beat has no cue." },
              { term: "Serato", description: "Copy the crate file into the _Serato_/Subcrates folder on the same drive as your stems. The crate only lists the files. Serato works out tempo, key and cues from its own analysis, so they do not come from Resonate." },
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "One file per stem, no full mix",
            text: "Resonate sells stems, so each owned stem is its own file. The export does not include a full mix. The list comes from your saved crate; save your changes to see them here.",
          },
        ],
      },
      {
        id: "watch",
        heading: "Watch a crate",
        blocks: [
          {
            kind: "paragraph",
            text: "Once a crate is saved, Watch for new releases tells you when a new track fits every filter: a notification opens the crate, and the track appears under Recent matches with a link to its release.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/crate-digger-watch.png`,
              alt: "The Watch for new releases panel of a saved crate. Notify me is selected next to a Stop watching button, a line says watching until Dec 27, 2026, and below it reads 3 new matches this month with a Recent matches list of three tracks, each linking to its release.",
              caption: "Watching: the end date, this month's matches and the newest tracks that fit.",
              width: 929,
              height: 308,
              source: LOCAL,
            },
          },
          {
            kind: "steps",
            items: [
              "Save the crate. A draft crate says Save the crate to watch it.",
              "Under Watch for new releases, pick how long to watch and choose Notify me.",
              "To stop, press Stop watching at any time. Watching also stops by itself on the date shown.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Watching only tells you; it never buys",
            text: "A match is a prompt to open the crate and ask for a quote, which you approve as usual.",
          },
          {
            kind: "list",
            items: [
              "At most 20 match notifications a day; further matches still show on the crate.",
              "Never matches: your own releases, tracks already in the crate, and fully AI-generated tracks unless the crate allows them.",
              "The month's count is worked out when you open the crate. There is no emailed summary.",
            ],
          },
        ],
      },
      {
        id: "coming-soon",
        heading: "What is coming soon",
        blocks: [
          {
            kind: "paragraph",
            text: "Building, editing, buying, exporting and watching a crate for new matches works today. Buying a match automatically, within a limit you set, is not available yet: watching only notifies you.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Crate Digger", href: "/crates", description: "Build, shape and buy a crate for your next set." },
      { label: "Browse stems", href: "/crates?tab=stems", description: "Browse stems and add them to a crate." },
    ],
    related: ["ai-dj", "how-recommendations-work", "playing-music", "marketplace-buy"],
  },
  {
    slug: "how-recommendations-work",
    title: "How recommendations work",
    summary:
      "The six rules every Resonate recommendation follows — on Home and in the AI DJ — for listeners and for artists.",
    category: "discover",
    audiences: ["listener", "artist"],
    keywords: ["recommendations", "ranking", "algorithm", "why this track", "explanation", "discovery", "exploration", "new artists", "ai-generated", "diversity", "fairness", "paid placement", "payola", "hide", "less of this", "taste", "ai dj", "home feed"],
    sections: [
      {
        id: "the-rules",
        heading: "The six rules",
        blocks: [
          {
            kind: "paragraph",
            text: "Home and the AI DJ pick music with one shared recommendation engine. Whatever it suggests passes through the same six rules before you see it.",
          },
          {
            kind: "definitions",
            items: [
              { term: "1. What you say comes first", description: "If you hide a genre, a mood or an artist, it stays hidden, whatever else the engine thinks. Things you asked to see less of are ranked lower." },
              { term: "2. No fully AI-generated tracks unless you ask", description: "Music that is entirely AI-generated is left out of your recommendations unless you explicitly asked for AI music. Tracks with some AI assistance keep their disclosure label." },
              { term: "3. Room for new artists", description: "About one pick in five (and at least one per page or session) is reserved for a verified human artist you have never played, close to your taste once your DJ knows it. These picks say \"Discovery pick\"." },
              { term: "4. Variety", description: "You get at most two tracks by the same artist per page, or per ten tracks in an AI DJ session." },
              { term: "5. Every pick says why", description: "Each recommendation carries a short reason, such as a vibe you chose, your learned taste, or a discovery pick. Reasons describe your taste in general and never list another listener's history." },
              { term: "6. Ranking is never for sale", description: "Nobody can pay to move a track up. Having stems for sale, a promotion or a partnership never changes where a track appears in your recommendations." },
            ],
          },
        ],
      },
      {
        id: "for-artists",
        heading: "What this means for artists",
        blocks: [
          {
            kind: "paragraph",
            text: "Your music reaches listeners because it fits their taste, not because of what you sell. Listing stems for sale does not raise your tracks in recommendations. If you are a verified human artist, new listeners whose taste is close to yours can meet your music through discovery picks.",
          },
        ],
      },
      {
        id: "your-controls",
        heading: "Your controls",
        blocks: [
          {
            kind: "paragraph",
            text: "You can hide or downrank genres, moods and artists, ask for more of a genre or mood, tell us in your own words what you want more or less of (you see and confirm every change first), choose whether AI DJ playback trains your taste, and reset your taste at any time from Settings. See Settings & privacy controls.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Discover", href: "/", description: "Your personalized Home feed." },
      { label: "Your AI DJ", href: "/dj", description: "Start an AI-guided listening session." },
      { label: "Settings", href: "/settings", description: "Hide, downrank, boost or reset your taste." },
    ],
    related: ["discover-music", "ai-dj", "settings-privacy"],
  },
];
