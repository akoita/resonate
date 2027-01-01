import type { HelpArticle } from "../types";
import { SHOT, AUDIO, LOCAL } from "./shared";

/** Create and remix. */
export const createArticles: HelpArticle[] = [
  // ─────────────────────────── Create & remix ─────────────────────────────
  {
    slug: "create-ai-music",
    surfaces: ["aiGeneration"],
    title: "Create music with AI",
    summary:
      "Generate original tracks from a text prompt to keep, play and share. Open to listeners and artists, with every track labelled AI-generated.",
    category: "create",
    audiences: ["listener", "artist"],
    keywords: ["create", "generate", "ai music", "lyria", "live session", "live music", "realtime", "prompt", "text to music", "publish", "generation", "credits", "usage", "billing", "plan", "artist pro", "subscription", "subscribe", "manage billing", "payment failed", "stripe", "cancel subscription", "close account", "suspended billing", "buy credits", "credit pack", "top up", "vat", "euro", "eur", "currency", "tax", "billing address", "prices", "receipt", "refund", "allowance", "monthly allowance", "sell ai music", "ai music payouts", "monetize ai", "not for sale", "fully ai-generated", "listener", "18", "adult", "age"],
    sections: [
      {
        id: "generate",
        heading: "Generating a track",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open Create with AI in the sidebar and sign in if needed. You don't need an artist profile.",
              "The first time, confirm that you are 18 or older. You are asked once.",
              "Describe the music you want — genre, mood, instruments, tempo — and check the live credit quote.",
              "Pick a duration (30s up to 5 min) and any optional style presets.",
              "Generate, inspect the timestamped song plan, pick a section to refine if needed, or replay saved versions in Version History at $0.00.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/create.png`,
              alt: "The 'Create with AI' page with a prompt text area describing a track, duration options (30s to 5 min), style presets, and explicit cost quote.",
              caption: "Create with Lyria 4: check your quote, plan structure, generate, and refine versions.",
              width: 1440,
              height: 900,
              source: LOCAL,
            },
          },
          {
            kind: "callout",
            tone: "note",
            title: "Generating uses credits",
            text: "AI generation runs on prepaid credits; longer tracks cost more. Refined-away or failed generations are not charged.",
          },
          {
            kind: "list",
            items: [
              "The Credits meter above Generate shows roughly how much you have left, in minutes and tracks, and updates after each track.",
              "New accounts start with a small free allowance. Once it runs out, generation is blocked with a message.",
              "Then buy a credit pack in Usage & Billing where available, or ask an operator for a credit grant.",
              "Settings → Usage & Billing shows your balance, usage limits and what each kind of AI action cost you.",
            ],
          },
          {
            kind: "callout",
            tone: "tip",
            title: "Out of credits? Ask an operator",
            text: "When generation is blocked for low credits, the message includes a Request credits from an operator button. Tap it to notify an operator, who can top up your balance — you'll get a confirmation that they've been notified, and a notification when the credits are added.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "For operators: processing credit requests",
            text: "Each request sends operators and admins a notification that opens Credit Requests. Pending shows each requester's note and balance. Grant $1, $5, $10 or a custom amount with an optional reason, or dismiss with a note.",
          },
          {
            kind: "list",
            items: [
              "Every grant asks you to confirm, then for your passkey (or wallet), because adding credits can't easily be undone.",
              "It is recorded in the credit ledger and the audit log, and notifies the requester.",
              "A request is resolved once, and never by the person who made it. The Resolved tab keeps the history.",
            ],
          },
        ],
      },
      {
        id: "generated-music-never-paid",
        heading: "Generated music is for fun, not for sale",
        blocks: [
          {
            kind: "table",
            columns: ["With a generated track you can", "You can't"],
            rows: [
              ["Keep it, play it and share it", "Sell it, mint it or list it in the marketplace"],
              ["Publish it with its AI-generated label", "License it for a fee, or earn from plays"],
            ],
          },
          {
            kind: "list",
            items: [
              "Credits pay for the tool, like studio time. No one is paid for the music it makes, and Resonate takes no cut of it.",
              "AI-assisted work still earns: a human recording or a remix of licensed stems where AI helped with a part.",
              "Artists can still sell licences of their own songs to people who remix them, with or without AI.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Why",
            text: "Resonate puts human artists first. Music made from a prompt shouldn't compete with them for money or attention.",
          },
        ],
      },
      {
        id: "usage-and-billing",
        heading: "Usage & Billing: credits and limits",
        blocks: [
          {
            kind: "paragraph",
            text: "Open Settings and choose Usage & Billing to see everything AI generation uses, in one place. It keeps two different things apart so you always know what to do next.",
          },
          {
            kind: "list",
            items: [
              "Credits are your prepaid balance. Each AI action spends some of it, and the page shows the price per 30 seconds of audio for each kind of action.",
              "Usage limits are fair-use quotas, such as generations per hour, shown as a percentage left with the reset time.",
              "Reaching a limit means waiting for the reset. It isn't a credit problem, and more credits won't change it.",
              "Spend by action shows what each kind of action cost you over the last 30 days, minus refunds for runs that failed. AI part takes in Remix Studio have their own line, separate from AI remix drafts.",
              "Plan shows Free, Pro when you subscribe to Artist Pro, or Pro (granted) with its last day when Resonate gave you Pro, for example as a founding artist.",
              "Pro tools are free for everyone for now, so a subscription or grant doesn't change what you can do yet.",
              "With an Artist Pro subscription, a Pro allowance line sits under your credits, for example \"$2.40 of $3.00 Pro allowance left · resets Nov 19\". It is the monthly generation allowance that comes with each paid month.",
            ],
          },
          {
            kind: "callout",
            tone: "tip",
            title: "Which is spent first",
            text: "Every AI action spends your Pro allowance first, then your credits; one action can use a bit of both. A failed run is refunded to where it came from.",
          },
          {
            kind: "list",
            items: [
              "The allowance isn't carried over: what's left at month end expires, and the next paid month brings a new one. A yearly plan gets it month by month.",
              "It has no cash value and is never paid out or refunded in money.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "How you get credits",
            text: "Buy a credit pack under your balance (see Buying credits below). New accounts may start with a free allowance, and an operator can grant more: use Request credits when you run low. Failed generations are refunded automatically.",
          },
          {
            kind: "list",
            items: [
              "Automatic top-ups are not available yet.",
              "The same credit and limit meters appear where you generate: on Create, and next to Generate in Remix Studio.",
            ],
          },
        ],
      },
      {
        id: "buy-credits",
        heading: "Buying credits",
        blocks: [
          {
            kind: "paragraph",
            text: "In Settings → Usage & Billing, the Credits section offers packs of $5, $10 and $25, or €5, €10 and €25 with VAT included for an EU billing address. Each pack adds its price in dollars of generation credits, whatever currency you pay in.",
          },
          {
            kind: "list",
            items: [
              "You pay on Stripe's secure checkout, which shows the exact amount first. Resonate never sees your card.",
              "Bought credits don't expire.",
            ],
          },
          {
            kind: "steps",
            items: [
              "Confirm a contact email first, in Settings, Email. Your receipts are sent there.",
              "Pick a pack. The $10 pack is selected to start with; choose another if you like.",
              "Choose Buy, then how the credits are delivered (see the table below). Nothing is selected for you, and your choice is recorded before you pay.",
              "Choose Continue to secure checkout and pay on Stripe. You come back to Usage & Billing, which shows your new balance once Stripe confirms the payment, and you get a confirmation in your notices with a receipt reference.",
            ],
          },
          {
            kind: "table",
            columns: ["Delivery", "What happens"],
            rows: [
              ["Deliver now", "Credits are added once payment is confirmed. Tick the box to say you give up your right to withdraw for the credits you use."],
              ["Wait 14 days", "Keeps your right to withdraw. Credits are held and added automatically when the 14 days end."],
            ],
          },
          {
            kind: "list",
            items: [
              "Held credits are listed with the date they arrive. Choose Deliver now next to them to have them straight away; this ends your right to withdraw from that purchase.",
              "If a purchase is refunded, the refunded share of its credits is removed from your balance. Credits you have already used stay used, and your balance never goes below zero.",
              "Your recent purchases are listed with their status and receipt reference.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Test mode",
            text: "Buying credits is in test for now. While the Credits section shows a Test mode note, purchases run in Stripe's test environment and no real card is charged. On a server where credit packs are not set up, the section says buying credits is not available yet.",
          },
        ],
      },
      {
        id: "prices-currency-and-tax",
        heading: "Prices, currency and tax",
        blocks: [
          {
            kind: "paragraph",
            text: "Artist Pro and credit packs are priced in the currency you are charged in. A pack or plan costs the same number in both, for example €10 or $10 for the middle credit pack.",
          },
          {
            kind: "table",
            columns: ["Billing address", "Prices"],
            rows: [
              ["In the European Union", "Euros, VAT included."],
              ["Anywhere else", "US dollars, plus any applicable tax."],
            ],
          },
          {
            kind: "list",
            items: [
              "Where there is a choice, Plan and Credits ask Where is your billing address? If only dollars are offered on your server, you don't see the question.",
              "The app suggests an answer from your device's time zone. Change it any time: the choice applies to both Plan and Credits and is remembered in this browser.",
              "The choice is locked in the middle of a purchase.",
              "The exact tax is worked out by Stripe from the billing address you enter at checkout, and Stripe's page shows the final amount before you pay.",
              "A credit pack gives the same credits in either currency: a 10 euro pack and a 10 dollar pack both add $10.00 of generation credits. Credits are always shown in dollars.",
              "Your purchase list shows each pack in the currency you paid in.",
            ],
          },
        ],
      },
      {
        id: "artist-pro-subscription",
        heading: "Artist Pro subscription",
        blocks: [
          {
            kind: "paragraph",
            text: "Artist Pro is one plan for artists, producers and DJs. Subscribe in Settings → Usage & Billing → Plan. You pay on Stripe's secure checkout, which shows the exact price first; Resonate never sees your card.",
          },
          {
            kind: "table",
            columns: ["Plan", "Outside the EU", "EU billing address"],
            rows: [
              ["Monthly", "$14.99 plus any applicable tax", "€14.99, VAT included"],
              ["Yearly", "$149.90 plus any applicable tax", "€149.90, VAT included"],
            ],
          },
          {
            kind: "steps",
            items: [
              "Confirm a contact email first, in Settings, Email. Your receipts are sent there, and the plan asks for it before you can subscribe.",
              "Choose Subscribe monthly or Subscribe yearly.",
              "Read how your right to withdraw works and tick the box to ask for Artist Pro to start now. Nothing is ticked for you, and your choice is recorded and confirmed in your notices before you pay.",
              "Choose Continue to secure checkout and pay on Stripe. You come back to Usage & Billing, which shows your plan once Stripe confirms it.",
            ],
          },
          { kind: "subheading", text: "Billing and renewal" },
          {
            kind: "list",
            items: [
              "Manage billing opens Stripe's billing page: update your card, see invoices or cancel. After you cancel, Pro stays on until the end of the period you paid for.",
              "If a payment fails, the Plan section asks you to update your card. Pro stays on for 7 days, then your plan returns to Free. Nothing is deleted.",
              "Each paid month adds a generation allowance, spent before your credits and expiring at month end. A yearly plan adds it month by month.",
              "Artist Pro renews automatically every month or year, at the price shown next to the tick box, until you cancel.",
              "Confirming a new contact email also makes it the email on your Stripe receipts.",
            ],
          },
          { kind: "subheading", text: "Your right to withdraw" },
          {
            kind: "list",
            items: [
              "You can withdraw within 14 days of subscribing.",
              "Because Pro starts straight away at your request, you then pay only for the service received before withdrawing, in proportion to the price. The rest is refunded.",
            ],
          },
        ],
      },
      {
        id: "artist-pro-changes",
        heading: "Artist Pro: reminders, closures and disputes",
        blocks: [
          {
            kind: "table",
            columns: ["Plan", "We email you"],
            rows: [
              ["Any", "The renewal terms and how to cancel, when Pro starts."],
              ["Monthly", "A reminder once a year, on the anniversary of your start."],
              ["Yearly", "A reminder 15 to 45 days before each renewal, with the date and amount."],
              ["Price change", "Notice 7 to 30 days before it applies, so you can cancel first."],
            ],
          },
          { kind: "subheading", text: "If your account changes" },
          {
            kind: "table",
            columns: ["When", "Your subscription"],
            rows: [
              ["You ask to close your account", "Renewal stops at once, so you aren't charged during the 30-day closure window. Signing in cancels the closure but not this; renew from Manage billing to keep Pro."],
              ["Your account is erased", "Cancelled immediately, before anything is deleted. The rest of the period isn't refunded beyond the refund policy. The deletion confirmation gives your period's end date, so you can cancel in Manage billing and delete after it."],
              ["We close it, not for a serious or repeated breach", "We refund the unused days of your period and unused bought credits to your card. The closure notice says so."],
              ["It is suspended", "You aren't charged. Billing pauses and restarts when the suspension ends."],
              ["You dispute a payment with your bank", "The period it paid has no Pro while the dispute is open, and Plan says so. Refunded by the bank: that period stays without Pro. Otherwise Pro comes back."],
            ],
          },
          {
            kind: "list",
            items: [
              "A dispute doesn't cancel your subscription. Writing to us first is faster: a refund through us doesn't wait for the bank.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Test mode",
            text: "Artist Pro subscriptions are in test for now. While the Plan section shows a Test mode note, subscriptions run in Stripe's test environment and no real card is charged. On a server where subscriptions are not set up, the Plan section says they are not available yet.",
          },
        ],
      },
      {
        id: "publish",
        heading: "Publishing",
        blocks: [
          {
            kind: "paragraph",
            text: "When you publish, the track becomes a release in your catalog. Because Resonate generated it, the AI provenance is recorded for you — you don't need to provide separate proof-of-ownership evidence.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Honest AI labelling",
            text: "AI-generated and AI-assisted music is labelled as such on its release page so listeners always know what they're hearing.",
          },
        ],
      },
      {
        id: "live-sessions",
        heading: "Live AI music sessions",
        blocks: [
          {
            kind: "callout",
            tone: "note",
            title: "Not available right now",
            text: "Live AI music sessions are unavailable because the upstream live music service was retired. Manual stem mixing and saved drafts still work as usual, and trying to start a live session never uses credits.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Create", href: "/create", description: "Generate music with AI." },
      { label: "Usage & Billing", href: "/settings?section=usage", description: "Settings, then Usage & Billing: your plan, credits, limits and spend." },
      { label: "Your catalog", href: "/artist/catalog", description: "Where published tracks appear." },
    ],
    related: ["upload-music", "remix-studio", "rights-protection"],
  },
  {
    slug: "remix-studio",
    title: "Remix Studio",
    summary:
      "Turn a song you're licensed to remix into your own version: change its vibe, arrange its parts, add a beat or an AI musician, and publish a credited remix. Pick your level: Beginner, Intermediate, or Professional.",
    category: "create",
    audiences: ["producer", "artist", "listener"],
    status: "partial",
    keywords: ["remix", "studio", "stems", "license", "generate", "play view", "mood pad", "surprise me", "dice", "hold to hear the original", "mix", "publish", "derivative", "ai", "sell", "list", "marketplace", "tempo", "key", "pitch", "ai part", "instrument", "takes", "audition", "bass", "experimental", "pro", "eq", "equalizer", "pan", "panning", "effects", "fx", "vibe", "slowed", "reverb", "audio", "listen", "example", "before and after", "short edit", "echo", "beginner", "intermediate", "professional", "glossary", "library", "my stems", "stems together", "multi-stem", "upgrade", "share", "share remix", "watermark", "mark", "inaudible mark", "export", "approval", "artist approval", "ask to approve", "undo", "redo", "history", "snapshot", "snapshots", "compare", "sections", "chorus", "verse"],
    levelIntros: {
      beginner: {
        title: "Your first remix in 3 minutes",
        summary: "New to remixing? Start here. No music skills needed: you'll pick a vibe, listen, compare with the original, and save your version.",
      },
      intermediate: {
        title: "Shape your own version",
        summary: "For hobbyists who want more control: arrange parts section by section, give each part its own effects, change the song's length, add a beat or an AI part, and manage your versions and rights.",
      },
      pro: {
        title: "Under the hood",
        summary: "For sound engineers and DJs: the exact processing order, loudness targets, the section grid, tempo and key shifting, Pro EQ and pan, shortcuts, and how your remix stays reproducible.",
      },
    },
    sections: [
      {
        id: "eligibility",
        heading: "What you need to remix",
        blocks: [
          {
            kind: "paragraph",
            text: "Remix Studio opens for a song only when you have the right to remix it. In practice that means you bought the stem at the remix license tier (or settled a remix-tier listing), the song is in good standing, and the artist allows remixing.",
          },
          {
            kind: "callout",
            tone: "tip",
            title: "If the Remix button is greyed out",
            text: "It tells you why, usually that a remix license is required. Collect the stem at the remix tier from Browse stems to unlock it.",
          },
          {
            kind: "paragraph",
            text: "You can also start from your library. In Library › Stems, stems you hold at Remix or Commercial show a Remix button, and stems you hold at Personal show Upgrade to Remix license. When you own two or more remix-ready stems from the same song, Remix stems together opens one studio session with all of them loaded.",
          },
        ],
      },

      // ─────────────── Beginner: your first remix in 3 minutes ───────────────
      {
        id: "play-view",
        level: "beginner",
        heading: "Play: the quickest way to start",
        blocks: [
          {
            kind: "paragraph",
            text: "The studio has two views of the same remix. Play is for trying ideas by ear. Studio shows every part, section and control. Switch with Play and Studio under the title; your changes stay in both.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/remix-studio-play.png`,
              alt: "The Play view: a large waveform of the song, a round Play button, Hold to hear the original and Surprise me, vibe cards with Slowed + reverb marked Try this first, the Mood pad with Chill, Hype, Bright and Dark, and Render mix.",
              caption: "Play: pick a vibe, move the mood pad, or roll the dice.",
              width: 1440,
              height: 1100,
              source: LOCAL,
            },
          },
          {
            kind: "definitions",
            items: [
              { term: "Vibe cards", description: "Hover or focus a card to hear it for a few seconds. Click it to keep it. On a new remix, one card says Try this first, and the first Play starts with it." },
              { term: "Mood pad", description: "Move the dot. Left is Chill, right is Hype, up is Bright, down is Dark. It sets speed, tone, warmth, space and the drums' level together. Arrow keys move it too." },
              { term: "Surprise me", description: "Rolls a vibe, and sometimes a new song shape or a beat. Earlier rolls are listed so you can go back to one." },
              { term: "Hold to hear the original", description: "Press and hold, or hold the O key, to hear the released song at the same moment. Let go to come back to yours." },
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/remix-studio-play-phone.png`,
              alt: "The Play view on a phone: the waveform, vibe cards in a row you swipe, and a bar with Play, Hold for original and Surprise at the bottom of the screen.",
              caption: "On a phone, swipe the vibe cards and use the bar at the bottom.",
              width: 390,
              height: 844,
              source: LOCAL,
            },
          },
          {
            kind: "list",
            items: [
              "The browser waits for your first tap before it plays any sound.",
              "Play is where a new device starts. The studio remembers the view you pick on this device.",
            ],
          },
        ],
      },
      {
        id: "stems-explained",
        level: "beginner",
        heading: "What is a remix here?",
        blocks: [
          {
            kind: "paragraph",
            text: "Every song on Resonate is split into its parts, called stems: usually the vocals, the drums, the bass, and the other instruments. A remix is your own version of the song, made by changing how those parts sound and when they play. You never change the artist's original; your remix is a new version that credits them.",
          },
          {
            kind: "paragraph",
            text: "In the Studio view, you see four areas. The numbers match the picture below.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/remix-studio-overview.png`,
              alt: "The Remix Studio with four numbered callouts: 1 Session, the stem rows with waveforms; 2 Transport, the play button, time, Arrangement/Draft/Original switch and volume; 3 Create, the side panel with Describe it, vibes and sliders; 4 Drafts, the rendered mix with Publish on Resonate and Export audio.",
              caption: "The studio at a glance: 1 Session, 2 Transport, 3 Create, 4 Drafts.",
              width: 1440,
              height: 1280,
              source: LOCAL,
            },
          },
          {
            kind: "definitions",
            items: [
              { term: "1 · Session", description: "One row per stem, with its sound drawn as a wave across the song. This is where you hear and arrange the parts." },
              { term: "2 · Transport", description: "Play and stop, the time, the switch between your version and the Original, and a Volume slider for your device." },
              { term: "3 · Create", description: "Where you change the sound: describe what you want, pick a vibe, or add AI." },
              { term: "4 · Drafts", description: "The finished mixes you've made, ready to play, publish, or export." },
            ],
          },
        ],
      },
      {
        id: "first-remix",
        level: "beginner",
        heading: "Your first remix, step by step",
        blocks: [
          {
            kind: "steps",
            items: [
              "Pick a vibe: Slowed + reverb, Sped up, Lo-fi, Dreamy, or Club. In Play, click a vibe card. In Studio, keep \"Mix stems\" selected in the Create panel and pick one in the Vibe card.",
              "Press Play (the round button in the transport). Your changes play right away.",
              "Hold Hold to hear the original (or the O key) to hear the song as released at the same point. Let go to come back to yours.",
              "Happy with it? Press \"Render mix\" at the bottom of the Create panel. Your mix appears in the Drafts panel after a short wait.",
              "In Drafts, press Play to check it, then \"Publish on Resonate\" to share it as a remix release in your catalog.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/remix-studio-vibe.png`,
              alt: "The Create panel's four cards. Vibe is open with Slowed + reverb selected; the closed Feel card reads Slowed 0.85× and the Space & tone card reads Space 45% and Darker 15%.",
              caption: "Four cards, one open at a time. A closed card sums up what it changes.",
              width: 334,
              height: 388,
              source: LOCAL,
            },
          },
          {
            kind: "paragraph",
            text: "Listen to what a vibe does. These clips come from a short demo song made for this guide (a synthesized voice, drums, bass and chords; it is not anyone's music). Play the original first, then the same part with Slowed + reverb.",
          },
          {
            kind: "audio",
            src: `${AUDIO}/remix-demo-original.mp3`,
            caption: "Before: the demo song, no effects",
            description:
              "A 10-second section of the demo song at its original speed: a wordless synthesized voice sings over a steady half-time drum beat, a round bass and soft chords, with a gentle plucked pattern on top.",
            duration: 10.7,
          },
          {
            kind: "audio",
            src: `${AUDIO}/remix-demo-slowed-reverb.mp3`,
            caption: "After: the Slowed + reverb vibe",
            description:
              "The same section with the Slowed + reverb vibe (speed 0.85×, Space 45%, Tone slightly darker). It plays slower and lower in pitch, and a roomy reverb makes everything sound further away, with the notes ringing on after the beat ends. The clip ends on the reverb's tail, so it runs a few seconds longer than the original.",
            duration: 15.4,
          },
          {
            kind: "list",
            items: [
              "A vibe is a starting point. It moves the Speed, Space, Tone, and Warmth sliders, and you can nudge any of them after.",
              "No effects takes every effect off again.",
              "Your changes save by themselves. \"All changes saved\" at the top tells you so.",
              "The Volume slider in the transport only changes how loud the studio plays on your device. It doesn't change your remix.",
            ],
          },
        ],
      },
      {
        id: "free-or-credits",
        level: "beginner",
        heading: "What's free and what uses credits",
        blocks: [
          {
            kind: "list",
            items: [
              "Free: vibes, effects, arranging, changing the song's length, tempo and key, the beat maker, Pro mode, and \"Render mix\". Rendering a mix that includes AI parts you already made is free too.",
              "Uses credits: anything the AI makes for you, meaning AI parts (Add a part) and the experimental whole-track AI options.",
              "The panel always shows the price and your balance before you spend, with the remix draft limit (AI drafts per hour) under your balance. Settings → Usage & Billing shows the full picture.",
            ],
          },
        ],
      },
      {
        id: "something-wrong",
        level: "beginner",
        heading: "If something sounds wrong",
        blocks: [
          {
            kind: "list",
            items: [
              "Too much effect? Pick No effects in the Vibe card to take every effect off, or move the mood pad back to the middle.",
              "A part is missing? Look for a highlighted M on its row. That part is muted: press M again to bring it back. S (solo) plays one part alone; press it again to hear everything.",
              "The same few seconds keep repeating? A loop is on. Press the × next to \"Looping bar …\" in the transport, or press Esc.",
              "Changed something by mistake? Press ↶ (or Ctrl+Z) to undo it.",
              "Want to start over completely? \"Reset to original\" at the top of the Session clears your effects, song shape, beat, AI parts, and stem changes. Your drafts are kept.",
              "The studio plays quieter than your final mix. That's normal: the final mix is made louder and more even when you render it.",
              "A draft with AI sound could not be marked, or Publish or Export says it isn't marked yet? AI audio must carry Resonate's inaudible mark to leave the studio. Render or generate the draft again.",
              "A mix made only from the song's stems is never held back for this.",
            ],
          },
        ],
      },

      {
        id: "undo-history",
        level: "beginner",
        heading: "Undo, redo and history",
        blocks: [
          {
            kind: "list",
            items: [
              "Every change to the mix can be undone: mutes, levels, sections, vibes and sliders, song shape, the beat and AI parts.",
              "The ↶ and ↷ buttons at the top of the Session name the step they act on, like \"Undo: Drums muted\".",
              "History lists every step of this session. Pick one to go straight back to it; later steps stay there until you make a new change.",
              "Undo saves like any other change. The history lasts while the studio is open, up to 100 steps; the title and prompt boxes have their own undo.",
            ],
          },
          {
            kind: "table",
            columns: ["Keys", "Does"],
            rows: [
              ["Ctrl+Z (⌘Z on a Mac)", "Undo"],
              ["Ctrl+Shift+Z (⌘⇧Z), or Ctrl+Y", "Redo"],
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/remix-studio-history.png`,
              alt: "The History list with three steps, newest first: Lo-fi vibe (marked Now), Drums muted, and Opened.",
              caption: "History names each change. Pick one to go back to it.",
              width: 288,
              height: 190,
              source: LOCAL,
            },
          },
        ],
      },

      {
        id: "snapshots",
        level: "intermediate",
        heading: "Snapshots: compare two ideas",
        blocks: [
          {
            kind: "steps",
            items: [
              "Make a mix you like, then tap an empty slot (A, B, C or D) at the top of the Session. It saves the mix there.",
              "Try something else and save it to another slot.",
              "Tap a filled slot, or press 1 to 4, to switch to it. It switches while the song plays, without stopping.",
            ],
          },
          {
            kind: "list",
            items: [
              "The slot you're hearing is highlighted.",
              "To replace a slot, press Save, then the slot. × clears it.",
              "A switch is one step in History, so Undo takes it back.",
              "Snapshots stay on this device for this remix. A part you removed since is left out; a part added since keeps its settings.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/remix-studio-snapshots.png`,
              alt: "The snapshot slots at the top of the Session: A and B hold saved mixes, with A highlighted as the one playing; C and D are empty, followed by Save, Undo, Redo and History.",
              caption: "A is playing. Tap B to switch while the song plays.",
              width: 514,
              height: 29,
              source: LOCAL,
            },
          },
        ],
      },

      // ─────────────── Intermediate: shape your own version ───────────────
      {
        id: "arrange",
        level: "intermediate",
        heading: "Arrange the song, section by section",
        blocks: [
          {
            kind: "paragraph",
            text: "The song is cut into sections, shown along the top of the Session (the numbers are bars: 1, 9, 17…). Each stem's wave is split into the same sections, so you can switch a part on or off for part of the song.",
          },
          {
            kind: "list",
            items: [
              "Each section is named and coloured: Intro, Verse, Chorus, Drop, Bridge or Outro. A key under the stems lists the colours.",
              "The names are a guess from how loud each section is, made on your device. A section that's hard to call stays a plain \"Section\".",
              "Intro and outro cue loops you set in Pro always win: the sections they cover read Intro and Outro.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/remix-studio-sections.png`,
              alt: "The Session with Vocals, Drums and Bass rows. The ruler names the sections Intro, Verse, Chorus and Outro, each in its own colour, with a colour key under the stems. The Drums section at bar 9 is switched off and striped.",
              caption: "Sections named and coloured: you can see where the chorus is.",
              width: 703,
              height: 487,
              source: LOCAL,
            },
          },
          {
            kind: "list",
            items: [
              "Click a section of a stem's wave to switch it off or on. Drag across several to paint them in one go. \"All on\" and \"All off\" on the row do the whole song.",
              "Drop the drums out for a verse and bring them back for the chorus: that's the whole trick of a good arrangement.",
              "Each row also has M (mute), S (solo), and a level slider in decibels (−24 dB to +6 dB). Solo only changes what you hear; it isn't saved.",
              "\"Also on this track\" lists the song's other stems. Licensed ones join your session in one click; the others link to their license page. Stems you add start muted.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/remix-studio-loop.png`,
              alt: "The transport showing a Looping bar 17 chip with a close button, and the section starting at bar 17 highlighted in the ruler.",
              caption: "Click a section's number to loop it while you work on it.",
              width: 675,
              height: 178,
              source: LOCAL,
            },
          },
          {
            kind: "list",
            items: [
              "Click a section's number in the ruler to loop it, so you can tweak it while it repeats. The transport shows \"Looping bar …\"; its × (or Esc) clears the loop.",
              "Click anywhere on the thin strip under the ruler to jump there.",
              "A/B test: the transport's Arrangement, Draft, and Original buttons switch what you hear at the same point in the song. Draft appears once you've rendered one.",
            ],
          },
        ],
      },
      {
        id: "stem-effects",
        level: "intermediate",
        heading: "Effects on one part",
        blocks: [
          {
            kind: "paragraph",
            text: "Every stem row has an Effects button. It opens three sliders just for that part: Space (from Dry to Roomy, a reverb), Echo (from None to Lots, repeats in time with the song), and Tone (from Darker to Brighter). A small dot on the button means that part has effects on.",
          },
          {
            kind: "list",
            items: [
              "Echo on the vocals only: open Effects on Vocals and raise Echo. The rest of the song stays dry.",
              "Darker drums: open Effects on Drums and move Tone towards Darker to soften the cymbals.",
              "Vibes and part effects combine. A vibe sets the whole-song sliders; Dreamy also adds a soft echo on the vocals. Your other part effects stay as they are.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/remix-studio-effects.png`,
              alt: "The Vocals row with its Effects row open: Space 0%, Echo 35%, Tone Neutral, and with Pro mode on, a Pro strip with Low 200 Hz, Mid 1 kHz, High 4 kHz and Pan sliders.",
              caption: "Vocals with their own echo. With Pro mode on, the Pro strip (EQ and pan) appears underneath.",
              width: 651,
              height: 404,
              source: LOCAL,
            },
          },
          {
            kind: "paragraph",
            text: "Listen to echo on one part. Both clips are the same part of the demo song (a short song made for this guide): first as it is, then with Echo raised on the Vocals only.",
          },
          {
            kind: "audio",
            src: `${AUDIO}/remix-demo-original.mp3`,
            caption: "Before: the demo song, no effects",
            description:
              "A 10-second section of the demo song at its original speed: a wordless synthesized voice sings over a steady half-time drum beat, a round bass and soft chords, with a gentle plucked pattern on top.",
            duration: 10.7,
          },
          {
            kind: "audio",
            src: `${AUDIO}/remix-demo-vocal-echo.mp3`,
            caption: "After: Echo at 60% on the Vocals only",
            description:
              "The same section at its normal speed. Only the voice has changed: each sung note is followed by a few quieter repeats, in time with the song (a dotted eighth note apart), while the drums, bass and chords stay as dry as before.",
            duration: 11.7,
          },
        ],
      },
      {
        id: "arrangements-and-shape",
        level: "intermediate",
        heading: "One-click arrangements and the song's length",
        blocks: [
          {
            kind: "list",
            items: [
              "One-click arrangements, in the Shape & beat card: Acapella (vocals only), Instrumental (no vocals), Drums & bass, and Breakdown → drop (drums, bass and percussion drop out for the first half, then return).",
              "They set mutes and sections you can keep editing, and work with any vibe.",
              "Song length & shape, in the same card: Original length (as released), Extended mix (a longer intro and outro, handy for DJs), or Short edit (about a third shorter, fading out). Each shows the length change, like \"1:04 → 1:36\".",
              "Open the ⋯ menu on any section in the ruler to Repeat this section, Remove it, Move earlier, Move later, Fade in, or Fade out.",
              "Build-up, in the same menu, turns a section into a lead-in: the bass filters away and it gets a little louder until the next section drops in at full sound.",
              "A build-up is free, works in preview and render, and shows ↗ in the ruler. A remix can have up to 24. A looping section plays without its build-up or fades.",
            ],
          },
          {
            kind: "paragraph",
            text: "Listen to a Short edit. The clip is the whole demo song (made for this guide) after choosing Short edit.",
          },
          {
            kind: "audio",
            src: `${AUDIO}/remix-demo-short-edit.mp3`,
            caption: "A Short edit of the whole demo song",
            description:
              "The whole 32-second demo song as a Short edit, which keeps its first two of three sections: 21 seconds, about a third shorter. The first section plays as it is, then the music fades out slowly across the second.",
            duration: 21.4,
          },
        ],
      },
      {
        id: "describe-it",
        level: "intermediate",
        heading: "Describe it",
        blocks: [
          {
            kind: "steps",
            items: [
              "Type what you want in Say how it should sound, like \"slower and dreamy, no drums, more bass\". Or tap an idea under the box.",
              "Press Try it. The changes play right away and show as chips, like Speed 1.00× → 0.85×.",
              "Press × on a chip to remove just that change, or Undo all to go back to before.",
            ],
          },
          {
            kind: "definitions",
            items: [
              { term: "Speed, space, tone, warmth", description: "\"slower\", \"dreamy\", \"darker\", \"warmer\", or a mood such as \"heavy\", \"calm\", \"energetic\" or \"sad\"." },
              { term: "Parts", description: "\"no drums\", \"only vocals\", \"more bass\", \"quieter drums\", \"echo on the vocals\"." },
              { term: "Length", description: "\"longer\" or \"shorter\"." },
              { term: "How much", description: "\"a bit\", \"very\", \"not so\", \"too\"." },
            ],
          },
          {
            kind: "list",
            items: [
              "It changes the sound of the song you have. It does not change the style or add an instrument: for that, use Add AI.",
              "English and French words both work.",
              "The line under the box says where your words go. By default they are read on your device and nothing is sent.",
              "It is in both views: under the vibe cards in Play, and at the top of the Create panel in Studio.",
            ],
          },
        ],
      },
      {
        id: "tempo-key",
        level: "intermediate",
        heading: "Tempo & key",
        blocks: [
          {
            kind: "paragraph",
            text: "In the Feel card, under the Speed slider, you'll find two extra controls for changing how the song moves and where it sits.",
          },
          {
            kind: "list",
            items: [
              "Keep original pitch: normally, slowing a song down also makes voices sound deeper, and speeding it up makes them higher. That's the classic \"slowed\" and \"sped up\" sound. Switch this on to change only the tempo, so voices keep their natural pitch.",
              "Key: − and + move the whole song down or up a semitone at a time, up to 6 either way. Original key means no change. Lower feels darker; higher, brighter.",
              "Your beat is never shifted, so the drums stay punchy.",
              "Picking a vibe or No effects keeps your Keep original pitch and Key choices. \"Reset to original\" clears them along with everything else.",
            ],
          },
          {
            kind: "callout",
            tone: "tip",
            title: "The preview takes a few seconds to catch up",
            text: "The studio prepares each part on your device, with a percentage under the controls. Meanwhile the preview plays at the new tempo, and the kept pitch or new key comes in once ready. The rendered mix gets the change either way.",
          },
          {
            kind: "list",
            items: [
              "If preparation fails, press Try again.",
            ],
          },
        ],
      },
      {
        id: "beat-maker",
        level: "intermediate",
        heading: "Add a beat",
        blocks: [
          {
            kind: "list",
            items: [
              "In the Shape & beat card, under \"Add a beat\", pick a pattern: Four on the floor, Boom bap, Trap, Breakbeat, or Half-time. A Beat row joins the Session.",
              "Choose a drum kit (Punchy, 808, or Lo-fi) and tap the steps in the grid (Kick, Snare, Clap, Hat, Open hat, 16 steps a bar) to change the pattern. Groove goes from Straight to Swung.",
              "The beat locks to the song's tempo. Switch it off in any section from its row, like a stem. \"Remove beat\" takes it out.",
              "The beat maker needs a measured tempo; the studio tells you when a song doesn't have one yet.",
            ],
          },
        ],
      },
      {
        id: "ai-part",
        level: "intermediate",
        heading: "Add an AI part",
        blocks: [
          {
            kind: "paragraph",
            text: "Add a part asks an AI musician to play one instrument over your remix: Drums, Bass, Keys, Pad, Strings or Guitar. You get 3 takes and keep the one you like as its own row in the Session.",
          },
          {
            kind: "list",
            items: [
              "It plays a 4- or 8-bar loop locked to the song's tempo, and to its key except for drums.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/remix-studio-ai-part.png`,
              alt: "The Add a part panel with Bass and 4 bars selected, the price line 3 takes · 30¢ · you have $5.00, and three ready Bass takes, each with Audition and Use this take buttons.",
              caption: "Three bass takes, ready to audition. The price and your balance show before you generate.",
              width: 334,
              height: 768,
              source: LOCAL,
            },
          },
          {
            kind: "audio",
            src: `${AUDIO}/remix-demo-ai-bass.mp3`,
            caption: "A bass part added to the section",
            description:
              "The same section with the song's own bass switched off and a bass part added: a simple plucked line in the song's key (A minor), locked to its tempo. This example comes from the studio's built-in test generator, a plain synthesized bass, not a real AI model, so it shows what the control does rather than how an AI musician sounds. Real takes are richer and different every time.",
            duration: 10.7,
          },
          {
            kind: "list",
            items: [
              "Choose \"Add AI\" at the top of the Create panel, pick an instrument and a length, and, if you like, add Style words such as \"warm, funky, 80s\".",
              "Each take costs the same as 30 seconds of AI generation. The panel shows the price for all 3 takes and your balance before you press \"Generate 3 takes\". A take that doesn't work is refunded (or never charged).",
              "Press Audition on a take to hear your remix with it playing along. Press it again, or the × next to \"Auditioning\" in the transport, to go back.",
              "Press \"Use this take\" to add it as an AI row in the Session. Like the beat, it has mute, solo, a level, and sections you switch on and off. It never plays in the short lead-in before the first full bar.",
              "\"Try other takes\" on the row brings its takes back so you can swap. \"Remove\" takes the row out; its takes stay in the list.",
              "A remix holds up to 4 AI parts. You can delete takes you don't need, except one a row is using.",
            ],
          },
          {
            kind: "callout",
            tone: "tip",
            title: "Tips for a good part",
            text: "Pick one instrument the song is missing, and audition all 3 takes: they really differ. Then switch the part off where it crowds the vocals, like a quiet verse.",
          },
        ],
      },
      {
        id: "experimental-ai",
        level: "intermediate",
        heading: "Experimental: change the whole track",
        blocks: [
          {
            kind: "paragraph",
            text: "Under \"Add a part\", the \"Experimental: change the whole track\" options re-generate the whole song with AI in one go: Reimagine the track, Add a layer to the whole track, Replace a stem, or Extend the track. Write a prompt, or start from a preset, then press \"Generate AI draft\".",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Honest expectations",
            text: "These take longer, cost more, and are harder to steer than adding a part. The result is a draft, not a finished master. The first AI draft after a quiet period may take a few minutes while the service wakes up.",
          },
        ],
      },
      {
        id: "drafts",
        level: "intermediate",
        heading: "Drafts and versions",
        blocks: [
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/remix-studio-drafts.png`,
              alt: "The Drafts panel: the current Stem mix render with a Your stems only chip, its date, a waveform, Play, Publish on Resonate and Export audio buttons, a note that the draft carries an inaudible Resonate mark, and a previous version below with Play and a delete button.",
              caption: "Your latest draft on top, earlier versions below.",
              width: 709,
              height: 442,
              source: LOCAL,
            },
          },
          {
            kind: "list",
            items: [
              "\"Render mix\" (or \"Re-render mix\") makes a new draft of what you hear. Earlier drafts move to \"Previous versions\", where you can play them to compare.",
              "Delete a version you don't want with its bin button. It asks first, because it can't be undone. Your current draft can't be deleted; render again instead.",
              "A draft you haven't published depends on its source track. If the artist deletes that release, the draft is removed with it and you get a notification. Remixes you published and stems you bought are not affected.",
              "\"How this draft was made\" explains where the sound came from.",
              "A draft can carry an inaudible Resonate mark. When it does, a note above Publish and Export says so. You can't hear the mark and it doesn't change the sound.",
            ],
          },
          {
            kind: "definitions",
            items: [
              { term: "Your stems only", description: "Made from the song's own stems, with your arrangement and effects. No AI." },
              { term: "Your stems + your beat", description: "The song's stems plus the studio's beat. Still no AI." },
              { term: "Your stems + AI layer", description: "The song's stems plus sound an AI made, such as an AI part." },
              { term: "AI · heard your stems", description: "An AI draft made by a model that listened to your arranged stems." },
              { term: "AI · tempo/key matched", description: "An AI draft made from your prompt, matched to the song's measured tempo and key. The model didn't hear the audio." },
              { term: "AI · prompt only", description: "An AI draft made from your prompt alone." },
            ],
          },
        ],
      },
      {
        id: "rights",
        level: "intermediate",
        heading: "Rights, publishing, and selling",
        blocks: [
          {
            kind: "list",
            items: [
              "Remix license: lets you make private drafts and publish your remix on Resonate.",
              "Artist approval: some artists approve each AI-assisted remix first. An Artist approval panel then appears under your drafts: choose Ask to approve, with a note if you like.",
              "The artist hears that exact version and approves or declines; you get a notice either way. The draft stays private until approved, and a new draft needs a new approval.",
              "Publishing: Publish on Resonate asks you to confirm, rechecks your rights, then makes your remix a public release crediting the original song and artist. The studio then locks so the release stays as published.",
              "A published remix depends on its original. If the artist switches off remixing or withdraws the release, or the original is under review or taken down, your remix goes on hold.",
              "On hold, it leaves search and streaming and can't be bought; buyers keep it. You get a notification, your catalog shows On hold with the reason, and it returns by itself when the original does.",
              "Selling: on the Published on Resonate panel, List this remix for sale opens your release page to protect and list it. You keep the artist's share, like any sale.",
              "Sharing: the same panel offers Share your remix (X, Facebook, Reddit, your device's share sheet, or Copy link).",
              "The post names your remix and the song and artist it remixes, and links your release page. Nothing is posted unless you choose to share.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "The inaudible mark",
            text: "A marked draft keeps its mark in everything made from it: exported audio and stems, a DJ export and the published track. It is a random code for your remix project and its license, with no name, wallet or email.",
          },
          {
            kind: "list",
            items: [
              "If a marked file turns up where it shouldn't, Resonate can read which remix it came from. That shows where the audio came from, not who shared it.",
              "The record behind the mark is kept if you delete your account, without your identity.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "What's still rolling out",
            text: "Royalties that also pay the original artist when your remix resells are on the way. Voice or likeness cloning is intentionally not supported.",
          },
        ],
      },

      // ─────────────── Professional: under the hood ───────────────
      {
        id: "outside-resonate",
        level: "intermediate",
        heading: "Export and use outside Resonate",
        blocks: [
          {
            kind: "paragraph",
            text: "A Remix license covers private drafts and publishing on Resonate. Downloading your remix with Export audio, using it elsewhere or selling it needs the export right, which is no longer sold at a fixed price.",
          },
          {
            kind: "list",
            items: [
              "Export audio is locked for now. It will take the artist's agreement.",
              "Select the locked button to tell the artist you are interested. Their answer is in Licence requests; it does not unlock export yet.",
              "Already hold a Commercial license? Export and selling work as before.",
              "Selling a remix needs the export right on every stem you used, unless you own the original artist.",
            ],
          },
        ],
      },
      {
        id: "signal-chain",
        level: "pro",
        heading: "Signal chain",
        blocks: [
          {
            kind: "paragraph",
            text: "Each source stem runs through the same fixed order in the browser preview and the final render:",
          },
          {
            kind: "steps",
            items: [
              "Tempo & key pre-stage (only with Keep original pitch at a speed other than 1.00×, or a key shift): a time-stretch and pitch-shift of the whole stem, done ahead of time.",
              "Varispeed: resampling at the Speed value (0.75× to 1.25×), so pitch follows tempo. Skipped when Keep original pitch already changed the tempo.",
              "Gain: the row's level, −24 dB to +6 dB.",
              "Pro EQ: low shelf, then mid peak, then high shelf (only bands you moved).",
              "Pro pan (only when not centred).",
              "Section gate: your on/off sections, with 50 ms fades at each edge so switches never click.",
              "Tone: a low-pass (Darker, down to 800 Hz) or high-pass (Brighter, up to 1.2 kHz) filter.",
              "Echo: four repeats a dotted eighth apart at the song's tempo, each quieter than the last.",
              "Reverb send: the stem's Space combined with the song's Space, into one shared reverb (a 2.8-second room).",
            ],
          },
          {
            kind: "paragraph",
            text: "Then the master: everything is summed (stems, beat, AI parts and reverb), your song shape's fades apply, then the master Tone, Warmth (a soft saturation) and the loudness stage.",
          },
          {
            kind: "list",
            items: [
              "The beat and AI parts skip the per-stem effects and gate (their on/off is built in), but get varispeed, their level and a reverb send from the song's Space.",
            ],
          },
        ],
      },
      {
        id: "render-policy",
        level: "pro",
        heading: "Render and preview: loudness",
        blocks: [
          {
            kind: "definitions",
            items: [
              { term: "Render", description: "Loudness-normalized to −14 LUFS integrated, with an 11 LU loudness range and a −1.5 dBTP true-peak ceiling. Output: MP3, 320 kbps, 48 kHz, stereo." },
              { term: "Preview", description: "Unmastered. A limiter (threshold −3 dB, ratio 20:1, 3 ms attack, 250 ms release) only stops the summed stems from clipping, so the preview is quieter and less even than the render. The transport meter shows the level after that limiter." },
              { term: "Volume", description: "The transport's Volume slider sits after everything, on your device only. Renders never hear it." },
            ],
          },
        ],
      },
      {
        id: "section-grid",
        level: "pro",
        heading: "The section grid",
        blocks: [
          {
            kind: "list",
            items: [
              "Sections are 8 bars of 4/4 at the tempo measured from the stem audio (the Session header shows, for example, \"8-bar sections · measured 120 BPM\"). The grid anchors to the measured first beat, so section lines fall on downbeats.",
              "Pickup: a first section shorter than three quarters of a full one is the lead-in before the first full bar. The ruler labels it Pickup and counts bars from the first full section.",
              "Extended mix drops the pickup, and AI parts never play in it.",
              "Without a measured tempo, the grid falls back to 16-second sections labelled by time (\"16-second sections · tempo not measured\"), and the beat maker and AI parts are unavailable.",
              "The tempo is an automatic measurement: songs with tempo changes, rubato, or a weak beat can get a grid that drifts. Time signatures other than 4/4 aren't detected yet.",
            ],
          },
        ],
      },
      {
        id: "pitch-and-parts",
        level: "pro",
        heading: "Varispeed, keep pitch, and AI part conform",
        blocks: [
          {
            kind: "list",
            items: [
              "Varispeed (the default) is a resample: 0.85× lowers the pitch by about 2.8 semitones along with the tempo, the classic slowed sound.",
              "Keep original pitch time-stretches instead, and Key shifts by whole semitones (−6 to +6). Both use the same stretch engine in the preview (in background workers on your device) and in the render, so they match.",
              "The beat is never key-shifted. It follows the speed like everything else.",
              "AI takes are conformed to the song before you hear them:",
            ],
          },
          {
            kind: "steps",
            items: [
              "Their tempo is measured and stretched to exactly 4 or 8 bars at the song's tempo.",
              "The first downbeat is found and aligned.",
              "The key is detected and shifted to the song's, except drums, and only when both keys are measured confidently.",
              "The loop edges get short fades, so it repeats without a click.",
              "Each take is saved losslessly for sample-accurate loops.",
            ],
          },
        ],
      },
      {
        id: "pro-mode",
        level: "pro",
        heading: "Pro mode: EQ, pan and punch",
        blocks: [
          {
            kind: "paragraph",
            text: "The Pro switch at the top of the Session (\"Show engineer tools: per-stem EQ, pan and punch\") adds a Pro strip under Space, Echo, and Tone in each stem's Effects row. Your device remembers the switch; turning it on or off never changes your remix.",
          },
          {
            kind: "definitions",
            items: [
              { term: "Low 200 Hz", description: "Low shelf, −12 to +12 dB in 0.5 dB steps. Weight and rumble." },
              { term: "Mid 1 kHz", description: "Peaking band (Q 0.707), −12 to +12 dB. Pushes a part forward or back." },
              { term: "High 4 kHz", description: "High shelf, −12 to +12 dB. Brightness and air." },
              { term: "Pan", description: "L 100 to C to R 100, an equal-power (sine/cosine) law. Mono stems are spread to both sides at full level first." },
              { term: "Punch", description: "Off to 100%: a compressor that evens out the stem's peaks and lifts it back up, so drums hit harder and vocals sit steadier. Higher settings squeeze more (up to about 6:1) and add up to +6 dB of makeup gain." },
            ],
          },
          {
            kind: "list",
            items: [
              "Double-click a slider to reset it to 0. Edits save automatically, and the preview and render use the same filters and the same compressor.",
              "Punch needs a browser that supports audio worklets to be heard in the preview. Where it can't play, the strip says so and your render still applies it.",
              "With Pro off, your EQ, pan and punch still play and render; a \"Pro\" badge on the row (\"Pro EQ/pan/punch active — turn on Pro to edit\") says so.",
              "Vibes keep Pro settings. No effects removes them with every other effect (Key and Keep original pitch stay). \"Reset to original\" clears everything.",
              "Pro mode is free for now and uses no credits.",
            ],
          },
        ],
      },
      {
        id: "grid-correction",
        level: "pro",
        heading: "Pro mode: fix the tempo and the first downbeat",
        blocks: [
          {
            kind: "paragraph",
            text: "Sections, the beat maker and AI parts all follow the song's bar grid, which comes from the measured tempo and first downbeat. When the measurement is off (the beat drifts, or bars start a little early or late), turn on Pro and correct it in the Grid panel under the Session.",
          },
          {
            kind: "definitions",
            items: [
              { term: "Tempo", description: "Type the BPM (30 to 300), or press Tap tempo along with the music at least four times; the median of your taps is used, rounded to 0.1 BPM." },
              { term: "First downbeat", description: "Where bar 1 starts. ±1 beat moves it a whole beat, ±10 ms nudges it finely." },
              { term: "Apply grid", description: "Saves the correction. The beat, AI parts and sections move to the new grid in the preview and in the render." },
              { term: "Use measured", description: "Goes back to the measured tempo and downbeat. The measurement itself is never changed." },
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/remix-studio-grid.png`,
              alt: "The Grid panel: 120.0 BPM measured, the tempo field set to 118.4 BPM, Tap tempo, the first downbeat nudged to 0.020 s with −1 beat, −10 ms, +10 ms and +1 beat buttons, and Apply grid.",
              caption: "Correcting the grid: a new tempo and a downbeat nudged 20 ms later, ready to apply.",
              width: 659,
              height: 188,
              source: LOCAL,
            },
          },
          {
            kind: "list",
            items: [
              "A new tempo can change how many sections the song has. Section edits that no longer fit play everywhere until you redo them.",
              "The grid can't be changed while you have unsaved edits, or after the remix is published.",
              "Grid correction is part of Pro mode, free for now and uses no credits.",
            ],
          },
        ],
      },
      {
        id: "cues-dj-version",
        level: "pro",
        heading: "Pro mode: cue loops and a DJ version",
        blocks: [
          {
            kind: "paragraph",
            text: "With Pro on, the Cues panel under the Session marks an intro loop and an outro loop in whole bars of the grid. Loop either one in the preview, then export a DJ version: your draft with each loop played again right after itself, so a DJ has room to mix in and out.",
          },
          {
            kind: "definitions",
            items: [
              { term: "from bar / for", description: "Where the loop starts and how long it is: 1, 2, 4, 8, 16 or 32 bars. Turning a loop on suggests the first or the last 8 bars." },
              { term: "DJ version plays it", description: "How many more times the DJ version plays the loop, 1 to 8. The panel shows how much time that adds." },
              { term: "Loop", description: "Loops that part of your arrangement in the preview. Stop loop (or Esc) ends it." },
              { term: "Export DJ version", description: "Downloads a zip with the DJ version as an MP3 and a .cues.json file that lists every downbeat and the cues: Mix in, the intro loop, the outro loop and Mix out." },
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/remix-studio-cues.png`,
              alt: "The Cues panel: Intro from bar 1 for 8 bars, played 2 more times, adding 32 seconds; Outro from bar 25 for 8 bars; Save cues and Export DJ version buttons.",
              caption: "An intro and an outro loop, each played twice more in the DJ version.",
              width: 659,
              height: 272,
              source: LOCAL,
            },
          },
          {
            kind: "list",
            items: [
              "Loops are inserted right after themselves, so the song keeps its own start and ending and every bar stays the same length.",
              "The DJ version is made from your current draft. After you change the arrangement, render the mix again so the loops land on the right bars.",
              "Like any export, it needs the export right on the source stems. Cues are part of Pro mode, free for now, and use no credits.",
            ],
          },
        ],
      },
      {
        id: "automation-lanes",
        level: "pro",
        heading: "Pro mode: automation lanes",
        blocks: [
          {
            kind: "paragraph",
            text: "Automation moves a stem's level or filter over the song: fade the vocals in, close a filter on the drums before the drop, open it again on bar 17. With Pro on, use the Automation panel under the Session.",
          },
          {
            kind: "list",
            items: [
              "Set points on whole bars. The sound glides in a straight line between points and holds before the first and after the last.",
            ],
          },
          {
            kind: "definitions",
            items: [
              { term: "Stem / Level / Filter", description: "Pick the stem and the lane to edit. The line shows the lane across the whole song, with the playhead." },
              { term: "Level", description: "From −24 dB (very quiet) to +6 dB, in half-dB steps." },
              { term: "Filter", description: "One DJ filter knob. Below the middle a low-pass closes and the stem gets darker (down to 200 Hz); above it a high-pass opens and the stem gets thinner (up to 2 kHz). The middle leaves the sound open." },
              { term: "Draw on the lane", description: "Click an empty spot on the line to add a point on that bar. Drag a point to move it; double-click it, or select it and press Delete, to remove it. With a point selected, the arrow keys move it one bar or one step (hold Shift for bigger steps)." },
              { term: "Add point at bar", description: "Adds a point at the bar under the playhead. Change its bar or value exactly on its row, or Remove it." },
              { term: "Save automation", description: "Saves the lanes; the render uses the saved lanes. The preview plays your changes as you make them." },
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/remix-studio-automation.png`,
              alt: "The Automation panel: the Bass stem's Level lane drawn as a line rising from −24 dB at bar 1 to 0 dB at bar 5, with its two points listed, Add point at bar 1, Clear lane and Save automation.",
              caption: "A level lane fading the bass in over the first four bars.",
              width: 659,
              height: 274,
              source: LOCAL,
            },
          },
          {
            kind: "list",
            items: [
              "Points sit on bars of the grid, so they follow a corrected tempo and your song shape. A point on a bar the song no longer has is skipped.",
              "\"Reset to original\" leaves automation alone; clear a lane in the panel.",
              "Automation is part of Pro mode, free for now, and uses no credits.",
            ],
          },
        ],
      },
      {
        id: "stem-export",
        level: "pro",
        heading: "Pro mode: export stems",
        blocks: [
          {
            kind: "paragraph",
            text: "Stems are the separate layers of your remix, each as its own file, so you can finish the arrangement in a DAW or play it as stems in a DJ set. With Pro on, tick Also render stems above Render mix, then render. When the draft is ready, use Export stems on its card to download a zip.",
          },
          {
            kind: "definitions",
            items: [
              { term: "What's in the zip", description: "One 24-bit FLAC file per layer: each source stem you can hear, the beat, and each AI part. A stems.json file lists them with the tempo and bar positions of the draft." },
              { term: "Before the master", description: "Each layer keeps its own settings: sections, speed and key, gain, EQ, pan, punch, automation, tone and echo. The shared Space reverb, fades, build-ups, master tone, warmth and loudness are left out, so the stems add up to your mix before mastering." },
              { term: "Lined up", description: "Every file starts at the same moment and has the same length, so they line up when you drop them into a project." },
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/remix-studio-stems.png`,
              alt: "The Drafts card with Publish on Resonate, Export audio and Export stems, the note that the draft carries an inaudible Resonate mark, and the note about what export needs on the source stems.",
              caption: "Export stems sits next to Export audio on a draft rendered with stems.",
              width: 709,
              height: 482,
              source: LOCAL,
            },
          },
          {
            kind: "list",
            items: [
              "Stems need the same export right as Export audio. Without it, the draft renders without stems and the card says why.",
              "Only Mix stems drafts have stems. An AI-generated draft is one piece of audio with no separate layers.",
              "Rendering stems is part of Pro mode, free for now, and uses no credits.",
            ],
          },
        ],
      },
      {
        id: "mashup",
        level: "pro",
        heading: "Pro mode: mashups of two tracks",
        blocks: [
          {
            kind: "paragraph",
            text: "A mashup plays stems of a second track over your remix. With Pro on, choose Add a second track in the Mashup panel, search and pick one.",
          },
          {
            kind: "list",
            items: [
              "Only tracks you can remix are listed: you hold a license on at least one of their stems, and their artist allows remixes.",
              "Track A, the first, leads: its tempo, bars, sections and cues stay. Track B is matched to it.",
            ],
          },
          {
            kind: "definitions",
            items: [
              { term: "Tempo ratio", description: "How much track B is sped up or slowed down, between 0.75 and 1.33. Match tempo sets it from the measured tempos, at half or double time when that is closer. Two tracks further apart than that can't be matched, and the panel says so." },
              { term: "Key shift", description: "Moves track B up or down by up to 6 semitones. The suggestion puts B in A's key, or in its relative major or minor." },
              { term: "B starts at bar", description: "The bar of track A where B's first bar lands. Bar 0 is A's first downbeat." },
              { term: "B's first downbeat", description: "Where B's first bar really starts, in seconds, when the measured one is off. Leave it empty to use the measured one." },
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/remix-studio-mashup.png`,
              alt: "The Mashup panel: track A Neon Drift leads, track B Low Tide by Mara Vale, a note about what track B needs to export, tempo ratio 1.2 taking B from 100 to 120 BPM, key shift +5 semitones as suggested, B starting at bar 4, and Apply.",
              caption: "Track B at A's tempo and key, starting on bar 4.",
              width: 659,
              height: 245,
              source: LOCAL,
            },
          },
          {
            kind: "list",
            items: [
              "Track B's stems join the session marked · B. Add more of them from Also on these tracks.",
              "The preview plays track B matched exactly as the render will, so what you hear is what you get.",
              "Each track keeps its own rights. You can publish only if both tracks allow it, and export only with the export right on both; the studio names the track that is missing it.",
              "A published mashup credits both songs and both artists, and its release page links to both. It is your release, not either artist's.",
              "Remove track B takes its stems and its settings out of the draft. Mashups are part of Pro mode, free for now, and use no credits.",
            ],
          },
        ],
      },
      {
        id: "shortcuts",
        level: "pro",
        heading: "Keyboard shortcuts",
        blocks: [
          {
            kind: "definitions",
            items: [
              { term: "Space", description: "Play or stop." },
              { term: "M", description: "Mute or unmute the row you're on." },
              { term: "S", description: "Solo the row you're on (preview only)." },
              { term: "Esc", description: "Clear the loop." },
              { term: "↑ / ↓", description: "In a section's ⋯ menu, move between entries; Esc closes it." },
            ],
          },
          {
            kind: "paragraph",
            text: "Shortcuts don't fire while you type in a text field or while a confirmation is open.",
          },
        ],
      },
      {
        id: "reproducibility",
        level: "pro",
        heading: "Reproducibility, lineage, and AI disclosure",
        blocks: [
          {
            kind: "list",
            items: [
              "Your remix is saved as a recipe, not as audio: arrangement, effects, song shape, beat, and AI parts, each with a version number. The same recipe always renders the same mix, and the version you rendered is recorded with each draft.",
              "The preview and the render are checked against each other by reference tests for effects, Pro EQ and pan, tempo and key, song shape, the beat, and AI part placement, so what you hear is what you get (apart from the preview limiter).",
              "On publish, the release records its lineage (the song and stems it came from) and an AI label derived from how it was made. A remix with AI parts is marked AI-assisted, with the instruments the AI played.",
            ],
          },
        ],
      },
      {
        id: "coming-next",
        level: "pro",
        heading: "Planned for Pro mode",
        blocks: [
          {
            kind: "callout",
            tone: "note",
            title: "Planned, not available yet",
            text: "More tools are planned for Pro mode: mashups of more than two tracks, and placing track B's sections on your song shape.",
          },
        ],
      },

      // ─────────────── Every level ───────────────
      {
        id: "glossary",
        heading: "Glossary",
        blocks: [
          {
            kind: "definitions",
            items: [
              { term: "Stem", description: "One part of a song on its own, like the vocals, drums, or bass." },
              { term: "Section", description: "A slice of the song (usually 8 bars) you can switch a part on or off in." },
              { term: "Block", description: "One section in your song shape. Repeating a section adds a block." },
              { term: "Pickup", description: "A short lead-in before the first full bar." },
              { term: "M / S", description: "Mute a row, or Solo it (hear it alone; not saved)." },
              { term: "All on / All off", description: "Switch every section of a row on or off." },
              { term: "Effects", description: "The row button (once labelled \"FX\") that opens Space, Echo, and Tone for one part." },
              { term: "Space", description: "Reverb: how big the room sounds, from Dry to Roomy." },
              { term: "Echo", description: "Repeats of the sound, in time with the song." },
              { term: "Tone", description: "Darker (softer highs) to Brighter (thinner lows)." },
              { term: "Warmth", description: "Gentle saturation that makes the sound thicker, from Clean to Warm." },
              { term: "Speed", description: "Slowed to Sped up. On its own, pitch follows speed." },
              { term: "Varispeed", description: "Changing speed and pitch together, like a record played faster or slower." },
              { term: "Keep original pitch", description: "Change the tempo without making voices higher or lower." },
              { term: "Key / semitone", description: "The song's musical home. A semitone is the smallest step up or down." },
              { term: "Vibe", description: "A one-click setting of the Speed, Space, Tone, and Warmth sliders." },
              { term: "Arrangement / Draft / Original", description: "What the transport plays: your live remix, your latest render, or the song as released." },
              { term: "Loop", description: "One section repeating while you work on it." },
              { term: "Volume", description: "How loud the studio plays on your device. Not saved to your remix." },
              { term: "Reset to original", description: "Clear every change except your drafts." },
              { term: "Pro", description: "The switch that shows per-stem EQ, pan and punch." },
              { term: "EQ", description: "Turning low, middle, or high frequencies up or down." },
              { term: "Pan", description: "Where a part sits between left and right." },
              { term: "Beat", description: "A drum pattern made in the studio, locked to the song's tempo." },
              { term: "AI part / take / lane", description: "One instrument an AI plays; each attempt is a take; the one you keep gets its own row (lane)." },
              { term: "Audition", description: "Hear a take playing along before you keep it." },
              { term: "Render", description: "Turning your remix into one finished audio file (a draft)." },
              { term: "Draft", description: "A rendered version of your remix." },
              { term: "Grounding / provenance", description: "Where a draft's sound came from, shown as a chip like \"Your stems only\"." },
              { term: "Remix license vs export right", description: "Remix license: drafts and publishing on Resonate. Export right: download, use elsewhere, and sell. It is no longer sold; it will take the artist's agreement." },
            ],
          },
        ],
      },
    ],
    appLinks: [
      { label: "Browse the catalog", href: "/catalog", description: "Open a release or stem to find its Remix button." },
      { label: "Browse stems", href: "/crates?tab=stems", description: "Collect a remix-tier stem to get started." },
      { label: "Your stems", href: "/library?tab=stems", description: "Remix the stems you already own." },
    ],
    related: ["marketplace-buy", "marketplace-sell", "create-ai-music", "rights-protection", "library-playlists"],
  },
];
