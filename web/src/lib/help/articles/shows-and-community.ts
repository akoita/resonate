import type { HelpArticle } from "../types";
import { SHOT, LOCAL_PUBLIC, LOCAL } from "./shared";

/** Shows, community, trust and safety. */
export const showsArticles: HelpArticle[] = [
  // ─────────────────────────── Resonate Shows ─────────────────────────────
  {
    slug: "shows-back",
    surfaces: ["showsPledging"],
    title: "Back a show (Resonate Shows)",
    summary:
      "Turn 'I'd go to that' into a real concert: signal demand and pledge funds into escrow that you can claim back if the show doesn't happen.",
    category: "shows",
    audiences: ["listener"],
    status: "partial",
    keywords: ["shows", "campaign", "pledge", "back", "fund", "escrow", "refund", "concert", "demand", "signal", "tickets", "fee", "share", "share campaign", "invite friends"],
    sections: [
      {
        id: "how-it-works",
        heading: "How Shows works",
        blocks: [
          {
            kind: "paragraph",
            text: "Pick an artist and a city and pledge toward the show. Your pledge is held in a secure public account until the show is booked. When enough fans join in, the artist's team sees real demand, not just likes. If the show isn't confirmed, refunds open automatically and every backer can claim their pledge back.",
          },
          {
            kind: "paragraph",
            text: "A campaign page links to the artist so you can listen before you pledge, and an artist's profile and release pages show a banner for any of their show campaigns that are still running.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/shows.png`,
              alt: "The Shows landing page headlined 'Fans bring the show.' with counts of campaigns and fans backing, above a grid of six campaign cards. Each card has banner art, a city chip, an Artist approved badge, the show title and venue, the amount raised against the goal with a progress bar, and the backers and days left.",
              caption: "Shows: browse live campaigns and see how much money each has gathered, how many fans have backed it and how long is left. Sample campaigns.",
              width: 1440,
              height: 1800,
              source: LOCAL_PUBLIC,
            },
          },
        ],
      },
      {
        id: "pledging",
        heading: "Signalling and pledging",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open a campaign to see its goal, deadline, backers, venue target, and the artist-approved terms.",
              "Pick a tier in the pledge card at the top of the campaign page (on mobile, the bottom Pledge bar jumps straight to it).",
              "Before signing, a confirmation step recaps your pledge amount and the refund and release terms, including how much a refund would return if a deposit was already paid to the artist — review it, then confirm.",
              "Approve the pledge with your passkey; it's held in escrow, not paid out yet.",
            ],
          },
          {
            kind: "paragraph",
            text: "With usage measurement allowed, the pledge card offers an optional Your city field: your city and a two-letter country code, or leave it blank. The artist sees only an anonymous count once enough fans share a city. Turn it off in Settings → Privacy.",
          },
          {
            kind: "paragraph",
            text: "Pledging opens once the artist has approved the campaign and its pledge account is set up. Until then the page says why backing isn't open yet: fans are still asking for it, it awaits approval, or the account is being set up.",
          },
          {
            kind: "list",
            items: [
              "A cancelled campaign, or one that missed its goal, says so and lets existing backers claim a refund.",
            ],
          },
          { kind: "subheading", text: "Fees, deposits and refunds" },
          {
            kind: "list",
            items: [
              "Some campaigns show a platform fee before you pledge. It is deducted from the artist payout only if the campaign succeeds and funds are released.",
              "The fee never comes out of a refund: if the campaign misses its goal, or is cancelled before any deposit goes to the artist, backers get 100% of their pledge back.",
            ],
          },
          {
            kind: "list",
            items: [
              "Some campaigns pay part of the money to the artist as a deposit once the booking is confirmed, to secure the venue. If the show is then cancelled, refunds share only what is left.",
              "The terms show the deposit share, and the page explains it above the pledge button: with a 10% deposit you'd get back about 90%. The confirmation step repeats it.",
              "Campaigns without a deposit show no warning: a refund is always your full pledge.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/show-campaign.png`,
              alt: "The 'Nadia Okoro in Paris' campaign page, open for pledges. A banner shows the show title, date and venue. Below are the campaign story, the amount raised against the goal with backers, days left and threshold, and a Back this show card with three tiers to pick from, a note on what a refund returns if a deposit was already paid, a Sign in to pledge button, and the platform fee note.",
              caption: "A campaign that is open for pledges: the show, its story, funding progress, the pledge tiers, the refund and fee terms, and the pledge button. Sample campaign.",
              width: 1440,
              height: 1500,
              source: LOCAL_PUBLIC,
            },
          },
        ],
      },
      {
        id: "sharing",
        heading: "Sharing a campaign",
        blocks: [
          {
            kind: "paragraph",
            text: "A campaign reaches its goal only if enough fans hear about it. The pledge card's Share this campaign row offers your device's share button, X, Facebook, Reddit and Copy link. The link opens the campaign, previewed with its picture.",
          },
          {
            kind: "paragraph",
            text: "After you pledge or join the city demand group, the page offers a message that fits, such as \"I want Nadia Okoro in Paris. Add your signal\" or \"I backed this campaign: 42% funded, 12 days left. If the show isn't booked, everyone is refunded automatically.\"",
          },
          {
            kind: "list",
            items: [
              "Nothing is posted until you choose a channel. On X or Reddit you can edit it first.",
            ],
          },
          {
            kind: "list",
            items: [
              "The message never includes your pledge amount, your tier, your receipt or your wallet.",
              "It never promises that the show or a ticket will happen. A message that says you backed the campaign always says that everyone is refunded automatically if the show isn't booked.",
              "Once a campaign is closed, cancelled or refunding, the message no longer asks anyone to back it.",
            ],
          },
        ],
      },
      {
        id: "trust",
        heading: "Trust & refunds",
        blocks: [
          {
            kind: "list",
            items: [
              "The fan-risk terms are approved by the artist and then locked — they can't be quietly changed after you pledge.",
              "The campaign page shows any success-only platform fee up front, including that it comes from the artist payout and never from failed-campaign refunds.",
              "Check it on the public ledger opens the account that holds the pledges, so anyone can see its code, payments and events.",
              "If the goal isn't met or the show isn't confirmed, refunds open automatically and you claim yours from the campaign page — no fee.",
              "If a campaign has a booking deposit and the show is cancelled after the deposit was paid to the artist, your refund is your share of what remains — the campaign page states the percentage before you pledge.",
              "A campaign page shows a badge (Fan request, Awaiting artist approval, or Artist approved) so you always know what stage you're backing.",
              "After a show is marked fulfilled, funds release only once a dispute window closes; while a dispute is under review, release stays paused. The campaign page shows the dispute status and the window's close date.",
            ],
          },
        ],
      },
    ],
    appLinks: [
      { label: "Browse Shows", href: "/shows", description: "Active fan-funded campaigns." },
      { label: "Featured campaign", href: "/shows/sennarin-paris", description: "Example: Sennarin in Paris." },
    ],
    related: ["shows-run", "smart-wallet", "community"],
  },
  {
    slug: "shows-would-come",
    title: "Say you would come to a show",
    summary:
      "Some show campaigns ask who would come before anything is paid. Say you would come, add your city if you like, and ask to be told when tickets or pledges open.",
    category: "shows",
    audiences: ["listener", "artist"],
    keywords: ["shows", "would come", "interest", "concert", "city", "demand", "notify", "tickets", "free"],
    sections: [
      {
        id: "saying-you-would-come",
        heading: "Saying you would come",
        blocks: [
          {
            kind: "paragraph",
            text: "When a show campaign is asking who would come, its page shows Would you come? instead of payment options. It costs nothing and needs no wallet. Sign in, type your city if you want to (we never guess it), choose whether to be told when tickets or pledges open, and choose I would come.",
          },
          {
            kind: "paragraph",
            text: "You can say it once per show. Choose Change to update your city or the reminder, or I changed my mind to take it back. Your choices are part of your data download and are deleted if you delete your account.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "What the artist sees",
            text: "The artist sees how many people would come and, for each city, how many people named it, but never who they are. A city appears only once enough people name it; smaller ones are counted together.",
          },
        ],
      },
      {
        id: "asking-who-would-come",
        heading: "Asking who would come (artists)",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open your draft campaign's page while signed in with the account that manages the artist.",
              "Under Who would come, choose Ask who would come and confirm. Fans with the link can now say they would come.",
              "Watch the count and the cities in the same place. Your Analytics page shows the same counts for each campaign under Who would come.",
              "When pledges are available on Resonate, choose Open pledges. Everyone who asked to be told gets a notice.",
            ],
          },
        ],
      },
    ],
    appLinks: [{ label: "Shows", href: "/shows", description: "Browse show campaigns." }],
    related: ["shows-run", "platform-notices"],
  },
  {
    slug: "shows-run",
    title: "Run a Shows campaign",
    summary:
      "Launch a fan-funding campaign for a city, set transparent terms, and confirm booking and fulfillment as demand turns into a real show.",
    category: "shows",
    audiences: ["artist", "operator"],
    status: "partial",
    keywords: ["shows", "create campaign", "edit draft", "draft campaign", "promoter", "booking", "fulfillment", "terms", "escrow", "campaign management", "artist", "fee", "payout", "verified human", "human verification", "eligible for payouts", "get paid"],
    sections: [
      {
        id: "create",
        heading: "Creating a campaign",
        blocks: [
          {
            kind: "steps",
            items: [
              "From Shows, choose Create campaign.",
              "Set the artist, city, goal, deadline, and the visual set fans will see.",
              "Define the fan-risk terms — what backers are promised and what happens if the show doesn't go ahead.",
            ],
          },
          {
            kind: "paragraph",
            text: "Until a campaign goes live it is a draft. Open its campaign page while signed in with the account that manages the artist and a Draft bar appears at the top with an Edit draft button. Only the campaign's artist and Resonate operators see it; fans can't pledge to a draft.",
          },
        ],
      },
      {
        id: "escrow-authority",
        heading: "Moving to escrow-backed funding",
        blocks: [
          {
            kind: "paragraph",
            text: "Open demand signals are low-friction and anyone can gather them. Escalating a campaign to authorized, escrow-backed pledging is an operator-reviewed step — and once that authority is granted, the artist-approved terms are locked so backers can trust them.",
          },
          {
            kind: "paragraph",
            text: "When a campaign has a platform fee, the management view shows the estimated net artist payout at the goal. The fee is charged only on successful release, so failed campaigns still refund backers in full.",
          },
          {
            kind: "paragraph",
            text: "Deadlines have to line up so the campaign can go live: the funding deadline must be in the future, and the booking deadline must fall after the funding deadline. The form flags a problem before you save.",
          },
          {
            kind: "paragraph",
            text: "Need to fix a locked term after authority is approved — for example a wrong deadline, and no one has backed the campaign yet? An operator revokes authority, which unlocks the terms for editing, then re-approves. Every step is recorded, so the correction is fully auditable.",
          },
          {
            kind: "paragraph",
            text: "Admin and operator accounts can use the Shows list filter to switch from the default actionable campaign view to all campaigns or to a specific status such as cancelled, refunds, or released. If a linked escrow campaign looks stale, operators can re-sync it from the chain to refresh the fee and escrow status shown to fans.",
          },
        ],
      },
      {
        id: "payout-eligibility",
        heading: "Getting paid: verified-human check",
        blocks: [
          {
            kind: "paragraph",
            text: "Before your account can be the destination for campaign money, it has to be eligible for payouts. This protects fans and keeps payouts going to real people.",
          },
          {
            kind: "list",
            items: [
              "Your account must pass the human-verification (personhood) check.",
              "Your catalog must have a release whose rights review allows payouts.",
              "There must be no open rights restriction on your catalog.",
            ],
          },
          {
            kind: "callout",
            tone: "tip",
            title: "Where to verify",
            text: "Run the human-verification check in Settings, Get paid, under Your artist payouts. If you open a campaign before you're eligible, the form shows exactly what's missing and the single step that unblocks it — so a submit never fails silently.",
          },
        ],
      },
      {
        id: "fulfillment",
        heading: "Booking & fulfillment",
        blocks: [
          {
            kind: "list",
            items: [
              "Confirm booking when the show is secured.",
              "Confirm fulfillment once the obligations are met.",
              "Remember: hitting the funding goal is a green light — it's separate from when funds are released.",
            ],
          },
        ],
      },
      {
        id: "disputes",
        heading: "Handling a dispute",
        blocks: [
          {
            kind: "paragraph",
            text: "Between booking confirmation and the final release of funds, an operator can raise a dispute if something looks wrong, such as a venue falling through. Backers then see that the final release is paused.",
          },
          {
            kind: "list",
            items: [
              "Resolving a dispute is recorded for the audit trail. It doesn't move money by itself: release always stays gated by the on-chain time-lock.",
            ],
          },
        ],
      },
    ],
    appLinks: [
      { label: "Shows", href: "/shows", description: "Browse and create campaigns." },
      { label: "Artist analytics", href: "/artist/analytics", description: "City demand and campaign prompts." },
    ],
    related: ["shows-back", "artist-analytics", "community"],
  },

  // ───────────────────────────── Community ────────────────────────────────
  {
    slug: "community",
    title: "Community: profiles, cohorts & artist rooms",
    summary:
      "Find your people through taste cohorts and city scenes, join artist and supporter rooms, and unlock holder benefits — all with privacy you control.",
    category: "community",
    audiences: ["listener", "artist"],
    status: "partial",
    keywords: ["community", "cohort", "rooms", "artist room", "holder benefits", "city scene", "discord", "profile", "supporters", "collectors", "badges", "supporter badge", "collector badge"],
    sections: [
      {
        id: "profile",
        heading: "Your community profile",
        blocks: [
          {
            kind: "paragraph",
            text: "Set up a community profile and decide exactly what's visible. Wallet, ownership, taste, and support details are hidden unless you choose to show them.",
          },
          {
            kind: "paragraph",
            text: "Supporter and collector badges are off until you turn them on in your community profile settings. Each type switches on or off on its own, and turning one off removes those badges at once.",
          },
          {
            kind: "definitions",
            items: [
              { term: "Supporter badges", description: "A Supporter of badge for each artist whose show campaign you back." },
              { term: "Collector badges", description: "A Collector of badge for each artist whose stems or moments you own." },
            ],
          },
          {
            kind: "list",
            items: [
              "A badge only names the artist: never what you paid or pledged, a refund, your wallet, what or how much you own, or which private rooms you're in.",
            ],
          },
          {
            kind: "list",
            items: [
              "A badge disappears by itself when what earned it ends: a campaign is refunded or cancelled, you sell what you owned, its time runs out, or a moderator bans or removes you from that artist's community.",
            ],
          },
        ],
      },
      {
        id: "cohorts",
        heading: "Taste cohorts & city scenes",
        blocks: [
          {
            kind: "paragraph",
            text: "Cohorts group listeners with similar taste; city scenes group fans by place. Both are opt-in and form only once enough people join. The Community page shows the ones you joined, then suggestions, as tiles.",
          },
          {
            kind: "list",
            items: [
              "Chips at the top show only genres, artists, scenes or shows. Show all opens a long group.",
              "Join a suggestion, or hide it if it's not for you.",
              "Press a tile, or Open, to see who's there, talk in its room, or leave.",
              "The page keeps itself up to date while open.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/community.png`,
              alt: "The Community page showing a Test Artist holder room perk ready to claim, filter chips for genres, artists, scenes and shows, and joined cohort tiles such as Groove Track listeners.",
              caption: "Community: claim your perks privately and browse your cohorts as tiles, joined first.",
              width: 1440,
              height: 1200,
              source: LOCAL,
            },
          },
        ],
      },
      {
        id: "rooms-benefits",
        heading: "Artist rooms & holder benefits",
        blocks: [
          {
            kind: "list",
            items: [
              "Join an artist's public room, or a holder room if you collected one of the artist's moments, own one of their stems, or hold a supporter role.",
              "See announcements and chat with other fans.",
              "Redeem holder benefits that artists set up for their supporters and collectors. An artist can reserve a benefit for fans who collected one of their moments.",
              "Some artists bridge announcements to Discord — look for their official invite.",
            ],
          },
        ],
      },
    ],
    appLinks: [
      { label: "Community", href: "/community", description: "Cohorts, rooms, and benefits." },
      { label: "Community settings", href: "/settings", description: "Profile and privacy controls." },
    ],
    related: ["settings-privacy", "shows-back", "artist-analytics"],
  },

  // ─────────────────────────── Trust & safety ─────────────────────────────
  {
    slug: "disputes",
    title: "Report content & disputes",
    summary:
      "Report content that uses your work without permission, impersonates someone or is unlawful, answer a notice about your own track, and follow ownership disputes.",
    category: "trust",
    audiences: ["listener", "artist", "curator", "operator"],
    status: "partial",
    keywords: ["dispute", "report", "report content", "takedown", "notice", "counter-notice", "copyright", "impersonation", "illegal content", "stolen", "misattributed", "evidence", "appeal", "curator", "juror", "moderation", "reputation", "leaderboard", "statement of reasons"],
    sections: [
      {
        id: "report",
        heading: "Reporting content",
        blocks: [
          {
            kind: "paragraph",
            text: "Anyone can report content, with or without an account, and no stake is needed. Use Report this release on a release page, Report this stem on a stem page, or Report content at the bottom of any page.",
          },
          {
            kind: "steps",
            items: [
              "Paste or keep the link to the release, then choose the track the notice is about.",
              "Choose the reason: copyright, impersonation, illegal content, or something else.",
              "Name the work concerned, explain what is wrong, and say who you are and how you are connected to the work.",
              "Give an email we can reach you at. If you are signed in with a confirmed notice address, it is filled in for you.",
              "Confirm the good-faith statement and choose Send notice.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/report-content.png`,
              alt: "The Report content page: a link to the content, a track picker, reason choices (copyright, impersonation, illegal content, something else), the work concerned and an explanation, then name, connection to the work, email, and a good-faith statement above a Send notice button.",
              caption: "The report form needs no account and no stake.",
              width: 1440,
              height: 1500,
              source: LOCAL,
            },
          },
          {
            kind: "paragraph",
            text: "You then see a reference. Keep it, and quote it if you write to us. When email is set up, we also email you the reference. An operator reviews every notice; nothing is removed before that review.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Too many notices at once",
            text: "To prevent abuse, one connection can send a limited number of notices per hour. If you see a message saying so, wait and try again, or write to us from the contact page.",
          },
        ],
      },
      {
        id: "answer-a-notice",
        heading: "If someone reports your track",
        blocks: [
          {
            kind: "paragraph",
            text: "The person who manages the release gets a Moderation notice when a report is filed. It names the track, the release and the reason, and says that nothing has been removed yet. It never shows who reported it, their contact details, or what they wrote.",
          },
          {
            kind: "paragraph",
            text: "Once an operator decides, you get a second notice: either the track and its stems were removed, or no action was taken. Both include the operator's reasons in plain words.",
          },
          {
            kind: "steps",
            items: [
              "Open the notice, or go to Notices about your tracks from the report page.",
              "Read the reason and, once decided, the operator's reasons.",
              "If you hold the rights, write a counter-notice explaining why the content should stay, such as the licence or agreement you hold, and send it. An operator reviews it.",
            ],
          },
        ],
      },
      {
        id: "ownership-disputes",
        heading: "Ownership disputes",
        blocks: [
          {
            kind: "paragraph",
            text: "Report stolen content, next to Report this release, opens the separate ownership dispute process, which needs an account and a stake. It is for authenticity claims judged by curators, and it only appears while publishing takes a deposit. Track those cases from the Disputes area.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/disputes.png`,
              alt: "The Dispute Center page with a reputation summary (upheld and rejected counts), tabs for My Reports, Against My Content, and Jury Duty, and a 'No reports filed yet' empty state.",
              caption: "The Dispute Center: your reports, claims against your content, and jury duty in one place.",
              width: 1440,
              height: 900,
              source: LOCAL,
            },
          },
        ],
      },
      {
        id: "appeals",
        heading: "Evidence & appeals",
        blocks: [
          {
            kind: "paragraph",
            text: "In an ownership dispute, both the reporter and the creator can submit evidence. Cases can be appealed, and decisions and any follow-up actions are recorded so the process stays transparent.",
          },
        ],
      },
      {
        id: "curators",
        heading: "For curators & operators",
        blocks: [
          {
            kind: "list",
            items: [
              "Operators review notices from the report form in Takedown Notices, in the admin part of the sidebar. Each notice shows every detail the reporter gave.",
              "Write a statement of reasons, then choose Uphold and remove or Do not uphold. The uploader sees your reasons, never the reporter's identity or words. Upholding asks for your passkey.",
              "Opening the queue and every decision are recorded in the audit log.",
              "Curators build reputation by reviewing ownership disputes well, reflected on the leaderboard.",
              "Operators can escalate an ownership dispute to a jury and finalize outcomes.",
              "Advisory AI hints can summarize a case, but enforcement is always a human decision.",
            ],
          },
        ],
      },
    ],
    appLinks: [
      { label: "Report content", href: "/report", description: "Send a notice about content on Resonate." },
      { label: "Notices about your tracks", href: "/report/respond", description: "See reports about your tracks and answer them." },
      { label: "Disputes", href: "/disputes", description: "Follow ownership disputes." },
    ],
    related: ["rights-protection", "platform-notices", "upload-music"],
  },
];
