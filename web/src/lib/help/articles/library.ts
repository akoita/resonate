import type { HelpArticle } from "../types";
import { SHOT, LOCAL } from "./shared";

/** Your listening, playlists and library. */
export const libraryArticles: HelpArticle[] = [
  {
    slug: "your-listening",
    title: "Your listening",
    summary:
      "See how you listen: time listened, top artists and tracks, the genres and moods you play, when in the day you listen, and your listening streak. Only you can see it.",
    category: "library",
    audiences: ["listener"],
    status: "available",
    keywords: ["stats", "statistics", "listening stats", "listening time", "minutes listened", "top artists", "top tracks", "most played", "recap", "insights", "analytics", "streak", "genres", "moods", "history", "listening history"],
    sections: [
      {
        id: "overview",
        heading: "What the page shows",
        blocks: [
          {
            kind: "paragraph",
            text: "Open Your listening from the account menu at the bottom of the sidebar, or from the Your listening button in your Library. Pick 7 days, 30 days, 90 days or Year at the top; the page remembers your choice on this device.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/your-listening.png`,
              alt: "The Your listening page: a large number of hours listened with the change against the period before, a one-line summary naming the top artist and the time of day you listen most, tiles for plays, tracks, artists and streak, a bar chart of minutes listened each day, the top artists with the first one highlighted, the top tracks with a Play these button, genre and mood bars, and a breakdown by morning, afternoon, evening and night.",
              caption: "Your listening over 30 days.",
              width: 1440,
              height: 900,
              source: LOCAL,
            },
          },
          {
            kind: "list",
            items: [
              "Time listened, with how it compares with the period just before. Time is counted from how far each play got, so it is a careful estimate rather than an exact stopwatch.",
              "Plays, tracks, artists (with how many were new to you) and your streak: the days in a row you have listened, up to today.",
              "Your rhythm: minutes listened each day (each week for a year). Point at or tab to a bar to see that day.",
              "Top artists and top tracks. Press Play these to queue your top tracks, or a cover to play one track.",
              "Your sound profile: the share of your plays by genre and by mood, as the artists described their releases.",
              "When you listen: morning, afternoon, evening and night by your device's clock, weekdays against weekends, how often you play tracks to the end, and how many tracks you saved.",
            ],
          },
        ],
      },
      {
        id: "what-counts",
        heading: "What counts as a play",
        blocks: [
          {
            kind: "paragraph",
            text: "A play counts once a track has played for 30 seconds, the same rule artists see. Plays the AI DJ starts for you count too. Files from your own device are not counted, because Resonate never learns what you play from them.",
          },
          {
            kind: "callout",
            tone: "tip",
            title: "Your history, your choice",
            text: "The page is built from the plays you let Resonate remember. If usage measurement is off, new plays are not remembered, and the empty page says so and lets you turn it on there. Resetting your taste memory also starts this page fresh. See Settings & privacy controls.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Your listening", href: "/listening", description: "Your listening time, top artists, tracks, genres and moods." },
      { label: "Privacy settings", href: "/settings?section=privacy", description: "Choose whether Resonate remembers your plays." },
    ],
    related: ["library-playlists", "settings-privacy", "product-analytics", "ai-dj"],
  },
  {
    slug: "resonance",
    title: "Resonance: your year in music",
    summary:
      "Play back your year as a story with sound: your artists, where your listening went, your top song taken apart into stems, what you made, and a card to share. Artists get their own recap.",
    category: "library",
    audiences: ["listener", "artist"],
    status: "available",
    keywords: ["resonance", "year in review", "year in music", "recap", "yearly recap", "annual", "wrapped", "rewind", "share", "story", "top artist", "top songs", "artist recap", "end of year", "year playlist", "save top songs", "solo stem", "month dial", "video", "clip", "animated"],
    sections: [
      {
        id: "open",
        heading: "Open it",
        blocks: [
          {
            kind: "list",
            items: [
              "In December and January: the Resonance banner on Home, or Resonance in the sidebar.",
              "Any time: Your year in Resonance in the account menu, or Hear your year in Resonance on Your listening.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/resonance.png`,
              alt: "The Resonance story on a laptop: a card titled Your year reached 38 artists, with the top five artists as records, ranked by plays, with their plays and listening time, a card counter and sound, pause and close buttons at the top, and back and next arrows around the progress dots at the bottom.",
              caption: "Where your listening went, one of the story cards.",
              width: 1440,
              height: 900,
              source: LOCAL,
            },
          },
        ],
      },
      {
        id: "watch",
        heading: "Watch and listen",
        blocks: [
          {
            kind: "steps",
            items: [
              "Choose Play with sound, or Play silently.",
              "The cards move on by themselves. Press → or the next arrow at the bottom to skip ahead; ← or the back arrow goes back.",
              "With sound on, your own top songs play under the cards. On Taken apart, your top song's stems join one by one. A caption names what is playing.",
              "On Taken apart, with sound on, tap a stem (Drums, Bass, Melody, Vocals) to hear it alone. Tap it again to bring the others back.",
            ],
          },
          {
            kind: "definitions",
            items: [
              { term: "Sound button (M)", description: "Turns the music on or off." },
              { term: "Pause button (Space)", description: "Holds the current card. Cards do not move on by themselves if your device asks for reduced motion." },
              { term: "Play your year", description: "Queues your top songs in the player." },
              { term: "Save as a playlist", description: "Keeps up to 50 of your top songs as “Resonance <year>” in your Library." },
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Previews are not plays",
            text: "The music under the cards does not count as plays and does not change your stats.",
          },
        ],
      },
      {
        id: "cards",
        heading: "What the cards show",
        blocks: [
          {
            kind: "table",
            columns: ["Card", "What it shows"],
            rows: [
              ["Time together", "Hours listened, days with music, your best streak, and a dial of your months. Pick a month to see its time."],
              ["Your artist", "Your top artist and their share of your listening."],
              ["Where it went", "How your listening split across artists. It counts for the artists you play, never a shared pool."],
              ["Taken apart", "Your top song's stems, layer by layer."],
              ["Discoveries", "New artists, and new releases you heard among the first."],
              ["Your support and You made", "Artists followed, stems bought, shows backed, remixes started and published."],
              ["Your AI DJ", "Sets the AI DJ built for you."],
            ],
          },
          {
            kind: "paragraph",
            text: "A card with nothing to show is skipped. The last card gives your year a name and lets you replay it or switch year.",
          },
        ],
      },
      {
        id: "share",
        heading: "Share your year",
        blocks: [
          {
            kind: "steps",
            items: [
              "On the last card, choose Share your year.",
              "Pick a shape: Story for stories and status, Square for feeds, Wide for messages and link posts.",
              "Choose Share, Download, or Copy caption.",
              "Or pick a network under Post on: X, Bluesky, Threads, LinkedIn, Facebook, WhatsApp or Telegram.",
            ],
          },
          {
            kind: "paragraph",
            text: "Post on opens that network with your caption and link filled in. Networks don't let another site attach a picture, so Resonate copies your image first: paste it into the post. Where pasting isn't possible, the image is saved so you can attach it.",
          },
          {
            kind: "callout",
            tone: "tip",
            title: "What a share reveals",
            text: "A downloaded image or clip shows the numbers, names and covers on it. A public link shows numbers and names only. Without a public link, the link opens the viewer's own Resonance, never yours.",
          },
        ],
      },
      {
        id: "public-link",
        heading: "Public link and single stories",
        blocks: [
          {
            kind: "definitions",
            items: [
              { term: "Public link", description: "On the share screen, choose Make a public link. Anyone with it can watch your year, without signing in. Posts then show your card as the preview." },
              { term: "One story", description: "Press the share button on any card. Download that story as an image, or copy or post a link that opens on that story." },
              { term: "Story clip", description: "On the stories that move (time, first song, top artists, stems, discoveries and AI DJ), the share button also offers a 7-second silent video, as a story or a square. Your browser makes it, so keep the tab open while it records." },
              { term: "Stop sharing", description: "Choose Stop sharing next to the link. It stops working at once." },
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "What a public link shows",
            text: "Your numbers, top artists, songs and sound. Never your name, your account, the days you listened, or who you follow.",
          },
        ],
      },
      {
        id: "playlist",
        heading: "Keep your year as a playlist",
        blocks: [
          {
            kind: "steps",
            items: [
              "On your songs card or the last card, choose Save as a playlist.",
              "Open it from the card, or find “Resonance <year>” in Library › Playlists.",
              "While the year is still going, choose Update with my latest top songs to refresh it.",
            ],
          },
          {
            kind: "table",
            columns: ["You can", "You can't"],
            rows: [
              ["Play it, queue it, share it, move it to a folder, delete it", "Rename it, add, remove or reorder its songs"],
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Why it's locked",
            text: "Resonance keeps the list so it stays a true record of your year. To change it, add its songs to a playlist of your own.",
          },
        ],
      },
      {
        id: "artists",
        heading: "For artists",
        blocks: [
          {
            kind: "paragraph",
            text: "Artists see listeners reached, plays, top tracks, new followers, first listeners, remixes and stems sold for the year. Open it from the last card of your Resonance, or go to Resonance for artists. Listeners are never named, your own plays are left out, and listener counts under five show as “Under 5”.",
          },
        ],
      },
      {
        id: "limits",
        heading: "Limits",
        blocks: [
          {
            kind: "list",
            items: [
              "Resonance uses the same plays as Your listening. If Resonate is not remembering your plays, your year stays empty. See Settings & privacy controls.",
              "Files from your own device are not counted.",
            ],
          },
        ],
      },
    ],
    appLinks: [
      { label: "Resonance", href: "/resonance", description: "Your year in music, as a story with sound." },
      { label: "Resonance for artists", href: "/resonance/artist", description: "How listeners met your music this year." },
      { label: "Your listening", href: "/listening", description: "Your listening stats for any period." },
    ],
    related: ["your-listening", "settings-privacy", "ai-dj"],
  },
  {
    slug: "library-playlists",
    title: "Your library & playlists",
    summary:
      "Save tracks to your library, find the stems you bought, organize them into playlists, and share a playlist publicly — by link or in the global catalog.",
    category: "library",
    audiences: ["listener", "producer"],
    keywords: ["library", "playlist", "save", "remove", "bulk remove", "collection", "share", "public playlist", "folders", "favorites", "discover", "catalog", "stems", "my stems", "purchased stems", "my purchases", "license", "remix-ready", "upgrade", "local files", "my music folder", "another device", "on another device", "other devices", "all my devices", "upload my music", "add music", "my mp3", "phone", "import", "sync", "add folder here", "my file", "edit album", "look up details", "musicbrainz", "album art", "cover", "file location", "artist version", "switch", "replace my file", "same recording", "also on resonate", "use my file"],
    sections: [
      {
        id: "library",
        heading: "Your library",
        blocks: [
          {
            kind: "paragraph",
            text: "Your library is everything you have saved. Save a track from Discover, a release page, the catalog, or the Player, and it appears here ready to play.",
          },
          {
            kind: "paragraph",
            text: "Artist and album pages inside My Library are private groupings built from your saved or device-local music. Their My Library label sets them apart from public Resonate profiles and catalog pages, even when the names match.",
          },
          {
            kind: "list",
            items: [
              "For music saved from Resonate, View catalog release or View Resonate profile opens the public page.",
              "Public releases you have saved show Open in My Library.",
              "Device-only or mixed artist groupings use Explore in catalog, so a matching name is never presented as proof that two artists are the same person.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/library.png`,
              alt: "My Library with saved tracks and an open More actions menu offering Remove from library.",
              caption: "Open a saved track's menu to remove it, or select several tracks for bulk removal.",
              width: 1440,
              height: 900,
              source: LOCAL,
            },
          },
        ],
      },
      {
        id: "remove-music",
        heading: "Remove music",
        blocks: [
          {
            kind: "list",
            items: [
              "Open a track's More actions menu, or the menu on an artist or album card, and confirm the number of tracks. Or select several tracks and choose Remove from library.",
              "A removed track also leaves your play queue. If removal fails, your library stays as it was and shows an error.",
              "Purchases and playlists are not affected. Owned stems stay in your library while you hold them.",
              "A removed local file stays on your device but won't come back on the next folder scan.",
            ],
          },
        ],
      },
      {
        id: "own-music-everywhere",
        heading: "Play your own music on all your devices",
        blocks: [
          {
            kind: "paragraph",
            text: "Add songs you own and play them on your phone, tablet and computer, next to everything else in your library. You can keep 10 hours of music this way, about 150 songs. Only you can hear them.",
          },
          {
            kind: "steps",
            items: [
              "In your Library, choose Add music, on a phone or a computer, in any browser.",
              "Choose files, tick the box to confirm they are yours, and choose Add songs.",
              "Leave the tab open while they are sent. Each song plays on all your devices a minute or two later.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/library-add-music.png`,
              alt: "The Add your music window with three songs chosen, a bar showing how many of the 10 hours are used, and a box to confirm the songs come from your own files.",
              caption: "The bar shows how much of your 10 hours is used.",
              width: 1440,
              height: 900,
              source: LOCAL,
            },
          },
          {
            kind: "definitions",
            items: [
              { term: "Play on all my devices", description: "In the menu of a song or album from a folder on this computer. Does the same without choosing the files again." },
              { term: "On all my devices", description: "The badge of a song that plays everywhere. On a phone you see only its cloud." },
              { term: "Keep on this device only", description: "In the same menu. Deletes the online copy and gives its time back. The file on this device stays." },
            ],
          },
          { kind: "subheading", text: "Good to know" },
          {
            kind: "list",
            items: [
              "Keep your original files. Resonate stores a copy for listening, not a backup, and you can't download it.",
              "Removing a song from your library deletes its online copy too.",
              "When an artist has released one of your songs here, you can play their version instead. See Play the artist’s version of your songs.",
              "Files can be MP3, M4A, AAC, FLAC, WAV, AIFF, OGG, Opus or WMA, up to 200 MB and 3 hours each. Files protected against copying can't be added.",
              "Lost the connection? Sending continues when it is back. If you closed the tab, add the same file again within a day and it picks up where it stopped.",
            ],
          },
        ],
      },
      {
        id: "artist-versions",
        heading: "Play the artist’s version of your songs",
        blocks: [
          {
            kind: "paragraph",
            text: "Plays of your own files are not counted. When the artist of one of your songs has released it on Resonate, your Library offers to play their version in its place, so your plays count for them.",
          },
          {
            kind: "steps",
            items: [
              "In your Library, choose Review on the line that says some of your songs are on Resonate.",
              "The songs are grouped by release and already ticked. Untick any you want to keep as your own file.",
              "Choose Switch songs.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/library-artist-versions.png`,
              alt: "The Play the artists’ versions window: five songs ticked under two releases, one marked as the same recording by its sound, and a Switch 5 songs button.",
              caption: "Songs Resonate is sure of are ticked for you. One button switches them all.",
              width: 1440,
              height: 900,
              source: LOCAL,
            },
          },
          {
            kind: "definitions",
            items: [
              { term: "Same recording, by its sound", description: "Resonate recognised the music itself, so the song is found even when your file has another name or no name at all." },
              { term: "Have a look first", description: "Songs that may be another version, such as a live take. They are never ticked for you. Choose Listen to compare, or Not the same song to stop the suggestion." },
              { term: "Undo", description: "Right after switching, brings your files back." },
              { term: "Manage", description: "On the line that counts your switched songs. Use my file brings one song back, Use my files for all brings back every one." },
            ],
          },
          { kind: "subheading", text: "What changes" },
          {
            kind: "list",
            items: [
              "The artist’s version takes the same place in your library, albums, playlists and queue.",
              "Your file is kept, with its online copy. It is only hidden while the artist’s version plays.",
              "If the artist removes the song, or you remove their version from your library, your file returns by itself.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            text: "This stays between you and Resonate. Artists are not told who has their songs, and nothing switches until you say so. For songs you made available on all your devices, Resonate keeps a fingerprint of their sound to find them. It is deleted with the online copy.",
          },
        ],
      },
      {
        id: "your-own-files",
        heading: "Add a music folder from your computer",
        blocks: [
          {
            kind: "paragraph",
            text: "For a large collection, add its folder: there is no limit, and nothing is sent to Resonate unless you choose Play on all my devices. The songs play from the folder, on this computer.",
          },
          {
            kind: "steps",
            items: [
              "Open Settings › Library and choose Add Folder.",
              "Pick a folder. Its songs appear in your library.",
              "After restarting your browser, the first play may ask again for permission to read the folder.",
            ],
          },
          {
            kind: "list",
            items: [
              "Adding folders needs Chrome, Edge, another Chromium-based browser, or the Resonate desktop app.",
            ],
          },
          { kind: "subheading", text: "On your other devices" },
          {
            kind: "list",
            items: [
              "Your list of files follows your account; the audio stays on disk. To hear a song elsewhere, choose Play on all my devices in its menu, or add the same folder on the other device.",
              "What you change on one device shows on the others by itself, within a few seconds. No need to reload.",
              "On a device without the folder, those files are hidden. A note above your tracks says how many, which folder, and the two ways to hear them there.",
              "To see them anyway, turn on Show them greyed out (or Show files that are not on this device in Settings › Library). They show greyed out, marked On another device.",
              "Playlists always keep them in place, greyed out, so nothing goes missing.",
              "Moved, renamed or deleted a file? Rescan the folder in Settings › Library.",
            ],
          },
        ],
      },
      {
        id: "own-file-details",
        heading: "Edit your own files' details",
        blocks: [
          {
            kind: "list",
            items: [
              "Files from a folder carry a My file badge. The All / Resonate / My files filter above your tracks shows one kind at a time.",
              "Resonate reads each file's tags when you add it, including track and disc numbers (albums play in that order), label, composer, producer and the ℗ line.",
              "A file without tags is named from its file and folder names. A cover image in the folder, such as Folder.jpg or cover.jpg, becomes its artwork.",
              "File location, in the track menu, shows where the file is and opens its folder.",
            ],
          },
          {
            kind: "definitions",
            items: [
              { term: "Edit details", description: "In the track menu. Fixes one file's details." },
              { term: "Edit album", description: "On one of your albums. A CD rip often has no year: set it once here." },
              { term: "Edit artist", description: "On an artist from your own files. Changes the name on your tracks and lets you pick a picture only you see, on all your devices." },
              { term: "Edit files", description: "Select several of your files. Fields that differ show Mixed and stay as they are unless you type a value." },
              { term: "Look up details", description: "In Edit album. Finds the album on MusicBrainz so you can pick the right release. It fills only empty year, genre and label fields, and sends only the artist, album name and track count, when you click." },
            ],
          },
          {
            kind: "list",
            items: [
              "Your edits are saved in Resonate and follow your account. Files on disk are never changed, so a rescan doesn't undo them.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Your own files are private",
            text: "Nobody else can find or play them. Playing your own files never counts as a play, never pays or ranks an artist, and doesn't shape what the AI DJ learns about your taste. Putting music on Resonate for others is something artists do, through a release.",
          },
        ],
      },
      {
        id: "stems",
        heading: "Your stems",
        blocks: [
          {
            kind: "paragraph",
            text: "Every stem you buy lands in the Stems tab of your library. A new purchase can take a few minutes to show up. Stems you are selling appear there too, marked with a price tag.",
          },
          {
            kind: "definitions",
            items: [
              { term: "License badge", description: "Each stem you bought shows the best license you hold for it: Personal, Remix, or Commercial. If you bought the same stem twice, at Personal and later at Remix, it shows Remix." },
              { term: "Filter", description: "All shows every stem. Remix-ready shows the stems you hold at Remix or Commercial. Personal shows the ones you hold for your own listening." },
              { term: "Remix", description: "Opens the stem in Remix Studio when you hold a Remix or Commercial license." },
              { term: "Upgrade to Remix license", description: "Shown on stems you hold at Personal. It opens the stem's page, where you can buy the Remix license if the seller offers one." },
              { term: "Remix stems together", description: "When you own two or more remix-ready stems from the same song, one button above the list opens a single Remix Studio session with all of them." },
            ],
          },
          {
            kind: "paragraph",
            text: "You can also reach this tab from My purchased stems on Browse stems, or from the confirmation shown after you buy.",
          },
        ],
      },
      {
        id: "playlists",
        heading: "Building playlists",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open the Add to playlist action on any track, release, album, or artist page — including artist pages inside My Library.",
              "To add several tracks at once, select them in My Library and choose Add to playlist, or drag them onto a playlist in the side panel. Dragging a track from one playlist onto another copies it there; the original playlist keeps it.",
              "Create a new playlist or add the tracks to an existing one.",
              "Manage a playlist from the Playlists tab in your library. Drag a row by its number to move it.",
              "Each row's ⋯ button (shown when you point at it, always on touch screens), a right-click, or Shift+F10 / the Menu key opens Play next, Add to queue, Set repeats, Add to playlist and Remove from playlist.",
            ],
          },
          {
            kind: "list",
            items: [
              "Removing asks you to confirm, and takes the track out of this playlist only.",
              "Your playlist page and its public link look the same; yours only adds the editing options.",
              "Playlist covers, including public playlists you saved, show a mosaic of the artwork inside.",
            ],
          },
          {
            kind: "paragraph",
            text: "Adding a track to a playlist does not save it to your library, and it doesn't need to: catalog tracks play from a playlist whether or not you have saved them. Removing a track from your library leaves your playlists as they are.",
          },
        ],
      },
      {
        id: "sharing",
        heading: "Sharing a playlist",
        blocks: [
          {
            kind: "paragraph",
            text: "Playlists are private by default. Make one public and anyone with the link can listen and save it to their library.",
          },
          {
            kind: "list",
            items: [
              "A saved playlist is a live reference: when its owner edits it, your copy updates too.",
              "It opens in the Playlists tab of your library, like your own; Back to Playlists returns to the list. It also sits in the playlists panel beside your queue, under Saved from others.",
            ],
          },
          {
            kind: "paragraph",
            text: "Once a public playlist has at least one catalog track, it also appears in the catalog's Playlists tab, so listeners find it without a link. Point at its cover and press Add to library (press again to remove it). Make it private again and it leaves the catalog.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Private stays private",
            text: "Making one playlist public never exposes your other playlists or how you organize your library.",
          },
          {
            kind: "list",
            items: [
              "Your own device files stay private in a shared playlist: listeners see only how many personal files were left out, never their titles.",
              "Those files don't make a playlist eligible for the catalog, never count as plays for an artist, and never place you in a listener group.",
            ],
          },
        ],
      },
      {
        id: "unavailable-tracks",
        heading: "When a track is greyed out",
        blocks: [
          {
            kind: "paragraph",
            text: "A track can show as unavailable, most often because the artist withdrew it from streaming. It stays where you put it, greyed out with the reason, instead of disappearing.",
          },
          {
            kind: "list",
            items: [
              "It can't be played and is skipped when you play the playlist.",
              "It works again if the artist puts it back.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "What you bought stays yours",
            text: "Purchases are not affected. A stem or a moment you own stays playable whatever happens to the streaming version.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Your library", href: "/library", description: "Saved tracks and folders." },
      { label: "Playlists", href: "/library?tab=playlists", description: "Create, manage, and share playlists." },
      { label: "Your stems", href: "/library?tab=stems", description: "Stems you bought, with their licenses." },
      { label: "Browse the catalog", href: "/catalog", description: "Find public playlists from other listeners." },
    ],
    related: ["playing-music", "discover-music", "withdraw-a-release", "marketplace-buy", "remix-studio"],
  },
];
