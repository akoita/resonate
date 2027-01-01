import type { HelpArticle } from "../types";
import { SHOT, LOCAL_PUBLIC, LOCAL } from "./shared";

/** Collect and sell. */
export const marketArticles: HelpArticle[] = [
  // ─────────────────────────── Collect & sell ─────────────────────────────
  {
    slug: "marketplace-buy",
    surfaces: ["stemPurchases"],
    title: "Browse & collect stems",
    summary:
      "Preview and collect licensed audio stems from artists worldwide, choosing the license tier that fits how you'll use them.",
    category: "marketplace",
    audiences: ["listener", "producer"],
    keywords: ["marketplace", "buy", "collect", "stem", "official stems", "separated", "lossless", "wav", "flac", "stem source", "license", "personal", "remix", "commercial", "business use", "ask the artist", "licence request", "advert", "sync", "purchase", "checkout", "quick checkout", "standard checkout", "payment details", "x402", "receipt", "nft", "library", "my purchased stems", "my purchases", "where are my stems", "upgrade", "share", "share license"],
    sections: [
      {
        id: "browse",
        heading: "Browsing stems",
        blocks: [
          {
            kind: "paragraph",
            text: "Browse stems, a tab in Crates & Stems, lists individual stems — vocals, drums, bass, melody, and more — that artists have put up for sale. Filter by part or artist, sort, and preview before you buy.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/marketplace.png`,
              alt: "The stem browser titled 'Own the stems.' with a search bar, part filters (Vocals, Drums, Bass, Melody, Guitar, Piano), source, sort, artist and genre menus, and two rows of stem listing cards. Each card shows its cover art, the part, an Official or Separated (AI) badge, the days left, the license tiers on offer with their prices, the number left, and Add to crate and Buy now buttons.",
              caption: "Browse stems: filter by part, source or artist, and compare the license tiers, price and Official or Separated (AI) label on each card. Sample listings.",
              width: 1440,
              height: 1845,
              source: LOCAL_PUBLIC,
            },
          },
        ],
      },
      {
        id: "license-tiers",
        heading: "Choosing a license tier",
        blocks: [
          {
            kind: "paragraph",
            text: "Each listing is sold under a license tier that defines what you may do with it. When an artist offers a stem in several tiers, its card in Browse stems shows a button for each tier with its price; pick one to open checkout on that tier.",
          },
          {
            kind: "definitions",
            items: [
              { term: "Personal", description: "Listen and enjoy the stem for your own private use. Offered for Official stems only." },
              { term: "Remix", description: "Use the stem to create a remix — this is the tier that unlocks Remix Studio for that stem." },
              { term: "Business use", description: "Adverts, films, brands and other business uses have no fixed price. Choose Ask the artist at checkout or on the stem's page. See Business use: ask the artist." },
            ],
          },
          {
            kind: "callout",
            tone: "tip",
            title: "Buying to remix?",
            text: "Pick the Remix tier. A remix-tier purchase is what gives you permission to open the stem in Remix Studio.",
          },
        ],
      },
      {
        id: "business-use",
        heading: "Business use: ask the artist",
        blocks: [
          {
            kind: "paragraph",
            text: "Using a song in an advert, a film, for a brand or another business has no fixed price. You ask the artist, and the artist sets the terms and the price.",
          },
          {
            kind: "steps",
            items: [
              "At checkout or on the stem's page, find Business use: by request and choose Ask the artist.",
              "Say who is asking, what the project is and where it will be shown. Add an email address or a link if you want the artist to write to you; only the artist sees it.",
              "Send the request. You get a notice when the artist answers.",
              "Open Licence requests to read the answer: Open to discuss, with the artist's note, or Declined.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "A request is a message",
            text: "Sending one buys nothing and grants no right. Open to discuss means the artist is interested: you agree the terms with them directly. You can send 10 requests a day, and one at a time per song.",
          },
        ],
      },
      {
        id: "stem-sources",
        heading: "Official or Separated (AI)?",
        blocks: [
          {
            kind: "paragraph",
            text: "Every stem shows where its audio comes from: on its card, its page, the checkout and your receipt. The source decides what you can buy.",
          },
          {
            kind: "definitions",
            items: [
              { term: "Official", description: "The artist's own parts, uploaded as lossless WAV or FLAC and aligned with the published track. Buy it for personal use or for remix: you receive the lossless file." },
              { term: "Separated (AI)", description: "Resonate separated the stem from the published track with an AI model, named in the badge's tooltip. It is licensed for remix only: you use it in Remix Studio, and there is no file to download." },
            ],
          },
          {
            kind: "list",
            items: [
              "Use the source filter in Browse stems, or ask for official stems in a crate request, to see one kind only.",
              "Artists price the two kinds separately, so the same part can cost different amounts.",
              "An artist may offer official parts for only some stems, so a track can have an Official bass next to Separated (AI) drums.",
              "Bought a Separated (AI) stem as a download before? You keep it: the file stays in Library › Stems.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/stem-source-badges.png`,
              alt: "Browse stems with the source menu set to All sources. Three stem cards: Golden Road Vocals marked Official with a Personal license at 6 USDC, the same vocals marked Separated (AI) with a Remix license at 5 USDC, and Golden Road Bass marked Official at 4 USDC.",
              caption: "The same vocals part offered twice: as Official, the artist's own lossless file, and as Separated (AI), licensed for remix only. The source menu shows only one kind. Sample listings.",
              width: 1107,
              height: 625,
              source: LOCAL,
            },
          },
        ],
      },
      {
        id: "checkout",
        heading: "Paying",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open a listing and choose its license tier.",
              "Choose Quick checkout or Standard checkout when both are offered (see the table below). Both pay from your Resonate wallet.",
              "Prices show in dollars with the platform fee marked as included. Payment details shows the digital-dollar amount and network that actually pay.",
              "Choose how you want it delivered: Deliver now, which ends your 14-day right to withdraw once you tick the box, or Wait 14 days, which keeps it. Payment stays disabled until you choose. See Delivery and your right to withdraw.",
              "Confirm the total and pay from your wallet balance. Resonate disables payment if it cannot verify the current quote details.",
              "Approve with your passkey. Your stem and receipt appear in your wallet and library.",
              "If your stablecoin payments come from a separate payment wallet, one extra passkey prompt confirms the payment is yours, before anything is paid.",
            ],
          },
          {
            kind: "table",
            columns: ["Checkout", "Licenses", "You get"],
            rows: [
              ["Quick checkout", "Personal only, so Official stems", "The file right away."],
              ["Standard checkout", "Every license", "The stem in your library."],
            ],
          },
        ],
      },
      {
        id: "after-buying",
        heading: "Finding the stems you bought",
        blocks: [
          {
            kind: "paragraph",
            text: "Stems you buy live in Library › Stems. My purchased stems, at the top of Browse stems, always takes you there. A new purchase can take a few minutes to appear.",
          },
          {
            kind: "list",
            items: [
              "The confirmation offers View in your library, plus Open in Remix Studio for a Remix license. Done closes it.",
              "A Quick checkout purchase shows there once recorded through the marketplace; otherwise you get the file and a receipt to keep.",
              "A Separated (AI) stem shows a No file badge: its license is for Remix Studio, and it has nothing to download.",
            ],
          },
          {
            kind: "paragraph",
            text: "Each stem shows a badge with the license you hold: Personal, Remix, or Commercial (no longer sold; holders keep it). Use the filter to see only your remix-ready stems or only your personal ones. If you bought a stem at Personal and now want to remix it, choose Upgrade to Remix license on that stem to buy the Remix tier.",
          },
          {
            kind: "paragraph",
            text: "The confirmation also offers Share what you licensed: X, Facebook, Reddit, your device's share sheet or Copy link. The post is written for you, such as \"I licensed the vocals stem of “Night Drive” by Nadia Okoro on Resonate\", and links the stem's page.",
          },
          {
            kind: "list",
            items: [
              "Edit it before posting, or skip it. It never mentions what or how you paid, or your wallet.",
              "It says the artist keeps at least 85% only when the artist sold you the stem, not on a resale.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "A license stays with you",
            text: "A license you buy is yours to use and stays with your account. Resonate doesn't offer it for resale. Manage listings is for artists selling their own stems; your purchases are always in Library › Stems.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Browse stems", href: "/crates?tab=stems", description: "Browse and collect stems." },
      { label: "My purchased stems", href: "/library?tab=stems", description: "Stems you bought, with their licenses." },
      { label: "Licence requests", href: "/license-requests", description: "Requests you sent to artists, with their answers." },
    ],
    related: ["immediate-delivery-and-withdrawal", "smart-wallet", "remix-studio", "marketplace-sell", "library-playlists"],
  },
  {
    slug: "immediate-delivery-and-withdrawal",
    title: "Delivery and your right to withdraw",
    summary:
      "When you buy digital content you can have it right away and give up your 14-day right to withdraw, or wait and keep it. Here is what each choice means, where you make it, and how to see what you chose.",
    category: "marketplace",
    audiences: ["listener", "producer"],
    status: "partial",
    keywords: ["withdraw", "withdrawal", "14 days", "refund", "immediate delivery", "deliver now", "wait", "held", "download held", "consent", "cooling-off", "right of withdrawal", "mint", "collectible", "purchase confirmation", "subscription", "artist pro"],
    sections: [
      {
        id: "the-choice",
        heading: "The choice at checkout",
        blocks: [
          {
            kind: "paragraph",
            text: "As a consumer, you may withdraw from a distance purchase within 14 days. For digital content, that right ends only if you ask for delivery straight away and confirm you give it up. So before you pay for a stem, licence or collectible, checkout asks you to choose; nothing is selected for you.",
          },
          {
            kind: "steps",
            items: [
              "Choose Deliver now to have it as soon as your payment is confirmed. Tick the box to say you understand you lose your right to withdraw.",
              "Or choose Wait 14 days to keep your right to withdraw. We hold the delivery until 14 days after your purchase and then release it automatically.",
              "Pay. Your choice is recorded before any payment starts.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Things that cannot be undone",
            text: "Where delivery means something recorded on a blockchain, which cannot be reversed, only Deliver now is offered, and you must tick the box to continue.",
          },
        ],
      },
      {
        id: "withdraw-subscriptions-credits",
        heading: "Artist Pro, credit packs and withdrawing",
        blocks: [
          {
            kind: "definitions",
            items: [
              { term: "Artist Pro", description: "A service: you ask for it to start now and keep your 14-day right to withdraw. If you withdraw, you pay only for the service received and the rest is refunded. Checkout shows the renewal price and asks you to tick that box." },
              { term: "Credit packs", description: "The same two choices. Deliver now adds credits once payment is confirmed, giving up the right to withdraw for credits you use. Wait 14 days holds them; ask for them sooner from Usage & Billing." },
            ],
          },
          {
            kind: "steps",
            items: [
              "To withdraw from Artist Pro within 14 days of subscribing, or from a credit pack that is still on hold, open Settings, Usage & Billing. While you have that right, a Withdraw from a contract box lists what you can withdraw from and until when.",
              "Choose Withdraw from contract, type your name and choose the contract. The form says what will be refunded and where we send the confirmation. Nothing is filled in or chosen for you.",
              "Choose Continue, then Confirm withdrawal. Artist Pro ends straight away and you are refunded the price less the service you received; a held credit pack is cancelled and refunded in full.",
              "You get a Purchase notice repeating your statement and the time we received it (in UTC), also emailed if you have a confirmed contact email. The box then lists the withdrawal and how its refund is going.",
            ],
          },
          {
            kind: "list",
            items: [
              "For a held stem, licence or collectible, which is paid on-chain, write to us at the contact address in the Refund Policy for now.",
              "You can always withdraw by writing to us instead of using the button.",
            ],
          },
          { kind: "subheading", text: "Disputing a credit pack with your bank" },
          {
            kind: "list",
            items: [
              "While the dispute is open, that purchase's unused credits are paused, and a purchase on hold stays on hold.",
              "Bank refunds you: those credits are removed. Otherwise they come back.",
              "You get a Refund notice each time, and Usage & Billing shows the purchase as disputed.",
              "Writing to us first is faster: see the Refund Policy for the contact address.",
            ],
          },
        ],
      },
      {
        id: "held",
        heading: "When delivery is on hold",
        blocks: [
          {
            kind: "paragraph",
            text: "A held stem shows Download held until a date in your library, and downloading it before then explains when it will be released. A held licence does not unlock Remix Studio or export yet. A paid collectible is reserved for you straight away, so nobody else can take your edition, and it joins your collection on the date shown.",
          },
          {
            kind: "paragraph",
            text: "Changed your mind? Choose Deliver now next to a held stem. The same box asks you to confirm that you give up your right to withdraw.",
          },
          {
            kind: "paragraph",
            text: "Something you bought outside Resonate, or that an AI DJ session bought for you, has no recorded choice, so it is treated like Wait 14 days: it is released 14 days after the purchase unless you ask for it earlier.",
          },
        ],
      },
      {
        id: "confirmation",
        heading: "Your confirmation",
        blocks: [
          {
            kind: "paragraph",
            text: "Each choice is confirmed with a Purchase notice in your notifications, stating what you chose, the item, the date and time, and the version of the wording you saw. If you have a confirmed email address for notices, the same confirmation is emailed to you; Purchase notices are always emailed and cannot be switched off.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Draft wording",
            text: "The wording of this step is a draft that still has to be reviewed by a lawyer before it is used in production. It does not apply to payments made by AI agents on their own account, or to Shows pledges.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Library", href: "/library", description: "See which of your stems are held, and ask for delivery now." },
      { label: "Refund policy", href: "/refunds", description: "How refunds and the withdrawal right work." },
    ],
    related: ["marketplace-buy", "platform-notices", "punchline-drops"],
  },
  {
    slug: "marketplace-sell",
    title: "List & manage your stems",
    summary:
      "Put your stems up for sale under one or more license tiers, each with its own price and number of editions, and manage active, expiring, sold, and relistable listings from one workspace.",
    category: "marketplace",
    audiences: ["artist"],
    status: "partial",
    keywords: ["sell", "list", "listing", "official stems", "withdraw official stem", "remove official stem", "lossless", "wav", "flac", "upload stems", "mint", "manage listings", "relist", "cancel listing", "edit listing", "change price", "unlist", "stop selling", "expire", "price", "license tier", "several tiers", "multiple licenses", "editions", "personal", "remix license", "commercial license", "business use", "licence requests", "ask the artist", "advert", "sync", "marketplace", "payout", "verified human", "eligible for payouts", "get paid", "identity check", "kyc", "tax details", "legal name"],
    sections: [
      {
        id: "listing",
        heading: "Listing a stem",
        blocks: [
          {
            kind: "steps",
            items: [
              "From a stem on one of your releases, choose Mint & list (or List for sale on a stem you already minted). To list several stems of a release at once, select them and use batch Mint & list.",
              "Tick each license tier you want to offer: personal, remix, or both. A Separated (AI) stem offers remix only.",
              "For each tier, set the price per edition (prefilled from your catalog price when available) and how many editions to offer.",
              "Check the summary line, then confirm once. One confirmation creates every tier's listing.",
            ],
          },
          {
            kind: "paragraph",
            text: "Each tier is its own listing, and each sale gives the buyer one edition. If you don't hold enough editions for every tier, Resonate mints the missing ones in the same confirmation and says how many first.",
          },
          {
            kind: "list",
            items: [
              "Editions already offered in your other active listings of that stem don't count as free.",
              "In a batch, Official stems take every tier you tick and Separated (AI) stems take Remix only.",
              "A Personal listing of a Separated (AI) stem made earlier is hidden. If it is still open on the chain, Manage listings shows a note with Cancel listing to close it.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Only the stem's creator lists it",
            text: "Prices are in a stablecoin (a digital dollar such as USDC). A license someone buys stays with their account: Resonate doesn't offer it for resale.",
          },
          {
            kind: "paragraph",
            text: "Before you confirm, Resonate estimates what you receive after the current marketplace platform fee and the stem royalty. Those percentages come from the marketplace and listing data shown in the app.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Remix-tier listings power Remix Studio",
            text: "When you list a stem at the remix tier, buyers of that listing can open it in Remix Studio. In Browse stems, a stem offered in several tiers shows once, with a button per tier and its price.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Payouts need a verified account",
            text: "Because a sale sends money to you, minting a stem for sale requires a human-verified account and catalog rights that allow payouts. Where it's required, you also complete the identity check in Settings → Get paid (see Get paid below). If anything is missing, the app tells you what.",
          },
        ],
      },
      {
        id: "business-requests",
        heading: "Business use: answer requests",
        blocks: [
          {
            kind: "paragraph",
            text: "Business use of your music (adverts, films, brands) has no fixed price and no listing. People ask you, and you decide.",
          },
          {
            kind: "steps",
            items: [
              "A notice tells you when someone asks. Open it, or follow See requests under your stem prices, to reach Licence requests.",
              "Read who is asking, what the project is and where it will be shown.",
              "Write your answer if you like (your terms, your price, how to reach you), then choose Open to discuss or Decline. You answer each request once.",
            ],
          },
          {
            kind: "list",
            items: [
              "Open to discuss grants no right. You agree the terms and the price with the person directly.",
              "Resonate takes no payment for business use yet.",
              "A Commercial tier you listed earlier is hidden. If it is still open on the chain, Manage listings shows a note with Cancel listing to close it.",
              "People who already bought a Commercial license keep it.",
            ],
          },
        ],
      },
      {
        id: "get-paid",
        heading: "Get paid: the identity check",
        blocks: [
          {
            kind: "paragraph",
            text: "Before you can earn money, our payment provider checks who you are. It's a one-time check, the same whether buyers pay by card or in crypto. Listening never needs it.",
          },
          {
            kind: "steps",
            items: [
              "Open Settings → Get paid.",
              "Choose the country you live in. You can't change it afterwards.",
              "Choose Start identity check and complete the provider's form: legal name, ID document, tax details.",
              "You come back to Get paid. Unfinished? Choose Continue identity check.",
            ],
          },
          {
            kind: "table",
            columns: ["Status", "What it means"],
            rows: [
              ["In progress", "You started but haven't finished the provider's form."],
              ["Needs more", "The provider wants another document or detail. Selling is paused until then."],
              ["Verified", "You're done. Nothing else to do."],
              ["Not verified", "The provider refused the check. Contact support to review it."],
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "What Resonate keeps",
            text: "Your name, ID document, tax number and bank details go to the payment provider, not to Resonate. We keep only whether you're verified, your country and the dates.",
          },
        ],
      },
      {
        id: "official-stems",
        heading: "Adding official stems",
        blocks: [
          {
            kind: "paragraph",
            text: "Resonate separates every stem from your published track with an AI model, and shows those as Separated (AI). If you have the real parts, add them as official stems: with the song on the Upload page (Your own parts), or later on your release page.",
          },
          {
            kind: "table",
            columns: ["Stem", "You can sell", "The buyer gets"],
            rows: [
              ["Official", "Personal and Remix", "Your lossless file."],
              ["Separated (AI)", "Remix only", "Use in Remix Studio. No file."],
            ],
          },
          {
            kind: "steps",
            items: [
              "Open one of your published releases and find Official stems.",
              "Choose Upload official stems for a track and pick a WAV or FLAC file for each part you have (vocals, drums, bass, guitar, piano, other). One part is enough: you do not need the full set.",
              "Export every part from the same start point as the published track and at the same sample rate, without trimming silence.",
              "Resonate checks each part: its length against the track, that it isn't silent or louder than the whole track, and that its loudness over time follows the track's.",
              "Uploading every part the track is sold with? They must also add up to the published track.",
              "It names the part to fix in plain words, such as the wrong length or a fraction of a second late. Nothing is saved until every part passes.",
              "Price your Official and Separated (AI) stems separately in the stem prices below. A Separated (AI) stem has a remix price only. Resonate sets no minimum price.",
              "Under the prices, What you keep from each sale shows your share and the platform fee for each licence (per play, Remix) at the prices you set. You always keep at least 85% of a sale of your own stem.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/official-stems-panel.png`,
              alt: "The Official stems panel on a release page. Golden Road shows green Vocals and Bass chips, each with a × to withdraw it, and a Replace official stems button. Lantern Season has its upload form open: one row each for vocals, drums, bass, guitar, piano and other, with three files chosen (name and size, Change and remove buttons) and a purple Upload 3 parts button.",
              caption: "Official stems on your release page: a track with official vocals and bass on sale, and the upload form open on another track with three parts chosen. Sample data.",
              width: 991,
              height: 706,
              source: LOCAL,
            },
          },
        ],
      },
      {
        id: "official-stems-rules",
        heading: "Replacing and withdrawing official parts",
        blocks: [
          {
            kind: "callout",
            tone: "note",
            title: "A part replaces only its own type",
            text: "Uploading a vocals part replaces your earlier official vocals and leaves your other official parts on sale. A part that has already been minted cannot be replaced, so leave it out of the new upload. If a part is refused, nothing from that upload is saved and every part that failed is listed with its reason.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Withdrawing a part",
            text: "To take an official part off sale without uploading a new one, press the × on its chip in Official stems and confirm. Buyers who already licensed it keep their files, and a Separated (AI) stem of the same part stays licensed for remix. A part that has been minted cannot be withdrawn.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Only the release's own account can upload",
            text: "Official stems follow the same checks as the release itself: only an account that manages the release can add them, and not while the release is under rights review.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "What the checks cannot prove",
            text: "A single part cannot be matched to the track as exactly as a full set can, so the checks are tolerant: they catch a part that is the wrong length, too loud, or clearly early or late, and cannot always tell that a steady, quiet part belongs to the track. They are first-version limits and will be tuned.",
          },
        ],
      },
      {
        id: "manage",
        heading: "Managing your listings",
        blocks: [
          {
            kind: "paragraph",
            text: "Open Manage listings for a seller workspace that shows active, expiring, expired, sold, and cancelled listings with artwork and inventory summaries. You'll get reminders before listings expire.",
          },
          {
            kind: "list",
            items: [
              "Cancel an active or expiring listing with Cancel listing to stop selling it right away. You confirm once; the row shows Cancelling while it goes through, then Cancelled. Editions already sold are not affected, and if you close the confirmation nothing changes.",
              "Edit listing on its row changes a live listing's price, quantity, stablecoin or duration. Confirm once: the old listing closes and the new one goes live together, same license tier.",
              "An older listing priced in the network's own coin can't be bought. Relist it and type its price in the stablecoin.",
              "If you close the confirmation or anything fails, nothing changes and the listing stays on sale.",
              "Relist an eligible expired or cancelled listing in one step.",
              "Use batch relist to bring several listings back at once: select them, set the terms once, and confirm once (one confirmation for each group of up to 10 stems). Each listing keeps its license tier.",
              "If a group can't be relisted, you'll see which stems were not listed and why; stems in earlier groups stay listed, and you can retry the rest.",
              "Search your inventory and review what has sold.",
            ],
          },
        ],
      },
    ],
    appLinks: [
      { label: "Browse stems", href: "/crates?tab=stems", description: "Public stem listings." },
      { label: "Listings", href: "/artist/listings", description: "Your seller workspace and the Mint & list flow." },
      { label: "Licence requests", href: "/license-requests", description: "Business-use requests about your music, and your answers." },
    ],
    related: ["marketplace-buy", "upload-music", "artist-analytics"],
  },
];
