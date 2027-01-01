import type { HelpArticle } from "../types";
import { SHOT, LOCAL_PUBLIC, LOCAL } from "./shared";

/** For artists. */
export const artistsArticles: HelpArticle[] = [
  // ───────────────────────────── For artists ──────────────────────────────
  {
    slug: "upload-music",
    title: "Upload & publish your music",
    summary:
      "Upload tracks, declare how AI contributed to each one, credit the right artists, and publish with content protection.",
    category: "artists",
    audiences: ["artist"],
    status: "partial",
    keywords: ["upload", "publish", "release", "stems", "separation", "own parts", "real parts", "official stems", "master parts", "session stems", "multitrack", "wav", "flac", "credits", "featured artist", "mood tags", "metadata", "demucs", "ai-assisted", "ai-generated", "ai disclosure", "human-made", "contribution", "suggested tags", "genre tags", "descriptor", "edit tags", "correct tags", "track note", "artist note", "liner notes", "intro", "voice intro", "record intro", "suggest a draft", "drafting assistant", "suggested mood tags", "microphone", "genre families", "styles", "deposit", "no deposit", "upload limit", "upload limits", "limit reached", "draft", "drafts", "unfinished release", "save and close", "continue later"],
    sections: [
      {
        id: "upload",
        heading: "Uploading a track",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open Upload and drop your song, or several for an EP or album. Resonate reads the title, artist, genre and cover saved in the file.",
              "Check them, and tap the cover to change it. Artist on this release is the name listeners will see.",
              "Say whether AI helped make each track.",
              "Choose Publish. Your files are sent at once: keep the tab open until they are. If your device asks you to confirm with your passkey, that records that the upload is yours, and your release is published either way.",
            ],
          },
          {
            kind: "paragraph",
            text: "You can then leave the page. Resonate separates each track into stems such as vocals, drums and bass, and a notification tells you when your release is live.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/upload.png`,
              alt: "The Upload page after a song was dropped: the cover with a Change cover button beside the release title, artist and genre; below, the track with the question 'Did AI help make this track?' and Human-made chosen; then Track details, Add another track, More details and Publish.",
              caption: "Drop a song, check what was read from it, answer the AI question and publish.",
              width: 1440,
              height: 1160,
              source: LOCAL,
            },
          },
          {
            kind: "list",
            items: [
              "More details holds the release type, date, label and moods.",
              "Track details holds featured artists, ISRC, the explicit flag, and writers and publisher.",
            ],
          },
          { kind: "subheading", text: "Add your own parts (optional)" },
          {
            kind: "paragraph",
            text: "Have the song's separate parts from your session, such as the vocals or the drums? Add them with the song. They are the real thing and show as Official; Resonate separates the parts you don't add.",
          },
          {
            kind: "steps",
            items: [
              "On a track, open Your own parts.",
              "Choose several files to place them by their names, like vocals.wav, or choose one per row. Use WAV or FLAC.",
              "Export each part from the same start as the song, at its full length. One part is enough.",
              "Choose Publish. Your parts go right after the song and are checked against it. Keep the tab open until the page says they are in.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/upload-own-parts.png`,
              alt: "Your own parts, open on a track of the Upload page: a Choose several files button, then one row each for Vocals, Drums, Bass, Guitar, Piano and Other. Vocals, Drums and Bass each show a chosen WAV file with its size, a Change button and a remove button; the other rows say WAV or FLAC, up to 300 MB each, with a Choose file button.",
              caption: "Your own parts on a track: three files placed by their names, three rows left empty. Sample files.",
              width: 735,
              height: 540,
              source: LOCAL,
            },
          },
          {
            kind: "list",
            items: [
              "A part that fails a check is named with its reason. Your release is published all the same, and you can add the part again on its page.",
              "On your first releases, your parts show once the song has passed its audio check, a few minutes later. You have nothing to do.",
            ],
          },
          { kind: "subheading", text: "Finish a release later" },
          {
            kind: "list",
            items: [
              "Your release is saved as you fill it in, with its songs and cover. Leave the page, or choose Save and close.",
              "Open Upload again and choose Continue under Unfinished releases. Delete removes the saved copy, never your original files.",
              "Unfinished releases stay on the device and browser where you started them, for your account only. Clearing the browser's data removes them.",
            ],
          },
        ],
      },
      {
        id: "ai-disclosure",
        heading: "Declare AI involvement for each track",
        blocks: [
          {
            kind: "paragraph",
            text: "Before publishing a new upload, choose Human-made, AI-assisted, or Fully AI-generated for every track. For a multi-track release, you can give the same answer for every track and then adjust individual tracks.",
          },
          {
            kind: "definitions",
            items: [
              {
                term: "Human-made",
                description: "Choose this when you are declaring that AI did not contribute to the track.",
              },
              {
                term: "AI-assisted",
                description: "Choose this when AI contributed to part of the track, then select at least one affected area: vocals, instruments, writing, production, or post-production.",
              },
              {
                term: "Fully AI-generated",
                description: "Choose this when the whole recording was generated with AI.",
              },
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "What a fully AI-generated declaration changes",
            text: "The track stays on your artist page and in search, and can be opened and played directly. It carries an AI-generated label. Home and the catalog show it only to listeners who turned on Show AI-generated music, and recommendations, AI DJ, Trending and Top Artists never promote it.",
          },
          {
            kind: "callout",
            tone: "tip",
            title: "Resonate-created music is labeled automatically",
            text: "When Resonate's own creation tools already know the track's origin, they record the AI declaration for you. Published remixes derive their label from how the remix was created.",
          },
        ],
      },
      {
        id: "credits",
        heading: "Crediting artists",
        blocks: [
          {
            kind: "paragraph",
            text: "Add the primary artist, track artist and any featured artists. Your selected primary artist stays linked to that exact profile when you upload.",
          },
          {
            kind: "list",
            items: [
              "Choose the exact existing profile Resonate suggests. When several share a name, the list shows how many, with a short ID beside each.",
              "Or add a new artist, which is held for review before it links to a profile.",
            ],
          },
          {
            kind: "callout",
            tone: "tip",
            title: "Tag the mood",
            text: "Add mood tags so your release surfaces in mood browsing and the AI DJ can match it to the right sessions.",
          },
        ],
      },
      {
        id: "suggested-tags",
        heading: "Tags on your tracks",
        blocks: [
          {
            kind: "paragraph",
            text: "Resonate suggests tags for each published track from its genre, titles and measured sound: genre families such as World or Hip-Hop, finer styles, tempo, energy and whether it has vocals. They show under each track on your release page.",
          },
          {
            kind: "list",
            items: [
              "The AI DJ and discovery use them to find your music when someone asks for a style, even if your genre is a place name, a local style or empty.",
            ],
          },
          {
            kind: "steps",
            items: [
              "On your release page, choose Edit tags under a track.",
              "Tick or untick genre families, and add or remove styles from the suggestions (you can't invent new styles).",
              "Choose Save tags.",
            ],
          },
          {
            kind: "list",
            items: [
              "Once saved, the tags are yours: a new analysis won't replace them, and the AI DJ uses your version.",
              "The release owner and managers allowed to edit track details can do this, here and for notes and intros below.",
              "To check what listeners see, choose Listener view at the top of your release page. Owner view brings your tools back.",
            ],
          },
          {
            kind: "list",
            items: [
              "Moods belong to the whole release. Under its title, tap a mood (Chill, Late Night, Warm…) to switch it on or off, at any time after publishing. Each change saves at once.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "What you cannot change",
            text: "Tempo, energy and whether a track has vocals are measured from the audio, so they are shown but cannot be edited. Tags never change your AI declaration, the explicit flag, your rights status or whether your release is published.",
          },
        ],
      },
      {
        id: "track-notes-intros",
        heading: "Notes and spoken intros",
        blocks: [
          {
            kind: "paragraph",
            text: "Add a note to each track: how it was made, what it's about, who played on it. Choose Add a note under the track, write up to 280 characters (no links) and choose Save note.",
          },
          {
            kind: "list",
            items: [
              "Listeners see it in About this track, labelled as yours, and the AI DJ quotes it when asked about the track. Edit or remove it any time.",
              "If a reported note is removed by an operator, your release page says so and you can write a new one.",
            ],
          },
          {
            kind: "paragraph",
            text: "Not sure what to write? Suggest a draft writes a line from what Resonate stores about the track. It goes into the box for you to edit; listeners see nothing until you choose Save note.",
          },
          {
            kind: "list",
            items: [
              "It uses only stored facts: release details, credits, your confirmed genre and vocal tags, and measured tempo, key and energy. It says so when there is little to go on.",
              "It can also suggest mood tags for the release, added only if you choose Add these tags.",
            ],
          },
          { kind: "subheading", text: "A spoken intro in your own voice" },
          {
            kind: "steps",
            items: [
              "Choose Record an intro under the track.",
              "Record (your browser asks for the microphone the first time), or upload a recording such as a phone voice memo. It must be 5 to 20 seconds; recording stops at 20.",
              "Listen back and tick the box confirming it is your own voice, recorded by you, not synthetic, generated or cloned.",
              "Choose Save intro.",
            ],
          },
          {
            kind: "list",
            items: [
              "Listeners can play it in About this track, and the AI DJ plays it before your track. Replace or remove it any time.",
              "If a reported intro is removed by an operator, it stops playing and you can record a new one.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Your voice only",
            text: "Resonate never creates synthetic voices or copies an artist's voice. Intros are recorded by artists themselves, and uploading someone else's voice, or a generated one, breaks this rule.",
          },
        ],
      },
      {
        id: "live",
        heading: "When your release is live",
        blocks: [
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/release-live.png`,
              alt: "The 'Your music is live' window for Glass Rivers by Aya Lune, with the cover, the song's waveform, a link with a Copy link button, sharing buttons and links to save a square or story image.",
              caption: "Shown the first time you open a release that just went live.",
              width: 1440,
              height: 900,
              source: LOCAL,
            },
          },
          {
            kind: "definitions",
            items: [
              { term: "Copy link", description: "Anyone who opens it can listen, without an account. In a chat it shows a picture of your release." },
              { term: "Save an image", description: "Your cover and the real shape of your song, square for a post or tall for a story. Find both again under Share on the release page." },
            ],
          },
        ],
      },
      {
        id: "publish",
        heading: "Rights & publishing",
        blocks: [
          {
            kind: "paragraph",
            text: "Publishing uses a release-specific route. You may self-attest provenance for an upload, but self-attestation is not independent rights verification. Depending on account trust and release signals, Resonate may publish with limited monitoring, request evidence, or route the release for review. Marketplace access and payout eligibility remain gated by the release's rights state; account verification alone does not clear release rights.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Deposits and upload limits",
            text: "When publishing takes no Content Protection deposit, the Upload page shows no deposit step. The record that the upload is yours is written while your files are sent, and never holds your release back. When a deposit is taken, confirm the amount in the Refundable deposit box before you press Publish. You claim it back from the Wallet.",
          },
          {
            kind: "list",
            items: [
              "Accounts not yet verified can then publish a limited number of releases and tracks per day and in total. The Upload page tells you when you get close, and holds Publish if an upload would go over.",
              "Verified artists have no limits. Bringing a large catalog? Ask us to lift them for your account.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Audio check",
            text: "Every upload is compared with music already on Resonate, including re-encoded or trimmed copies. If your account is not verified yet, your release stays private until the check passes, usually within minutes. You can still play it yourself.",
          },
          {
            kind: "list",
            items: [
              "A match with another artist's track, or with a work removed after a rights complaint, sends the release to review.",
              "If the check cannot run, processing fails and you can try again.",
            ],
          },
          {
            kind: "paragraph",
            text: "After publishing, open Your catalog to follow processing. Release and track statuses update while the page is open, including failures. The catalog checks again when you return to the tab, so you do not need to reload it to see the latest result.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/artist-catalog.png`,
              alt: "The Managed Catalog page for Test Artist showing one ready release, one track, three resources, and a release inventory row for Test Release.",
              caption: "Managed Catalog: review release status, track counts, resources, and rights routing after publishing.",
              width: 1440,
              height: 900,
              source: LOCAL,
            },
          },
        ],
      },
    ],
    appLinks: [
      { label: "Upload", href: "/artist/upload", description: "Upload and publish a release." },
      { label: "Your catalog", href: "/artist/catalog", description: "Manage your releases and tracks." },
    ],
    related: ["rights-protection", "marketplace-sell", "artist-analytics", "create-ai-music", "artist-agreement", "composition-details"],
  },
  {
    slug: "composition-details",
    title: "Songwriters, publisher and work codes",
    summary:
      "Record who wrote each song, who publishes it, its work code and whether it is a cover or uses samples. For operators: the usage report.",
    category: "artists",
    audiences: ["artist", "operator"],
    keywords: ["composition", "songwriter", "writer", "composer", "lyricist", "arranger", "publisher", "self-published", "iswc", "work code", "ipi", "society", "collecting society", "sacem", "prs", "ascap", "bmi", "cover", "sample", "split", "share", "usage report", "reuse", "licence", "stems for sale", "counted plays"],
    sections: [
      {
        id: "why",
        heading: "Why it matters",
        blocks: [
          {
            kind: "paragraph",
            text: "A recording and the song it performs are two different things. The recording code (ISRC) identifies your recording. The song itself has writers, maybe a publisher, and a work code (ISWC). Collecting societies pay songwriters from usage reports, and those need these details. Everything here is optional, and nothing is charged or paid because of it.",
          },
        ],
      },
      {
        id: "enter",
        heading: "Adding the details",
        blocks: [
          {
            kind: "steps",
            items: [
              "When you upload, open Composition details under a track's settings. Or, after publishing, open the release page and choose Add details next to a track in the Composition section.",
              "Add each writer with their role: composer, lyricist or arranger. You can add their collecting society and IPI number if they have one.",
              "Shares are optional. If you enter one, give every writer a share, and make them add up to 100%.",
              "Name the publisher, or tick Self-published. Add the work code if the song has one.",
              "If the recording is a cover, or contains samples, tick the box and say what it covers or samples.",
              "If you want to sell stems or licences of the track, tick Everyone who owns this song agrees to licences for reuse. See Selling stems and licences below.",
              "Choose Save. On a release with several tracks, Copy to all tracks fills the other tracks with the same writers and publisher. Work codes and the reuse agreement are not copied, because each song has its own.",
            ],
          },
          {
            kind: "callout",
            tone: "tip",
            title: "Codes are checked",
            text: "A work code looks like T-123.456.789-0, and its last digit is a check digit, so a typo is caught. An IPI number has 9 to 11 digits.",
          },
        ],
      },
      {
        id: "selling",
        heading: "Selling stems and licences",
        blocks: [
          {
            kind: "paragraph",
            text: "A stem or a licence lets someone reuse your song as well as your recording. So the song's owners must agree: every co-writer and the publisher, if there is one.",
          },
          {
            kind: "list",
            items: [
              "Tick Everyone who owns this song agrees to licences for reuse only if you own the whole song, or have the written agreement of every co-writer and publisher.",
              "Covers and recordings with samples use someone else's song. They can be played, but their stems and licences are not sold.",
              "For a remix, the songs it was made from need this agreement.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "When Resonate checks it",
            text: "Where the check is on, setting a price, listing a stem or selling to an assistant is refused until the track has its composition details and this agreement. The message says what to fix.",
          },
        ],
      },
      {
        id: "who-sees",
        heading: "Who sees what",
        blocks: [
          {
            kind: "paragraph",
            text: "Listeners see the writers' names and roles under Songwriting on the release page. Shares, societies, IPI numbers, the publisher and the work code are visible only to you, to people who manage the release with you, and to Resonate operators.",
          },
          {
            kind: "paragraph",
            text: "These details are part of your data download. If you delete your account, they are deleted too.",
          },
        ],
      },
      {
        id: "usage-report",
        heading: "Downloading the usage report (operators)",
        audience: "operator",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open Usage Report in the sidebar (operators and admins only).",
              "Choose the period and Download CSV. The file has one line per track played in that period, with its recording code, work code, writers, publisher and play counts.",
            ],
          },
          {
            kind: "paragraph",
            text: "Counted plays come from Resonate's own play records: a play counts after 30 seconds (or the whole of a shorter track), at most 10 times a day per listener and track, whatever the listener chose about analytics. Started and completed counts include only listeners who allowed product analytics. Each download is recorded in the admin audit log.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Upload", href: "/artist/upload", description: "Add composition details while uploading." },
      { label: "Usage Report", href: "/admin/usage-report", description: "Operators: download plays per track with composition details.", audience: "operator" },
    ],
    related: ["upload-music", "download-your-data"],
  },
  {
    slug: "artist-agreement",
    title: "Your artist agreement and consent choices",
    summary:
      "Read and accept the artist participation agreement, choose how your music may be used, and change your choices at any time.",
    category: "artists",
    audiences: ["artist"],
    status: "partial",
    keywords: ["agreement", "participation agreement", "terms", "accept", "consent", "choices", "remix consent", "collectibles", "stems for sale", "ai", "ai remix", "approval", "withdraw consent", "history", "agents", "ai agents", "focus session", "licensing", "ai training", "manager", "label", "artists I manage", "my own music"],
    sections: [
      {
        id: "accept",
        heading: "Accepting the agreement",
        blocks: [
          {
            kind: "paragraph",
            text: "Setting up a profile takes two short steps. First say whose music you upload, then add your name, with a picture, one line about you and a link if you like.",
          },
          {
            kind: "definitions",
            items: [
              { term: "My own music", description: "You are the artist. An upload suggests your artist name when the file does not name one, and you can change it there." },
              { term: "Artists I manage", description: "You are a manager or a label. Your name is for your account, and you choose the artist listeners see on each release." },
            ],
          },
          {
            kind: "paragraph",
            text: "Switch between the two in Settings → Artist. Music already uploaded doesn't change.",
          },
          {
            kind: "paragraph",
            text: "The second step is the artist participation agreement and four choices about how your music may be used. Read it, set your choices, tick that you accept and select Accept and continue. Resonate keeps the version you accepted and the date.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/artist-agreement.png`,
              alt: "Step 2 of artist setup: the participation agreement in a scrolling box, four choices with tick boxes (remixing, stems as collectibles, asking before AI-assisted remixes are shared, AI use of your music), a folded Agents and my music section that says what is on and off, an I accept box and an Accept and continue button.",
              caption: "Step 2 of setting up your artist profile.",
              width: 1440,
              height: 1400,
              source: LOCAL,
            },
          },
          {
            kind: "callout",
            tone: "note",
            title: "When the agreement changes",
            text: "If a new version of the agreement is published, you are asked to read and accept it again before your next upload. Your earlier acceptance stays on record.",
          },
        ],
      },
      {
        id: "choices",
        heading: "Your choices",
        blocks: [
          {
            kind: "definitions",
            items: [
              {
                term: "Let listeners remix my music in Remix Studio",
                description: "On by default. Remixes credit you and pay you your share. Turning it off stops new remixes and takes published remixes of your music down until you turn it back on.",
              },
              {
                term: "Offer my stems as collectibles",
                description: "Off until you decide. While it is off, Mint & List stays disabled on your release pages.",
              },
              {
                term: "Ask me before AI-assisted remixes of my music are shared",
                description: "On by default. Others can make a private draft, then ask you to approve it. You listen to that exact version and approve or decline it, with a note if you like. Only an approved version can be published, or exported when the creator's licence allows. A new version needs a new approval, and a declined one stays a private draft.",
              },
              {
                term: "Allow AI-assisted tools to use my music",
                description: "Off by default. Remix Studio is AI-assisted, so while this is off nobody else can start a remix of your music. Your own use of your music is never limited by your choices.",
              },
            ],
          },
          {
            kind: "paragraph",
            text: "Change any choice in Settings, Artist, Agreement and consent. A change applies to new uses from the moment you save it, and the change history there lists every change with its date.",
          },
        ],
      },
      {
        id: "agents",
        heading: "Agents and my music",
        blocks: [
          {
            kind: "paragraph",
            text: "AI agents, such as a listener's assistant or an agent helping someone make a video, can find music on Resonate. These choices decide what they may do with yours. During setup they are folded, with what is on and off in view; open the section to change them.",
          },
          {
            kind: "definitions",
            items: [
              {
                term: "Allow my music in assistant focus sessions",
                description: "On by default. A listener's assistant can include your tracks in a set they play on Resonate while working. Plays count once the listener confirms.",
              },
              {
                term: "Let creator agents find my music for licensing",
                description: "On by default, as requests only. An agent can find your music and send you a licensing request. Nothing is licensed until you accept.",
              },
              {
                term: "Let agents ask to use my music with AI or for training",
                description: "Off by default, which means never: no agent may use your music with AI tools or to train a model. On, an agent can only ask you first.",
              },
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Public rule",
            text: "Every agent on Resonate follows these choices. It is listed on the Rules our agents follow page.",
          },
          {
            kind: "paragraph",
            text: "When someone asks you to approve a remix, you get a notice. Open Remix approvals to listen to each version and answer. The creator is told your answer, and your approval is kept with the published remix.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Agreement and consent", href: "/settings", description: "Settings, Artist: your agreement, choices and history." },
      { label: "Remix approvals", href: "/artist/remix-approvals", description: "Remixes of your music that wait for your answer." },
      { label: "Rules our agents follow", href: "/agent-rules", description: "The public rules every agent on Resonate follows, including your choices." },
      { label: "Set up an artist profile", href: "/artist/onboarding", description: "Create your profile and accept the agreement." },
    ],
    related: ["upload-music", "remix-studio", "marketplace-sell", "artist-profile"],
  },
  {
    slug: "artist-profile",
    title: "Your artist page",
    summary:
      "Follow an artist, edit a profile you manage, or request access to a credited artist profile from Artist management.",
    category: "artists",
    audiences: ["listener", "artist", "operator"],
    status: "available",
    keywords: ["follow", "following", "unfollow", "artist", "profile", "page", "bio", "image", "avatar", "social", "links", "website", "edit", "AI suggestions", "MusicBrainz", "claim", "claim review", "evidence", "manager", "invite", "notification", "transfer", "recovery", "replace audio", "track audio", "audio replacement"],
    sections: [
      {
        id: "edit",
        heading: "Editing your profile",
        blocks: [
          {
            kind: "paragraph",
            text: "Open your artist page and, when you have access, you'll see an \"Edit profile\" button. Use it to upload a picture (it is cropped to a square), or paste a picture link, and to set a short bio, your website, and links to your social accounts (X, Instagram, TikTok, YouTube, SoundCloud). Other visitors see the page read-only.",
          },
          {
            kind: "callout",
            tone: "tip",
            title: "Use full web addresses",
            text: "Paste complete links (for example https://instagram.com/yourname). Anything that isn't a normal web address is rejected so your page stays safe to click.",
          },
        ],
      },
      {
        id: "follow",
        heading: "Following an artist",
        blocks: [
          {
            kind: "paragraph",
            text: "Choose Follow on an artist page, or beside the artist's name on a release page, to say you want to keep up with them. Choose Following to stop. You need to be connected to follow; if you are not, the button asks you to connect first. You cannot follow a profile you own or manage.",
          },
          {
            kind: "paragraph",
            text: "Following is private: no public follower list or count, no feed and no notifications yet. The artist never sees who follows them.",
          },
          {
            kind: "list",
            items: [
              "With usage measurement allowed, a follow can add to the anonymous totals artists see in Scene Scout city demand and first-week reception, shown only when enough different listeners are involved.",
              "City demand also needs a city you chose to share and a follow from one of the artist's releases. The app doesn't ask listeners for a city yet, so ordinary follows don't add to it.",
              "Without usage measurement, following still works and nothing is recorded for artists. Unfollowing removes you from the totals.",
            ],
          },
        ],
      },
      {
        id: "suggest",
        heading: "Suggesting profile information",
        blocks: [
          {
            kind: "paragraph",
            text: "While editing a profile you manage, Find suggestions looks up your artist in public music databases (MusicBrainz and Wikidata). Nothing is published until you choose Save changes.",
          },
          {
            kind: "steps",
            items: [
              "Pick the exact artist and choose Review suggestions. Artists with the same name can have separate profiles, so check the details and source link.",
              "Each field shows its source and confidence. The bio is marked AI draft: AI writes it from public facts.",
              "Edit any suggested text and select only the fields you want. Replacing a field that has a value asks you to confirm.",
              "Choose Add … to form. Added fields are marked Suggested until you edit them; if you change a suggestion afterwards, add it again before saving.",
            ],
          },
          {
            kind: "list",
            items: [
              "Closing the panel before adding changes nothing. Canceling the editor discards staged changes.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/artist-enrichment.png`,
              alt: "Profile suggestions panel on the review step, showing the selected artist and a selected AI-drafted bio with its source.",
              caption: "Check the selected artist, each source, and the fields you select before adding them to the form.",
              width: 1440,
              height: 1200,
              source: LOCAL,
            },
          },
          {
            kind: "callout",
            tone: "tip",
            title: "Check sources before saving",
            text: "Suggestions can be incomplete or mistaken. Open the linked sources and check the artist identity, links, and any image-use details. If no result matches, choose \"None of these match\" and keep editing by hand, or search again. A temporary source or AI error will not change your existing profile.",
          },
        ],
      },
      {
        id: "claim",
        heading: "Claiming a credited artist page",
        blocks: [
          {
            kind: "steps",
            items: [
              "Sign in, open Artist management and search for the credited artist.",
              "Select the exact profile and check its releases, especially when artists share a name.",
              "Submit evidence that you represent the artist, such as a distributor or label reference, a rights document, or an official account linking to the page.",
            ],
          },
          {
            kind: "list",
            items: [
              "An operator reviews each request. A matching name, release credit or upload doesn't grant access.",
              "Artist management shows each request as pending, approved, rejected or revoked. After a rejection or revocation, you can submit new evidence if the profile still accepts requests.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/artist-claim-request.png`,
              alt: "Artist management page with a credited-profile search, selected catalog, and evidence request step.",
              caption: "Choose the exact credited profile and review its catalog before requesting access.",
              width: 1440,
              height: 1100,
              source: LOCAL,
            },
          },
          {
            kind: "paragraph",
            text: "An approved claim lets you edit the public page. It does not transfer release management, rights, payouts, or private analytics from another account.",
          },
        ],
      },
      {
        id: "management",
        heading: "Sharing management access",
        blocks: [
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/artist-management.png`,
              alt: "Artist management page showing release permissions, including replacing track audio, and controls to reduce a manager's access.",
              caption: "Choose the permissions a release manager needs, including track audio replacement for eligible releases.",
              width: 1440,
              height: 1900,
              source: LOCAL,
            },
          },
          {
            kind: "paragraph",
            text: "Open Artist management from Your catalog to invite a registered account to help with one profile or release. Choose the permissions they need and an optional expiry date.",
          },
          {
            kind: "list",
            items: [
              "They get no access until they accept.",
              "You can remove permissions, shorten access or revoke it. Reducing access ends other pending invitations for that manager and resource.",
              "To add permissions or extend access, send a new invitation for them to accept.",
            ],
          },
          {
            kind: "paragraph",
            text: "When someone invites you to manage a profile or release, the notification bell shows the pending invitation while you are signed in. Open it to review the exact access and accept or decline on Artist management. The alert disappears after the invitation is resolved or expires.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/artist-management-invitation.png`,
              alt: "Notification bell showing a pending artist management invitation and a link to review it.",
              caption: "A pending invitation stays in notifications until you respond or it expires.",
              width: 1440,
              height: 900,
              source: LOCAL,
            },
          },
          { kind: "subheading", text: "Replacing track audio" },
          {
            kind: "paragraph",
            text: "On a ready, unpublished release, the owner or a manager with Replace track audio permission can choose a new audio file for a track, unless a current stem has already been minted.",
          },
          {
            kind: "list",
            items: [
              "Formats: MP3, WAV, FLAC, AIFF (.aif or .aiff), M4A, AAC and OGG, up to 100 MiB.",
              "The existing audio keeps playing while the replacement is processed, and stays active if it fails.",
              "Earlier stems stay available to purchases and remix projects that already use them.",
            ],
          },
          { kind: "subheading", text: "Handing over management" },
          {
            kind: "paragraph",
            text: "Send a transfer invitation for a profile, a selected release, or all releases you manage. Your access ends only when the recipient accepts.",
          },
          {
            kind: "list",
            items: [
              "Existing manager invitations for those resources end too, so the new owner chooses whom to invite.",
              "Profile and release management transfer separately. Credits, rights and payouts never move with a transfer.",
            ],
          },
          {
            kind: "paragraph",
            text: "Transfer accepted by mistake? In Artist management, request recovery with evidence for an operator to review. The request alone doesn't restore access; its status shows there.",
          },
          {
            kind: "list",
            items: [
              "Recovery is possible only while the recipient still manages every resource in that transfer and no later accepted transfer involved them.",
              "Credits, rights and payouts don't change.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/artist-management-recovery.png`,
              alt: "Artist management page showing an accepted release transfer and the evidence form for requesting operator review.",
              caption: "Request an operator review of an eligible accepted transfer; access does not change when you submit.",
              width: 1440,
              height: 1050,
              source: LOCAL,
            },
          },
        ],
      },
      {
        id: "links",
        heading: "Your name links to your page",
        blocks: [
          {
            kind: "paragraph",
            text: "When a release credit identifies your page clearly, its artist link opens that page. Credits that still need identity review open a catalog page for the credited name instead.",
          },
        ],
      },
      {
        id: "review-artist-claims",
        heading: "Reviewing an artist profile claim",
        audience: "operator",
        blocks: [
          {
            kind: "paragraph",
            text: "Operators and administrators open Artist Claims from the admin navigation. Check the exact artist page and releases, the requester and the private evidence, then record a review note and approve or reject. Both ask you to confirm.",
          },
          {
            kind: "list",
            items: [
              "Nobody decides their own claim, even an admin: a different operator must review it.",
              "Approval grants public-profile editing only, not release management, rights, payouts or private analytics.",
              "When several pending claims target the same profile, the queue flags it: approving one rejects the others.",
              "Transfer Recovery is a separate queue.",
            ],
          },
        ],
      },
      {
        id: "review-management-recovery",
        heading: "Reviewing a transfer recovery request",
        audience: "operator",
        blocks: [
          {
            kind: "paragraph",
            text: "Operators and administrators open Management transfer recovery from the admin navigation. Compare the evidence with the accepted transfer and listed profiles or releases, then record a review note and approve or reject.",
          },
          {
            kind: "list",
            items: [
              "Approval restores management to the original sender only if the recipient still manages every listed resource and no later accepted transfer involved one. It ends existing manager grants and pending transfers for them.",
              "A rejection leaves management as it is.",
              "Each request lists what approval changes. Both decisions ask you to confirm, then approve with your passkey (or wallet), and go in the audit log.",
            ],
          },
        ],
      },
    ],
    appLinks: [
      { label: "Your catalog", href: "/artist/catalog", description: "Open your releases; your artist page is linked from your name." },
      { label: "Artist management", href: "/artist/management", description: "Review invitations, delegate access, or transfer management." },
      { label: "Artist claim reviews", href: "/admin/artist-claims", description: "Review pending public-profile claims (operators and administrators).", audience: "operator" },
      { label: "Recovery reviews", href: "/admin/management-recovery", description: "Review accepted transfer recovery requests (operators and administrators).", audience: "operator" },
    ],
    related: ["upload-music", "artist-analytics", "getting-started"],
  },
  {
    slug: "artist-analytics",
    title: "Artist analytics & your action cockpit",
    summary:
      "See plays, gross sales, what you actually received, and protection activity in one dashboard — with a cockpit of suggested next actions tailored to your catalog.",
    category: "artists",
    audiences: ["artist"],
    status: "partial",
    keywords: ["what listeners asked the dj for", "dj requests", "nothing fits", "listener requests", "analytics", "dashboard", "plays", "payouts", "gross sales", "net received", "entitled net", "x402", "pending", "platform fee", "royalty", "sales", "revenue", "stats", "metrics", "action cockpit", "staking", "Scene Scout", "city demand", "release", "unmet demand", "missing stems", "licenses", "first listeners", "discovery", "reception", "shows", "who would come", "show interest"],
    sections: [
      {
        id: "dashboard",
        heading: "Your dashboard",
        blocks: [
          {
            kind: "list",
            items: [
              "Plays over time, shown as a trend you can scan at a glance.",
              "Gross sales: settled stablecoin sales of your music before the platform fee and royalty splits. This is not the amount you received. Sales paid in a native token are counted, but not converted to US dollars.",
              "Net received: what reached your own addresses from marketplace sales, shown beside gross sales. See the next section for what it counts.",
              "Content-protection activity and your staking history.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/artist-analytics.png`,
              alt: "The Artist Analytics page showing recommended next actions, Scene Scout, seven plays in the last 30 days, $6.00 of gross sales settled in USDC before the platform fee and royalty splits, Groove Track as the top track, one protected release, a plays-over-time chart, play sources, and a track performance table.",
              caption: "Artist Analytics: next actions, plays, gross sales (before fees and splits), play sources, and per-track performance in one view.",
              width: 1440,
              height: 1700,
              source: LOCAL,
            },
          },
        ],
      },
      {
        id: "net-received",
        heading: "Net received and pending sales",
        blocks: [
          {
            kind: "paragraph",
            text: "Gross sales is the price buyers paid. Net received is what reached your own addresses: the price minus the platform fee and any share paid to someone else. A royalty paid to another creator isn't counted as yours.",
          },
          {
            kind: "table",
            columns: ["Sale", "Your net"],
            rows: [
              ["You sell your own stem", "The price minus the platform fee; the royalty comes back to you."],
              ["A collector resold your stem (older listings only)", "The royalty only; the collector kept the rest."],
            ],
          },
          {
            kind: "paragraph",
            text: "The Marketplace sales table shows each recent sale with its gross, the platform fee and your net.",
          },
          {
            kind: "list",
            items: [
              "Pending means the royalty split isn't confirmed yet, so its net is unknown. It isn't counted, and isn't shown as zero or the full price.",
              "It updates once the split is confirmed. A sale from before this view existed may stay Pending.",
            ],
          },
          {
            kind: "paragraph",
            text: "Net received covers marketplace sales only. A sale paid in a native token is shown in that token, not converted to US dollars. This is reporting only; it does not change any fee or split, and artists keep at least 85% of each transaction.",
          },
          { kind: "subheading", text: "x402 sales" },
          {
            kind: "paragraph",
            text: "Sales paid through x402 (a stem download bought by an agent or tool, or a collectible moment) count in Gross sales but are paid to Resonate, not your addresses, so they are never counted as received.",
          },
          {
            kind: "list",
            items: [
              "An Entitled net card and an x402 sales table show what each sale entitles you to: the price minus the platform fee quoted at sale, labelled Entitled, owed to you.",
              "That is what you are owed, not money that arrived, and it's never added to Net received. Resonate doesn't record each payout yet, so there's no received figure.",
              "A sale from before the quote was recorded reads Not recorded: not counted, and not shown as zero or the full price.",
            ],
          },
        ],
      },
      {
        id: "cockpit",
        heading: "The action cockpit",
        blocks: [
          {
            kind: "paragraph",
            text: "Alongside the numbers, the dashboard suggests concrete next steps — for example promoting a top track, listing marketplace-ready stems, activating a community room, reviewing city demand for a show, posting a campaign update, or answering remixes waiting for your approval. Each card links straight to where you'd act.",
          },
        ],
      },
      {
        id: "scene-scout",
        heading: "Scene Scout: where a release connects",
        blocks: [
          {
            kind: "paragraph",
            text: "Scene Scout suggests cities where enough listeners connect with a release over 7 or 28 days. A listen connects when someone plays 90% of a track, then replays or saves it within seven days.",
          },
          {
            kind: "list",
            items: [
              "Cards use shared totals, never individual listeners or their locations.",
              "Too small an audience shows Not enough listening yet.",
            ],
          },
          {
            kind: "paragraph",
            text: "Draft a show opens a campaign with the city and release filled in; review and edit before saving. A suggestion doesn't create or publish a campaign, or predict income.",
          },
          {
            kind: "list",
            items: [
              "A saved draft keeps the release link while the selected artist is credited on it. Choosing an artist who isn't credited removes it.",
            ],
          },
          {
            kind: "table",
            columns: ["Counts as city demand", "Only when"],
            rows: [
              ["A follow", "The listener allowed usage measurement, shared a city and still follows you. Never shown as a public follower count. The app doesn't ask followers for a city yet, so ordinary follows don't count."],
              ["A pledge", "Payment is confirmed, it is linked to a release, and the backer shared a city with usage measurement on. The pledge card's optional Your city field; left blank, it adds no demand."],
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/scene-scout-city.png`,
              alt: "An artist action card suggesting a show in Paris for First Light, with aggregate release demand and a Draft a show link.",
              caption: "Scene Scout suggests an action you can review and edit.",
              width: 1440,
              height: 900,
              source: LOCAL,
            },
          },
        ],
      },
      {
        id: "dj-requests",
        heading: "What listeners asked the DJ for",
        blocks: [
          {
            kind: "paragraph",
            text: "Scene Scout also shows what listeners ask the AI DJ for across the whole catalog, so you see what people want that the catalog doesn't have yet. Each steer or request counts as a combination of fixed choices: genre family, mood, energy, tempo (slow, mid, fast) and vocals.",
          },
          {
            kind: "list",
            items: [
              "Each combination shows how many listeners asked and how often nothing fit.",
              "Nothing a listener typed is kept or shown, only those choices.",
              "A combination shows only when at least three different listeners asked in the last 28 days, counting only those who allowed usage measurement. Until then: Not enough requests yet.",
            ],
          },
        ],
      },
      {
        id: "unmet-demand",
        heading: "Scene Scout: searched but missing",
        blocks: [
          {
            kind: "paragraph",
            text: "When enough people ask for matching catalog supply and come up short, Scene Scout can suggest a missing stem or license to review. The cards show shared request totals, never who asked or their original words. A small audience shows Not enough request demand yet. A request gap is not a promise of sales.",
          },
          {
            kind: "paragraph",
            text: "Choose Publish this stem or List this license to open the relevant track in your release. Prepare missing stems if needed, then review the existing rights checks, terms and confirmation steps. The suggestion does not publish anything for you. Other supply gaps open your catalog for review.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/scene-scout-demand.png`,
              alt: "An artist action card showing aggregate unmet vocals-stem demand for First Light and a Publish this stem link.",
              caption: "Review a catalog gap before preparing supply or confirming a listing.",
              width: 1440,
              height: 900,
              source: LOCAL,
            },
          },
        ],
      },
      {
        id: "first-listeners",
        heading: "Scene Scout: your first listeners",
        blocks: [
          {
            kind: "paragraph",
            text: "A fresh playable release by a verified human artist can reach listeners whose taste fits it through their existing discovery picks. Listener preferences, hidden artists, diversity and exposure limits still apply. Fully AI-generated releases cannot use this discovery slot, and the artist cannot buy it.",
          },
          {
            kind: "paragraph",
            text: "After seven catalog days, a reception card can show how many discovery listeners heard the release, played 90% of it or saved it. A placement alone isn't a play. Choose Review release to decide your next step.",
          },
          {
            kind: "list",
            items: [
              "Counts need enough consenting listeners. A small sample says Not enough discovery listening yet; suppressed save, follow or full-play totals say not enough data.",
              "A follow counts when a listener who heard the release after its placement followed you and still follows.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/scene-scout-reception.png`,
              alt: "An artist first-week reception card for First Light with aggregate heard, full-play and save counts and a Review release link.",
              caption: "First-week reception counts actual listening after discovery placement.",
              width: 1440,
              height: 900,
              source: LOCAL,
            },
          },
        ],
      },
    ],
    appLinks: [
      { label: "Artist analytics", href: "/artist/analytics", description: "Plays, gross sales, protection, and suggested actions." },
    ],
    related: ["marketplace-sell", "upload-music", "shows-run", "withdraw-a-release", "community"],
  },
  {
    slug: "withdraw-a-release",
    title: "Take a release out of streaming (and put it back)",
    summary:
      "Stop new listeners streaming a release, without taking anything away from people who bought it — and restore it whenever you are ready.",
    category: "artists",
    audiences: ["artist", "listener"],
    status: "available",
    keywords: [
      "withdraw",
      "unpublish",
      "take down",
      "remove from streaming",
      "pull a release",
      "restore",
      "republish",
      "put it back",
      "unavailable",
      "greyed out",
      "no longer available",
    ],
    sections: [
      {
        id: "what-it-does",
        heading: "What withdrawing does",
        blocks: [
          {
            kind: "paragraph",
            text: "Sometimes you need a release to stop streaming — a mix you are no longer happy with, a sample you are clearing, a decision you want to take back for a while. Withdrawing does that without erasing anything.",
          },
          {
            kind: "list",
            items: [
              "Nobody new can stream the release on Resonate from the moment you withdraw it.",
              "People who bought it keep it. A purchase is theirs, and withdrawing does not reach it.",
              "It stays where listeners saved it — in their libraries and playlists — shown as unavailable, so it does not vanish on them without a word.",
              "Nothing is deleted, and you can put it back at any time.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "This is a pause, not a deletion",
            text: "Withdrawing is meant to be used and undone. To remove a release for good, delete it from its release page instead.",
          },
          {
            kind: "list",
            items: [
              "Deleting is refused while others depend on the release: published remixes built on it, Punchline drops or paid downloads. The message says which; withdraw it instead.",
              "Unpublished remix drafts don't stop you: they are removed with the release, and their creators are told.",
            ],
          },
        ],
      },
      {
        id: "how-to",
        heading: "Withdraw a release",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open your catalogue and find the release in the Releases list.",
              "Select Withdraw from streaming in the Streaming column.",
              "Read what the confirmation tells you, then confirm. The catalogue marks the release as withdrawn, with the date.",
            ],
          },
        ],
      },
      {
        id: "restore",
        heading: "Putting it back",
        blocks: [
          {
            kind: "paragraph",
            text: "A withdrawn release shows Restore to streaming in the same place. One action, no warnings: the release starts streaming again, and every library and playlist that kept it lights back up.",
          },
        ],
      },
      {
        id: "greyed-out",
        heading: "If something in your library is greyed out",
        blocks: [
          {
            kind: "paragraph",
            text: "If a track you saved shows as unavailable, the artist has usually withdrawn it from streaming. We leave it in your library and in your playlists, greyed out and labelled, rather than quietly removing it — you saved it for a reason, and you deserve to know what happened to it.",
          },
          {
            kind: "list",
            items: [
              "It cannot be played and it is skipped when you play the playlist it sits in.",
              "It may come back: withdrawing is reversible, and if the artist restores it, it simply starts working again.",
              "Anything you bought is unaffected. Your purchases stay playable whatever happens to streaming.",
            ],
          },
        ],
      },
    ],
    appLinks: [
      { label: "Your catalogue", href: "/artist/catalog", description: "Withdraw or restore any of your releases." },
      { label: "Your library", href: "/library", description: "Where a withdrawn track shows as unavailable." },
    ],
    related: ["upload-music", "library-playlists", "marketplace-buy"],
  },
  {
    slug: "punchline-drops",
    surfaces: ["paidCollects"],
    title: "Drops: turn your track's best moments into collectibles",
    summary:
      "Pick the hook, the punchline, the line everyone quotes — and release it as a small set of collectible moments fans can own, free or paid.",
    category: "artists",
    audiences: ["artist", "listener"],
    status: "partial",
    keywords: ["punchline", "drops", "browse", "gallery", "genre", "sold out", "availability", "collectible", "moments", "vocal", "clip", "hook", "full mix", "stem", "source", "crescendo", "solo", "kind", "drums", "guitar", "piano", "instrumental", "edition", "limited", "publish", "collect", "own", "free", "paid", "price", "usdc", "share", "share drop", "share edition"],
    sections: [
      {
        id: "what",
        heading: "What a Drop is",
        blocks: [
          {
            kind: "paragraph",
            text: "A Drop is a small collection of moments cut from your track: short clips of a few seconds, each with a title, the lyric, optional artwork, a limited edition size and a price you choose, including free.",
          },
          {
            kind: "list",
            items: [
              "The first kind is the Punchline drop: the hook, the line fans scream back at you.",
              "Cut a moment from your vocals (the default), another stem such as drums, bass, guitar or piano, or the full mix, so instrumental tracks can have drops too.",
              "Each moment's card names its kind: Punchline, Crescendo, Hook or Solo.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Available on rights-clean tracks",
            text: "Drops are only available on published tracks you own with processed audio (a stem or the full mix) and a clean rights status. If a track isn't eligible, the panel tells you exactly why, and names the missing source.",
          },
        ],
      },
      {
        id: "create",
        heading: "Creating a drop",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open one of your releases — as the owner you'll see a Drops panel below your tracks.",
              "Pick a track, then create a drop (or resume the draft you started earlier).",
              "Choose the source of the moment: Vocals, another stem, or Full mix. A full-mix moment can be at most 10 seconds long, a stem moment at most 15 seconds, because the full mix carries more of the recording.",
              "Pick the kind of moment: Punchline, Crescendo, Hook or Solo. It starts from your release genre (rap is Punchline, orchestral is Crescendo, rock and jazz are Solo, anything else is Hook) and only changes how the card names the moment.",
              "Select the moment on the timeline by dragging the start and end handles, and hit Preview to hear exactly what fans will get.",
              "Add the title, the lyric line, optional artwork and the edition size. The live card shows exactly how the collectible will look.",
              "Choose who can claim it and its price. A moment is free unless you price it, from $3.00 to $9.99. A free moment can be kept for fans who listened to the track, listened to the whole release, or backed one of your Shows.",
              "Add more moments if you like (they can become a set), and optionally add a Set bonus — an extra vocal clip and a note that only fans who collect the whole set will unlock.",
              "Hit Publish when everything looks right.",
            ],
          },
          {
            kind: "paragraph",
            text: "Publishing shows you a review of everything in the drop, then cuts the audio clips and makes the drop public. Published drops can't be edited, so give the preview a real listen first.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Who holds your moments",
            text: "A published drop shows how many fans hold each moment and whether they claimed it free or bought it. You see a fan's name only when they show their collection on a public profile. Everyone else is counted, not named.",
          },
        ],
      },
      {
        id: "rights",
        heading: "What buyers actually get",
        blocks: [
          {
            kind: "callout",
            tone: "warning",
            title: "Personal collectible only",
            text: "Every moment is sold as a personal collectible: fans can play it and show it off on their profile. It carries no commercial-use, remix, or sampling rights, and never transfers your copyright or master ownership. The same promise is shown to you at publish time and to fans on every card.",
          },
        ],
      },
      {
        id: "collecting",
        heading: "Collecting moments (for fans)",
        blocks: [
          {
            kind: "paragraph",
            text: "On a release with a published drop, a Collect moments section shows lyric-first cards you can play, with editions left. Sign in and tap Collect: the edition number is yours.",
          },
          {
            kind: "list",
            items: [
              "Free moments are claimed instantly.",
              "Priced moments show their price in dollars; pay from your Resonate wallet with your passkey, and the edition is granted when payment clears.",
              "One edition per moment per fan. When they're gone, they're gone.",
              "A moment you own opens that artist's holder room, and any benefit the artist reserves for moment collectors. A paid edition still inside its 14-day wait opens them once it is delivered.",
              "Cards mask a small set of socially weighted words with asterisks. The audio and the artist's original text are untouched.",
            ],
          },
          { kind: "subheading", text: "Browse all Drops" },
          {
            kind: "paragraph",
            text: "Open Drops in the sidebar for the full gallery, ranked by collecting momentum: recent collects and nearly-gone editions rise. Home also has a smaller Drops shelf.",
          },
          {
            kind: "list",
            items: [
              "Filter chips narrow it by kind, genre, or free and paid. Include sold out shows completed editions. Clear filters resets.",
              "Filters and page stay in the web address, so you can share the view.",
              "The play button previews a Drop; the rest of the card opens its collect section.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/drops.png`,
              alt: "The Drops collection gallery with kind, genre, price, and availability filter chips above the collectible moment cards.",
              caption: "Browse collectible moments by kind, genre, price, and availability.",
              width: 1440,
              height: 900,
              source: LOCAL_PUBLIC,
            },
          },
          {
            kind: "paragraph",
            text: "Turn on Show owned items in your community profile settings to show your newest moments on your public listener profile, never your wallet or what you paid.",
          },
        ],
      },
      {
        id: "sharing-moments",
        heading: "Sharing moments",
        blocks: [
          {
            kind: "table",
            columns: ["Button", "Where"],
            rows: [
              ["Share edition №…", "Next to a new edition, right after you collect."],
              ["Share", "On every moment you own, in the Moments tab of your Library."],
              ["Share this drop / Share this moment", "On each drop and each moment's page, before you collect."],
            ],
          },
          {
            kind: "list",
            items: [
              "Share opens your device's share sheet (or copies the link); X opens a ready-to-post message you can edit or skip.",
              "An owned-edition message quotes the lyric and your edition number. A paid one says the artist keeps at least 85%; a free claim never does.",
              "A drop or moment message invites friends and says plainly whether editions are free or what they cost. It never calls moments an investment or something that earns money.",
              "The link shows a preview card with the lyric, artist and editions left. Your name appears only if your community profile and collection are public.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Priced moments (paid collecting)",
            text: "Most moments are free. An artist can price one from $3.00 to $9.99 per edition. You pay from your Resonate wallet in a digital dollar (USDC), and the artist keeps at least 85% of every sale.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Moments you earn",
            text: "An artist can reserve a free moment for fans who listened to the track, listened to the whole release, or backed one of their Shows. The moment says how to earn it. One listen is enough: playing a track again earns nothing more.",
          },
          {
            kind: "list",
            items: [
              "Only you can redeem your payment, so paying from a separate payment wallet needs one extra passkey prompt.",
              "If payment clears but the edition just sold out or you already own it, no edition is granted and support will refund you.",
            ],
          },
        ],
      },
      {
        id: "next",
        heading: "What's coming next",
        blocks: [
          {
            kind: "paragraph",
            text: "Everything you collect lives in your Library under the Moments tab — grouped by drop, with your edition number and your progress toward each set. Complete a whole set and the artist's bonus unlocks instantly: a hidden extra clip and a personal note, shown right on the release page and in your Library.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Browse Drops", href: "/drops", description: "Explore available and sold-out collectible moments." },
      { label: "Your catalog", href: "/artist/catalog", description: "Open a release to find its Punchline Drops panel." },
      { label: "Your moments", href: "/library?tab=moments", description: "The Punchline moments you have collected." },
    ],
    related: ["immediate-delivery-and-withdrawal", "upload-music", "artist-profile", "marketplace-sell", "library-playlists"],
  },
  {
    slug: "rights-protection",
    title: "Rights & content protection",
    summary:
      "How Resonate protects authenticity: verification tiers, staking to back your work, trust signals listeners can see, and trusted-source onboarding.",
    category: "trust",
    audiences: ["artist", "operator"],
    status: "partial",
    keywords: ["rights", "content protection", "attestation", "stake", "staking", "trust tier", "escrow", "verification", "trusted source", "distributor", "proof of control"],
    sections: [
      {
        id: "verification",
        heading: "Verification tiers",
        blocks: [
          {
            kind: "paragraph",
            text: "These signals answer different questions and are not interchangeable. Account trust can make a publishing route smoother, but every release keeps its own rights state.",
          },
          {
            kind: "paragraph",
            text: "On a release page, listeners read one plain line about the rights and open See every detail for the signals below. You see them all at once on your own releases.",
          },
          {
            kind: "definitions",
            items: [
              {
                term: "Account trust",
                description: "Independent Account Trust, Trusted Creator, and Trusted Source Account describe the account route and its controls. They do not clear rights for a particular release.",
              },
              {
                term: "Human/personhood",
                description: "Human Verified means the wallet passed a personhood or anti-sybil check. It does not prove music ownership or publishing authority.",
              },
              {
                term: "Provenance",
                description: "Self-Attested On-Chain records the creator wallet's statement about a release. Fingerprint Cleared means configured checks found no conflicting match. Neither is independent rights approval.",
              },
              {
                term: "Economic trust",
                description: "Verified Economic Tier and stake/escrow signals describe economic controls and account history. They do not prove release rights.",
              },
              {
                term: "Release-scoped rights review",
                description: "Rights Verified is reserved for a release whose submitted evidence was reviewed and supports likely recording ownership or publishing authority. Other release states can be under review, approved with limits, denied, or disputed.",
              },
            ],
          },
          {
            kind: "paragraph",
            text: "Marketplace listing and payout eligibility use release-scoped rights and policy gates. A human check, self-attestation, account tier, or technical provenance signal cannot substitute for that review.",
          },
        ],
      },
      {
        id: "staking",
        heading: "Staking & trust signals",
        blocks: [
          {
            kind: "paragraph",
            text: "Artists can lock a stake to stand behind a release's authenticity. That stake powers the public trust signals shown on release and stem pages, and it can be at risk if a valid claim proves the content was misattributed.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Escrow periods",
            text: "New activity may pass through a short escrow window that gives the community time to flag a problem before everything settles. When a stake's escrow ends you claim it back yourself from My Stakes in the Wallet; an open dispute holds it, for at most 180 days past the escrow.",
          },
        ],
      },
      {
        id: "trusted-source",
        heading: "Trusted sources & distributors",
        blocks: [
          {
            kind: "paragraph",
            text: "Labels and distributors can request trusted-source status to onboard artists at scale. Requests are reviewed by operators, and approvals or revocations update the relevant accounts' publishing rights.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Your wallet", href: "/wallet", description: "See and manage your stakes." },
      { label: "Disputes", href: "/disputes", description: "Where authenticity claims are handled." },
    ],
    related: ["upload-music", "disputes", "smart-wallet"],
  },
];
