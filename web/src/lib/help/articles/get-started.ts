import type { HelpArticle } from "../types";
import { SHOT, STAGING, LOCAL_PUBLIC, LOCAL } from "./shared";

/** Get started: accounts, sign-in and the wallet. */
export const getStartedArticles: HelpArticle[] = [
  // ───────────────────────────── Get started ─────────────────────────────
  {
    slug: "getting-started",
    title: "Create your account & sign in",
    summary:
      "Sign up with your email address and a 6-digit code. No password, and your account comes with a built-in wallet.",
    category: "get-started",
    audiences: ["everyone"],
    keywords: ["sign up", "log in", "email code", "passkey", "password", "register", "account", "invitation", "invite code", "waiting list", "waitlist", "founding artist", "connect wallet", "sidebar", "navigation", "menu", "resize sidebar", "collapse sidebar", "icons", "face id", "fingerprint", "tips", "hints", "turn off tips", "show tips again", "help & tips"],
    sections: [
      {
        id: "what-you-need",
        heading: "What you need",
        blocks: [
          {
            kind: "paragraph",
            text: "You do not need a password, a seed phrase, or any crypto to start. A new account starts with your email address and a code we send you. Accounts made earlier with a passkey (Face ID, fingerprint or device PIN) still sign in with it.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Resonate never holds your key",
            text: "A passkey lives in your device's secure authenticator. An email account's key is held in secure hardware by our wallet provider and signs only for someone who proved the address with a code. Resonate sees neither.",
          },
        ],
      },
      {
        id: "create-account",
        heading: "Create your account",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open Resonate and select Create account in the top-right corner.",
              "Type your email address and choose Send code, then enter the 6-digit code we email you. No password. Required notices about your account (terms, account decisions, purchases) go to this address; change or remove it in Settings → Email notices.",
              "That's it — your account and a personal wallet (your 'smart account') are created together.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/connect-wallet.png`,
              alt: "A Resonate page asking you to sign in, with Sign in and Create account buttons in the top-right.",
              caption: "Most personal features ask you to sign in first. Create account makes your account; Sign in returns to an existing one.",
              width: 1440,
              height: 900,
              source: STAGING,
            },
          },
        ],
      },
      {
        id: "invitation",
        heading: "Signing up with an invitation",
        blocks: [
          {
            kind: "paragraph",
            text: "During the preview, new accounts are by invitation.",
          },
          {
            kind: "steps",
            items: [
              "Select Create account at the top of the page, or open your invitation link (it fills the code in for you).",
              "Confirm your address with the 6-digit code, then enter your invitation code when asked.",
            ],
          },
          {
            kind: "paragraph",
            text: "No code yet? In the same window, leave your email address, say whether you listen or make music, and join the waiting list. A confirmation appears in the window and is emailed to you. We only use the address to write to you about your invitation, and you can ask for it to be removed at any time.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Founding artists",
            text: "Artist profiles are by invitation too. If you received a founding-artist code, use it when you sign up, or enter it on the artist set-up page if you already have an account. Founding artists can invite a few listeners of their own from Settings, under Artist.",
          },
        ],
      },
      {
        id: "sign-in-again",
        heading: "Signing in again",
        blocks: [
          {
            kind: "paragraph",
            text: "Choose Sign in. Use the same way in as when you created the account: the same email address, or the same passkey.",
          },
          {
            kind: "list",
            items: [
              "Email: type your address and the code we send. The same address always opens the same account.",
              "Passkey: choose Sign in with a passkey and pick yours from the list your device shows.",
              "In a browser you used before, the window offers the account used last; another account is one line below.",
              "New device, several accounts or a lost passkey: see Sign in on any device, and if you lose one.",
            ],
          },
          {
            kind: "callout",
            tone: "tip",
            title: "Browse before you sign in",
            text: "You can explore Discover, the catalog, Browse stems in Crates & Stems, and Shows campaigns without signing in. You'll be asked to sign in only when you save, buy, pledge, or upload.",
          },
        ],
      },
      {
        id: "finding-your-way",
        heading: "Finding your way",
        blocks: [
          {
            kind: "paragraph",
            text: "The sidebar keeps to what you use most:",
          },
          {
            kind: "table",
            columns: ["Group", "Items"],
            rows: [
              ["Everyone", "Home, Catalog (everything published on Resonate), AI DJ, Player, Library (your playlists are inside), Sonic Radar once it has discoveries, Shows, Drops, Crates & Stems, Community and, last, Create with AI. In December and January, Resonance joins after Library."],
              ["For artists", "Upload, My catalog (your own releases), Listings and Analytics."],
              ["At the bottom", "Settings and this User Guide."],
            ],
          },
          {
            kind: "list",
            items: [
              "Your account chip, in the top bar and at the bottom of the sidebar, shows your artist or profile name (or Your account) and opens your account. Sign out sits beside it in the top bar.",
              "On a wide screen, drag the sidebar's right edge to resize it, or past the edge to fold it to icons. Double-click the edge, or use the button beside the logo, to fold or open it. Hover an icon for its name.",
              "Your choice is remembered on this device.",
            ],
          },
        ],
      },
      {
        id: "language",
        heading: "Language",
        blocks: [
          {
            kind: "paragraph",
            text: "Resonate follows your browser's language: English, or French as a preview. Some screens and this guide are still in English, and Steer the DJ and Ask the DJ understand English only.",
          },
          {
            kind: "steps",
            items: [
              "Open Settings → Language, or use the language menu at the bottom of any page (no sign-in needed).",
              "Choose English or Français. The page reloads in that language, which stops playback.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            text: "Your choice is saved in this browser for a year, in a cookie that holds only the language code.",
          },
        ],
      },
      {
        id: "tips",
        heading: "Tips along the way",
        blocks: [
          {
            kind: "paragraph",
            text: "Now and then, a small Tip card points out something easy to miss, right where you can use it: selecting several tracks, dropping tracks on a playlist, queueing a card without opening it, or looping a passage.",
          },
          {
            kind: "list",
            items: [
              "Each tip appears once, and never more than one a day.",
              "Got it closes it, Learn more opens the guide, and Turn off tips stops them.",
            ],
          },
          {
            kind: "paragraph",
            text: "To turn tips back on, or to see the ones you already closed again, open Settings › Help & tips. Tips are remembered in this browser only; Resonate never records which ones you saw.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Open Resonate", href: "/", description: "The Discover home page." },
      { label: "Your wallet", href: "/wallet", description: "See the account that was created for you." },
    ],
    related: ["sign-in-and-lost-device", "smart-wallet", "troubleshooting"],
  },
  {
    slug: "legal-privacy-refunds",
    title: "Terms, privacy & refunds",
    summary:
      "Read who operates this Resonate instance, what you agree to, how your data is handled, and when an escrow pledge is refundable.",
    category: "account",
    audiences: ["everyone"],
    keywords: ["terms", "privacy", "refund", "imprint", "legal notice", "contact", "legal", "data", "escrow", "pledge"],
    sections: [
      {
        id: "before-signing-up",
        heading: "Before signing up",
        blocks: [
          {
            kind: "paragraph",
            text: "The sign-up area links the Terms, Privacy Policy and Refund Policy. You can open every document without an account. The Legal notice says who runs the instance you are using and how to reach them.",
          },
        ],
      },
      {
        id: "privacy-controls",
        heading: "Your privacy controls",
        blocks: [
          {
            kind: "paragraph",
            text: "Optional product analytics are your choice. No answer means no optional collection. Settings under Privacy lets you change that choice, download your data, or request account deletion with a 30-day period to change your mind.",
          },
          {
            kind: "callout",
            tone: "warning",
            title: "Some public records are permanent",
            text: "Resonate cannot erase a confirmed public-blockchain transaction. It stays public, with your wallet address. The Privacy Policy explains this limit before you publish or buy.",
          },
        ],
      },
      {
        id: "escrow-refunds",
        heading: "Escrow pledge refunds",
        blocks: [
          {
            kind: "paragraph",
            text: "A campaign that misses its goal, or is cancelled before any artist release, refunds your full pledge, with no platform fee. If a deposit was already released, you get your proportional share of what remains in escrow.",
          },
          {
            kind: "list",
            items: [
              "Claim it from the campaign with the wallet that pledged. We never take a fee from a refund. The network may charge a small cost when we can't cover it for you.",
              "Not claimed yet? Resonate reminds you in your notifications when refunds open, after 7 days and after 30 days, with a link.",
            ],
          },
        ],
      },
    ],
    appLinks: [
      { label: "Terms of Service", href: "/terms", description: "The agreement for using this Resonate instance." },
      { label: "Privacy Policy", href: "/privacy", description: "Collection, retention, rights and permanent-data limits." },
      { label: "Refund Policy", href: "/refunds", description: "Refund conditions for pledges and other purchases." },
      { label: "Legal notice", href: "/imprint", description: "Operator identity, hosting and contact details." },
    ],
    related: ["getting-started", "settings-privacy", "download-your-data"],
  },
  {
    slug: "platform-notices",
    title: "Platform notices",
    summary:
      "Messages from Resonate itself: policy and terms changes, incidents, and notices about your account or content. They appear in your notifications and stay until you read them, and you can also get them by email.",
    category: "account",
    audiences: ["everyone", "operator"],
    status: "partial",
    keywords: ["notice", "announcement", "policy change", "terms change", "incident", "outage", "moderation", "removed", "banned", "bell", "banner", "email", "email notices", "unsubscribe", "confirm email", "welcome email", "release live", "service email", "add email at sign-up"],
    sections: [
      {
        id: "where-notices-appear",
        heading: "Where notices appear",
        blocks: [
          {
            kind: "paragraph",
            text: "Notices appear in the notification bell when you are signed in, each labelled with its category: Policy, Terms, Incident, Moderation, Account, Refund or Purchase. A policy, terms or incident notice also shows as a bar at the top of the app until you dismiss it. Dismissing it marks it read; it stays in your notifications.",
          },
          {
            kind: "paragraph",
            text: "Notices are kept, so you still see one that was sent while you were away or before you signed up. Read state is yours alone and follows your account, not your device.",
          },
        ],
      },
      {
        id: "email-notices",
        heading: "Get notices by email",
        blocks: [
          {
            kind: "paragraph",
            text: "If you sign in with an email code, notices already go to that address. If you sign in with a passkey, you can add one. It is never used for marketing, and every notice stays in the app either way.",
          },
          {
            kind: "list",
            items: [
              "It links the address to your account, and so your wallet, in our records only: never shown publicly or put on-chain.",
              "Removing it here stops the emails and doesn't change how you sign in. It stays removed until you add an address again.",
            ],
          },
          {
            kind: "steps",
            items: [
              "To add or change it, open Settings and choose Email notices.",
              "Enter your address and choose Send confirmation.",
              "Open the link in the email we send. It works for 24 hours; if it expires, choose Resend confirmation.",
              "Once it is confirmed, choose which kinds of notice to receive by email.",
            ],
          },
        ],
      },
      {
        id: "email-offers",
        heading: "When we offer to add one",
        blocks: [
          {
            kind: "paragraph",
            text: "If your account has no address, Resonate offers once, right after you create it: Send confirmation link, or Skip for now. A small card may also offer it:",
          },
          {
            kind: "list",
            items: [
              "At the top of Settings, on the Upload page for artists, and on Home the first time.",
              "After you pledge to a show (so we can tell you if a refund is owed), and after your first listing.",
              "When an account or refund notice has sat unread for a few days.",
            ],
          },
          {
            kind: "paragraph",
            text: "Add an email goes ahead; Skip or Not now dismisses it, and that moment isn't offered again on this browser. Nothing is ever blocked, and you can add an address later in Settings.",
          },
        ],
      },
      {
        id: "email-choices",
        heading: "Which notices are emailed",
        blocks: [
          {
            kind: "paragraph",
            text: "Nothing is emailed to an address until you confirm it; signing in with an emailed code counts as confirming. Changing the address means confirming the new one, and until you do, notices reach you in the app only. Remove the address in the same place at any time.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Required notices",
            text: "Terms, Account, Purchase and Your account notices are always emailed to a confirmed address, marked Required, and can't be switched off. To stop them, remove your address; you still see them in the app.",
          },
          {
            kind: "list",
            items: [
              "They are legal notices, explain why we acted on your account, confirm a delivery choice you made when buying, or concern your own account and music.",
            ],
          },
          {
            kind: "definitions",
            items: [
              { term: "Welcome", description: "Sent once, after you confirm your address for the first time." },
              { term: "Your release is live", description: "Sent once per release, when it finishes processing and is listed on Resonate." },
              { term: "A sign-in method was added or removed", description: "Sent each time the ways into your account change. If you didn't make the change, open Settings → Sign-in methods and secure your mailbox and devices." },
              { term: "A notice concerns your track", description: "Sent when someone files a report or takedown notice about something you uploaded, and when it is decided." },
            ],
          },
          {
            kind: "paragraph",
            text: "Every other email has a link at the bottom to stop that kind of notice. Opening the link shows a button, and nothing changes until you choose Stop these emails. Your mail app may also offer its own unsubscribe button. You can switch the kind back on in Settings.",
          },
          {
            kind: "paragraph",
            text: "If emails to your address bounce, or the address reports one as unwanted, we stop sending to it and say so in Settings. Add a different address to start again.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Rolling out",
            text: "Email notices are being switched on environment by environment. If the Email notices section says they are not available yet, notices still reach you in the app.",
          },
        ],
      },
      {
        id: "moderation-notices",
        heading: "If a moderator acts on your content",
        blocks: [
          {
            kind: "paragraph",
            text: "When a moderator removes a community message you posted, or removes or bans you from a room after reviewing a reported message, you get one Moderation notice: the room, what was done and the reason category. Never the reporter's words or moderator notes.",
          },
          { kind: "subheading", text: "Reports about your tracks" },
          {
            kind: "steps",
            items: [
              "The release's manager gets a Moderation notice that a report was received, before anything is decided.",
              "Upheld: the track and stems are removed, and a second notice gives the reason and the operator's reasons. Not upheld: a notice says no action was taken.",
            ],
          },
          {
            kind: "list",
            items: [
              "Notices never show who reported or what they wrote.",
              "Answer with a counter-notice from Notices about your tracks.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Appeals",
            text: "There is no in-app appeal for community moderation yet. Disputes about a track or release use the dispute center instead.",
          },
        ],
      },
      {
        id: "sending-notices",
        heading: "Sending a notice (operators)",
        audience: "operator",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open Notices in the sidebar (operators and admins only).",
              "Pick a category (Policy, Terms or Incident) and an audience: everyone, or listeners, artists, operators or admins.",
              "Write a title and message. Add the date a change takes effect if there is one.",
              "Preview the bar people will see, then choose Review and send and confirm.",
              "If your passkey asks you to confirm, do so. Sending a broadcast needs a fresh confirmation, valid for a few minutes, so you may be asked only once for several actions.",
            ],
          },
          {
            kind: "paragraph",
            text: "For an outage, start from a Service status template (Slow or partly down, Outage or Resolved). An Incident notice to everyone also shows on the sign-in screen. Choose End now on a sent broadcast to stop showing it at once.",
          },
          {
            kind: "callout",
            tone: "warning",
            title: "Sent notices cannot be recalled",
            text: "A broadcast reaches everyone in its audience, including people who sign up later, and cannot be edited. It is also emailed to people in that audience who confirmed an email address and have not switched that kind of notice off. Never include personal data in a broadcast.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Email notices", href: "/settings?section=email", description: "Add, confirm or remove your address, and choose which notices to receive." },
      { label: "Notices (operators)", href: "/admin/notices", description: "Compose a broadcast and see the ones already sent.", audience: "operator" },
      { label: "Dispute center", href: "/disputes", description: "Disputes about a track or release." },
    ],
    related: ["legal-privacy-refunds", "getting-started", "contact-support"],
  },
  {
    slug: "account-suspension",
    title: "If your account is suspended or closed",
    summary:
      "What a suspension or closure means, what still works while it lasts, how you are told, and how to appeal. For operators: how to suspend, lift or close an account.",
    category: "account",
    audiences: ["everyone", "operator"],
    status: "partial",
    keywords: ["suspended", "suspension", "account closed", "banned", "restricted", "403", "appeal", "refund", "operator", "admin", "accounts"],
    sections: [
      {
        id: "what-it-means",
        heading: "What a suspension means",
        blocks: [
          {
            kind: "paragraph",
            text: "If Resonate suspends your account, a bar at the top of the app says so, and you get an Account notice in your notifications. The notice gives the reason category (for example a terms violation, fraud, abuse or a rights infringement) and the end date if there is one. It never includes the operator's private notes.",
          },
          {
            kind: "paragraph",
            text: "While you are suspended you cannot make changes: uploading, listing, buying, pledging, posting and similar actions are refused with a message that your account is suspended. A suspension with an end date lifts by itself on that date. A closed account stays restricted for good.",
          },
        ],
      },
      {
        id: "what-still-works",
        heading: "What still works",
        blocks: [
          {
            kind: "list",
            items: [
              "Signing in and reading your own data and notices.",
              "Claiming any refund you are owed. A suspension never traps your money.",
              "Listening to music. While restricted, your plays don't count: nothing is added to play counts, rankings or recommendations.",
              "Starting an AI DJ session or asking for new picks is paused until the restriction ends. You can still stop a running session.",
              "Downloading your data and asking for your account to be deleted.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Wallet limits",
            text: "Resonate restricts what you can do through the app. Anything you sign directly from your own wallet happens on the network and is outside Resonate's control.",
          },
        ],
      },
      {
        id: "appeal",
        heading: "How to appeal",
        blocks: [
          {
            kind: "paragraph",
            text: "There is no in-app appeal yet. To contest a suspension or closure, contact support using the details on the Legal notice page, and quote the date in your notice.",
          },
        ],
      },
      {
        id: "closing-accounts",
        heading: "Suspending or closing an account (admins)",
        audience: "operator",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open Users in the sidebar, search for the person by user id, wallet address or artist name, and open their record. Only admins see the controls.",
              "Pick a reason category. For a suspension, optionally set an end date; leave it empty for no end date.",
              "Add an internal note if useful. It is kept in the audit record only and is never shown to the person.",
              "Before closing, say whether the closure is for a serious or repeated breach of the terms. If it is not, the person's unused days of Artist Pro and their unspent bought credits are refunded to their card.",
              "Choose Suspend, Lift suspension or Close account, and confirm. Suspending and closing also ask you to confirm with your passkey; lifting a suspension does not. The person is sent a notice at once.",
            ],
          },
          {
            kind: "callout",
            tone: "warning",
            title: "Closing and erasure",
            text: "Closing an account cannot be undone from this page. You can also schedule erasure of the person's data after the normal 30-day grace period; the person cannot cancel an erasure an operator scheduled. You cannot suspend or close your own account or another admin's.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Users (admins)", href: "/admin/users", description: "Find a person, open their record, and suspend, lift or close their account.", audience: "operator" },
      { label: "Legal notice", href: "/imprint", description: "How to reach support to appeal." },
    ],
    related: ["platform-notices", "download-your-data", "delete-your-account", "admin-users"],
  },
  {
    slug: "admin-users",
    title: "Finding people and opening their record (operators)",
    summary:
      "For admins and operators: see how many people use Resonate, find one person, check when they last used the app and what they have done, and open their record. Admins can suspend or close an account from there.",
    category: "account",
    audiences: ["operator"],
    status: "partial",
    keywords: ["users", "directory", "people", "operator", "admin", "last active", "last sign-in", "inactive", "search", "suspend", "audit log", "user record", "passkey", "confirm", "step-up", "pro", "artist pro", "grant pro", "plan", "billing", "reconciliation", "month end", "stripe", "refunds", "invoices", "csv", "remix mark", "watermark", "leak", "detect", "invitations", "invite code", "waiting list", "founding artists", "catalog access", "restricted artists", "request access", "preview measures", "activation", "retention", "feature use", "connected assistants", "agent wallet", "claude", "codex", "revoke assistant"],
    sections: [
      {
        id: "who-can-use-it",
        heading: "Who can use it",
        blocks: [
          {
            kind: "paragraph",
            text: "Admins and operators can open Users in the sidebar. Admins can also suspend or close an account from a person's record; operators can read everything but cannot change an account. For anyone else, staff pages don't exist: the address shows Page not found.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Partly available",
            text: "This is the first version. The list and the record work, but a confirmed contact address for each person, more filters and an export are not there yet.",
          },
        ],
      },
      {
        id: "overview",
        heading: "The overview",
        blocks: [
          {
            kind: "paragraph",
            text: "The tiles at the top show how many people there are, how many joined in the last 7 and 30 days, how many were active in the last day, 7 days and 30 days, and how many accounts are suspended or closed. People whose data has been erased are not counted.",
          },
          {
            kind: "paragraph",
            text: "Someone counts as active when they signed in or used the app. The app records this at most once an hour for each person, and shows it to the day only, so it is a good guide but not a minute-by-minute log.",
          },
        ],
      },
      {
        id: "catalog-access",
        heading: "Catalog access (admins)",
        blocks: [
          {
            kind: "paragraph",
            text: "Catalog access in the sidebar decides who sees which artists. A restricted artist's music is shown only to approved accounts, admins, operators and the artist's own account.",
          },
          {
            kind: "table",
            columns: ["To", "Do this"],
            rows: [
              ["Hide an artist from everyone else", "Choose Restrict on their row."],
              ["Hide every artist there is today", "Choose Restrict all current artists. Artists created later stay open."],
              ["Answer a request", "Choose Approve or Decline. It takes effect within a minute, and the account gets a bell notice."],
              ["Take access back", "Choose Revoke on an approved row."],
            ],
          },
        ],
      },
      {
        id: "finding-someone",
        heading: "Finding someone",
        blocks: [
          {
            kind: "steps",
            items: [
              "Type a user id, a wallet address or an artist name in the search box and choose Search. Use at least 2 characters.",
              "Narrow the list with Status, Role and Activity. Activity can show people who were active recently or people with no activity for 30, 90 or 180 days; people who never used the app after joining count as having no activity.",
              "Sort by when people joined, last signed in or were last active, newest or oldest first.",
              "Use Previous and Next to move through the pages. The address in your browser keeps your search and filters, so you can share the view or come back to it.",
              "Choose a person to open their record.",
            ],
          },
          {
            kind: "paragraph",
            text: "Role Agent wallet means an account on the agent allowlist. Assistants that listeners connected, such as Claude, are not accounts: see Connected assistants below.",
          },
          {
            kind: "paragraph",
            text: "Each row shows the wallet or artist name, roles, status, when they joined, last signed in and were last active, and how many purchases, pledges and releases they have.",
          },
          {
            kind: "list",
            items: [
              "Email addresses are not shown in the list. Only admins see a person's address, in their record.",
              "Possible duplicate means another account exists for the same wallet written with different capital letters. Those are being merged, so check both before acting on one.",
            ],
          },
        ],
      },
      {
        id: "the-record",
        heading: "A person's record",
        blocks: [
          {
            kind: "list",
            items: [
              "Identity: user id, wallet address, owner address, account type, network, how many passkeys they have, and when they joined and last signed in.",
              "Account status: whether the account is active, suspended or closed, the reason category, the end date of a suspension and when it last changed.",
              "Activity: counts of purchases, pledges and releases, how many notices they received, and their latest few of each.",
              "Plan (admins): whether the person has Pro, each grant with its dates and note, and the controls to grant or revoke it.",
              "Operator activity: a list of the times someone opened this record or changed the account, newest first.",
            ],
          },
          {
            kind: "callout",
            tone: "warning",
            title: "Opening a record is logged",
            text: "Every time you open a person's record, Resonate keeps a private log entry with who opened it and when. The same goes for suspending, lifting a suspension and closing. Internal notes are never part of the log. Only open a record when you have a reason to.",
          },
        ],
      },
      {
        id: "changing-an-account",
        heading: "Suspending or closing an account (admins)",
        audience: "operator",
        blocks: [
          {
            kind: "paragraph",
            text: "A person's record is the one place to change their account; there is no separate Accounts page.",
          },
          {
            kind: "steps",
            items: [
              "Pick a reason category. Optionally set an end date and add an internal note.",
              "Choose Suspend, Lift suspension or Close account, and confirm.",
              "The person is sent a notice at once, and the record reloads with the change in its operator activity.",
            ],
          },
        ],
      },
      {
        id: "granting-pro",
        heading: "Granting Pro (admins)",
        audience: "operator",
        blocks: [
          {
            kind: "paragraph",
            text: "Admins can give a founder, a partner or someone they are helping the Artist Pro plan until a date. Operators who are not admins don't see grants.",
          },
          {
            kind: "steps",
            items: [
              "On the person's record, in Plan, pick the last day of Pro.",
              "Choose Operator grant or Promotion, and say why in the note.",
              "Choose Grant Pro and confirm with your passkey.",
            ],
          },
          {
            kind: "list",
            items: [
              "A grant that is active or hasn't started can be revoked from the same list. It stays there, marked revoked.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "What a grant changes today",
            text: "Pro tools (Remix Studio Pro mode, Crate Digger Pro, the cockpit's demand cards) are free for everyone for now. A grant changes what the plan says, not what the person can do: Usage & Billing shows Pro (granted) with its last day.",
          },
          {
            kind: "list",
            items: [
              "Granting and revoking go in the audit log with the grant's id and kind, never the note.",
              "The note stays on the grant, and the person gets it if they download their data.",
            ],
          },
        ],
      },
      {
        id: "confirming-with-your-passkey",
        heading: "Confirming with your passkey (admins and operators)",
        audience: "operator",
        blocks: [
          {
            kind: "paragraph",
            text: "Actions that can't easily be undone ask you to prove it's really you: your passkey (or wallet) opens a prompt and you approve it. After that, similar actions work without another prompt for about five minutes.",
          },
          {
            kind: "table",
            columns: ["Area", "Actions that ask"],
            rows: [
              ["Accounts", "Suspend or close an account, grant credits, grant or revoke Pro, decide a management transfer recovery."],
              ["Messages", "Send a broadcast notice; remove a message or member in community moderation."],
              ["Shows and money", "Confirm a booking, confirm a show was delivered, resolve a dispute, mark an x402 refund as sent."],
              ["Maintenance", "Delete or reset data, re-run the chain indexer."],
            ],
          },
          {
            kind: "list",
            items: [
              "Reviews, queues, anything read-only, and anything you can easily set back don't ask.",
            ],
          },
          {
            kind: "list",
            items: [
              "If you dismiss the prompt, nothing is changed and nothing is sent.",
              "The confirmation only works for the account that gave it, for these actions, for a few minutes. It does not extend how long you stay signed in.",
              "Each accepted or refused confirmation appears in the audit log.",
            ],
          },
        ],
      },
      {
        id: "invitations",
        heading: "Invitations and the waiting list",
        blocks: [
          {
            kind: "paragraph",
            text: "Open Invitations in the sidebar to create codes for new accounts. Choose listener or founding artist, how many times the code can be used and when it expires. The code is shown once: copy it and send it yourself. Codes that are no longer needed can be revoked.",
          },
          {
            kind: "paragraph",
            text: "The page also shows founding-artist places taken and the waiting list. Invite emails one person a single-use code with a sign-up link. Remove takes someone off the list when they ask. Export saves the list as a spreadsheet. New sign-ups show in your notifications bell, and the list updates by itself.",
          },
        ],
      },
      {
        id: "audit-log",
        heading: "The admin audit log (admins)",
        audience: "operator",
        blocks: [
          {
            kind: "paragraph",
            text: "Open Audit Log in the sidebar for one list, newest first, of what operators did. Filter by what happened and by outcome (done or refused). Nothing in it can be edited or removed here.",
          },
          {
            kind: "list",
            items: [
              "Opening a person's record or a session's agent events, account suspensions and closures, notices, and every passkey confirmation.",
              "Credit grants and dismissals, Pro grants, takedowns, artist claim and recovery reviews, show reviews and disputes, rights and trusted-source reviews, refunds, wallet changes, community moderation, indexer resets and maintenance runs.",
              "Opening the queues that show people's details.",
              "Using wider access on pages people use for their own data: reading someone else's wallet, collection or notifications, opening an artist's analytics, managing their show campaign. Using your own data is not logged.",
            ],
          },
          {
            kind: "callout",
            tone: "warning",
            title: "What it holds",
            text: "Each entry names who acted, what they did, who it was about and when. It holds reason categories, counts and identifiers, never internal notes or the text of a notice. Entries are kept as audit history; when a person's account is erased, they remain only under a replaced identifier. Operators who are not admins cannot open the audit log.",
          },
        ],
      },
      {
        id: "billing-reconciliation",
        heading: "Monthly billing reconciliation (operators)",
        audience: "operator",
        blocks: [
          {
            kind: "paragraph",
            text: "Billing Reconciliation, in the sidebar, shows one month of money in one place for closing the books. The totals at the top, per currency, tie out against Stripe's balance report for the same month.",
          },
          {
            kind: "list",
            items: [
              "It covers credit packs bought, refunded, or paid but never credited; generation credits people hold; and paid Artist Pro invoices.",
            ],
          },
          {
            kind: "steps",
            items: [
              "Open Billing Reconciliation. It starts on last month, because that is the month you normally close. Choose another month from the list to look back; the current month is in the list too, marked in progress.",
              "Read the checks at the top. Each green mark means a figure ties out; a yellow one means look closer before relying on the numbers.",
              "Scroll for the details: what is held back for packs not yet credited, the pooled balance of bought and free credits, the Artist Pro allowance, and a table each for purchases, refunds, packs that need review and subscription invoices.",
              "Choose Download CSV on a section to save it as a spreadsheet, named with the month and the section. Choose Download JSON at the top to save the whole report as you see it.",
            ],
          },
          { kind: "subheading", text: "What the checks mean" },
          {
            kind: "table",
            columns: ["Check", "Meaning"],
            rows: [
              ["In progress", "The month hasn't ended, so totals can change. Run it again once it's over."],
              ["Does not balance", "Opening figure plus movements doesn't equal the closing figure. Don't use that section until it's explained."],
              ["Ledger and account balances differ", "The credit movement record and the balances people see disagree. Ask engineering before relying on the credit balance."],
              ["Need review", "Someone paid for a credit pack and never got the credits. Decide each one before closing the month."],
              ["Card disputes", "Payments disputed with a bank, with the amount Stripe took back, its fee and anything returned."],
              ["Without a recorded charge amount", "No charged amount was saved, so the total may be short. Check it in Stripe."],
            ],
          },
          {
            kind: "list",
            items: [
              "A disputed credit pack pauses its unused credits until the bank decides. A disputed Artist Pro payment pauses Pro for that period. Other disputes are listed only.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "What it shows",
            text: "Identifiers, amounts, codes and dates only: no names, email addresses or notes. An operator's reason for a credit grant shows only as operator grant. Opening a month or downloading a section goes in the audit log.",
          },
          {
            kind: "list",
            items: [
              "The Artist Pro allowance is shown apart: it comes with the plan and isn't owed to anyone.",
              "Every number comes from dated records, so a past month gives the same figures every time.",
            ],
          },
        ],
      },
      {
        id: "agent-session-events",
        heading: "What the AI DJ decided in a session (admins)",
        audience: "operator",
        blocks: [
          {
            kind: "paragraph",
            text: "Open DJ Session Events in the sidebar and enter a session id to see what the DJ did, oldest first.",
          },
          {
            kind: "list",
            items: [
              "Which tracks it picked, in what order, and whether the AI model or the rules chose them.",
              "The reason code, and how many picks matched what the listener asked for.",
            ],
          },
          {
            kind: "callout",
            tone: "warning",
            title: "What you see, and what is logged",
            text: "Identifiers, decisions, counts and reason codes only: never what the listener typed, the model's wording or track titles. Operators who are not admins can't open the page.",
          },
          {
            kind: "list",
            items: [
              "Opening a session is logged with who and when, and shows in the listener's record under operator activity.",
              "Events are kept as long as other analytics events, then removed.",
            ],
          },
        ],
      },
      {
        id: "connected-assistants",
        heading: "Connected assistants (admins and operators)",
        audience: "operator",
        blocks: [
          {
            kind: "paragraph",
            text: "Connected assistants, in the sidebar, lists the outside assistants (Claude, Codex and others) that listeners allowed to act for them. For each one:",
          },
          {
            kind: "list",
            items: [
              "How many listeners allow it now, and how many connections ended.",
              "Which permissions listeners allowed, with how many listeners allowed each.",
              "Tool calls, errors and refused calls per tool over 7, 30 or 90 days, and when it was last used.",
            ],
          },
          {
            kind: "paragraph",
            text: "Counts only: the page never shows which listener connected an assistant. Assistants nobody has connected are hidden until you choose Show unused registrations.",
          },
          {
            kind: "callout",
            tone: "warning",
            title: "Revoke for everyone (admins)",
            text: "Revoke for everyone takes the assistant's access away from every listener at once, after your passkey confirms it. Its next call fails. Listeners can connect it again, so use it to stop an assistant that misbehaves, then follow up. The action is recorded in the admin audit log.",
          },
        ],
      },
      {
        id: "remix-mark-check",
        heading: "Checking a clip for the remix mark (admins)",
        blocks: [
          {
            kind: "paragraph",
            text: "Remixes rendered on Resonate carry an inaudible mark. When audio that looks like one turns up where it shouldn't, check it:",
          },
          {
            kind: "steps",
            items: [
              "Open Remix Mark Check in the sidebar.",
              "Upload a clip, 30 seconds or more if you can.",
              "Wait a few seconds, or several minutes for a long or sped-up, pitch-shifted or time-stretched clip. You can leave and find the result under Recent checks.",
            ],
          },
          {
            kind: "paragraph",
            text: "A match shows the remix project and render, when it was rendered, the source track, each stem's licence on record at the time and the creator's account. Attach it to a dispute, release or track, where it shows as a remix mark match.",
          },
          {
            kind: "callout",
            tone: "warning",
            title: "What a match does and does not show",
            text: "A match shows which render the audio came from, not who shared it: the creator may have passed it on, or had it taken. Read it with the render's licence record and the project's export history before deciding anything.",
          },
          {
            kind: "list",
            items: [
              "No match isn't proof either: heavy editing, a pitch or tempo change, or a remix made before marking was on can leave nothing to find.",
            ],
          },
          {
            kind: "paragraph",
            text: "The clip itself is not kept after the check. Each check, each result you open and each match you attach is written to the admin audit log.",
          },
        ],
      },
      {
        id: "preview-measures",
        heading: "Preview measures (admins)",
        blocks: [
          {
            kind: "paragraph",
            text: "Preview Measures, in the sidebar (admins only), shows for a period you choose:",
          },
          {
            kind: "list",
            items: [
              "Artists who joined with an invitation, and how many published within 14 days.",
              "Listeners who joined, and how many came back in each of their first four weeks.",
              "People using each feature per week.",
              "Support requests and the median time to an answer, uploads refused by a limit, and reports received.",
              "Declared AI use: how the tracks added and the tracks played split between no AI, partly AI, fully AI-generated and not declared.",
            ],
          },
          {
            kind: "paragraph",
            text: "Counts from 1 to 4 show as \"fewer than five\", and a percentage appears only when its group has at least five people. Listener activity comes from product analytics, so it counts only people who allowed it. Opening the page is recorded in the admin audit log.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Users (operators)", href: "/admin/users", description: "The overview, search and filters, and each person's record." },
      { label: "Connected assistants (operators)", href: "/admin/assistants", description: "Assistants listeners connected, their permissions and tool calls; admins can revoke one for everyone.", audience: "operator" },
      { label: "DJ Session Events (admins)", href: "/admin/agent-sessions", description: "Look up one AI DJ session and see what it decided.", audience: "operator" },
      { label: "Audit Log (admins)", href: "/admin/audit", description: "See what operators did, newest first.", audience: "operator" },
      { label: "Billing Reconciliation (operators)", href: "/admin/billing-reconciliation", description: "Open one month of credit pack payments, credits and Artist Pro invoices, and download each section.", audience: "operator" },
      { label: "Remix Mark Check (admins)", href: "/admin/remix-mark-check", description: "Upload a clip and see whether it came from a remix rendered here.", audience: "operator" },
      { label: "Preview Measures (admins)", href: "/admin/preview-measures", description: "Activation, retention, feature use, support and reports for a period.", audience: "operator" },
      { label: "Listeners' Own Music (admins)", href: "/admin/listener-uploads", description: "Room used by listeners' own music; block a listener from adding more, or take their copies offline.", audience: "operator" },
    ],
    related: ["account-suspension", "platform-notices", "settings-privacy"],
  },
  {
    slug: "sign-in-and-lost-device",
    title: "Sign in on any device, and if you lose one",
    summary:
      "How the sign-in window works, how to keep several accounts apart, how to add, change or remove email sign-in on a passkey account, and what to do when a device is lost.",
    category: "account",
    audiences: ["everyone"],
    status: "partial",
    keywords: ["change email sign-in", "remove email sign-in", "replace email", "lost mailbox", "sign in", "log in", "lost device", "lost phone", "stolen phone", "lost passkey", "new phone", "new device", "new laptop", "recover account", "recovery", "account recovery", "locked out", "can't sign in", "email code", "sign-in code", "passkey", "several accounts", "two accounts", "switch account", "another account", "forget this account", "shared computer", "add email sign-in", "sign-in methods", "second way in"],
    sections: [
      {
        id: "ways-in",
        heading: "Your ways in",
        blocks: [
          {
            kind: "table",
            columns: ["Way in", "How you sign in", "Keep safe", "On a new device"],
            rows: [
              ["Email code", "Type your address, then the 6-digit code we email you. No password.", "Your mailbox: a strong password and two-step verification.", "Works anywhere. The same address always opens the same account."],
              ["Passkey", "Face, fingerprint or device PIN.", "The device or password manager that holds the passkey.", "Works where your passkey syncs, such as iCloud Keychain or Google Password Manager."],
              ["Passkey and email", "Either one opens the same account.", "Both: either one can sign in and pay.", "The email code works anywhere."],
            ],
          },
          {
            kind: "paragraph",
            text: "Settings → Sign-in methods shows which ways in your account has.",
          },
          {
            kind: "callout",
            tone: "warning",
            title: "A passkey alone can be lost",
            text: "If the passkey is your only way in and every device holding it is gone, the account and its wallet can't be recovered yet. Add email sign-in now: see Add email sign-in to a passkey account.",
          },
        ],
      },
      {
        id: "sign-in-window",
        heading: "The sign-in window",
        blocks: [
          {
            kind: "paragraph",
            text: "Sign in and Create account open the same window. Email comes first; a passkey opens only when you choose it.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/sign-in-window.png`,
              alt: "The Sign in to Resonate window. Under the title, New to Resonate? with a Create account link. Then Last time on this browser with a Continue as k•••@example.org button and a Forget this account on this browser link. Below, Use another account with an Email address field and Send code. At the bottom, Have a passkey? with Sign in with a passkey, and Lost your passkey or device?",
              caption: "The account used last comes first. Any other account is one line below.",
              width: 488,
              height: 751,
              source: LOCAL_PUBLIC,
            },
          },
          {
            kind: "definitions",
            items: [
              { term: "New to Resonate? Create account", description: "The line under the title. It switches the window to account creation; Already have an account? Sign in switches back." },
              { term: "Continue as… / Continue with your passkey", description: "Opens the account this browser used last. Email sends a new code; a passkey asks your device." },
              { term: "Use another account", description: "Type any other address to get a code for it." },
              { term: "Sign in with a passkey", description: "Your device lists the passkeys saved for Resonate. Pick the one for your account. Each new passkey is named with the date it was made." },
              { term: "Forget this account on this browser", description: "The window stops offering that account here. Use it on a shared computer." },
              { term: "Lost your passkey or device?", description: "A short reminder of what to try. The full steps are in Lost a device below." },
            ],
          },
          {
            kind: "list",
            items: [
              "No code after a minute? Check your spam folder, then choose Send a new code.",
              "The first passkey sign-in in a new browser asks twice: once to find the passkey, once to sign in. After that, once.",
            ],
          },
        ],
      },
      {
        id: "several-accounts",
        heading: "Several accounts on one browser",
        blocks: [
          {
            kind: "list",
            items: [
              "Each email address opens its own account, and an address can open only one account.",
              "The window offers the account used last. To open another, choose Sign out first, then Sign in, and use Use another account or Sign in with another passkey.",
              "Both accounts stay separate: library, wallet and settings never mix.",
              "Finished on a computer that isn't yours? Sign out, then choose Forget this account on this browser the next time the window opens.",
            ],
          },
        ],
      },
      {
        id: "add-email",
        heading: "Add email sign-in to a passkey account",
        blocks: [
          {
            kind: "paragraph",
            text: "A second way in means a lost passkey no longer loses your account. It takes about two minutes.",
          },
          {
            kind: "steps",
            items: [
              "Sign in with your passkey and open Settings → Sign-in methods.",
              "Choose Add email sign-in, type your address and choose Send code.",
              "Enter the 6-digit code and choose Continue.",
              "Approve once with your passkey. Keep the page open for up to a minute while the email is added to your account.",
              "Done: the page lists Email code next to your passkey. Choose Sign in, type that address and use the code to check it.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/sign-in-methods.png`,
              alt: "Settings, Sign-in methods: one passkey with the date it was added and its last sign-in, a warning that the passkey is the only way into the account, and an Add email sign-in button.",
              caption: "Settings → Sign-in methods on an account with only a passkey.",
              width: 706,
              height: 502,
              source: LOCAL,
            },
          },
          {
            kind: "list",
            items: [
              "Use an address no other Resonate account signs in with. One that already opens an account is refused before your passkey is asked.",
              "This address is a way in. Your address for notices (Settings → Email notices) is separate and is not a way in.",
            ],
          },
        ],
      },
      {
        id: "change-email",
        heading: "Change or remove the email way in",
        blocks: [
          {
            kind: "paragraph",
            text: "On a passkey account, your passkey approves any change to the email way in. Sign in with your passkey first, then open Settings → Sign-in methods.",
          },
          {
            kind: "definitions",
            items: [
              { term: "Use another email", description: "Your passkey removes the current address, then you add the new one as in Add email sign-in. Until you finish, your passkey is the only way in." },
              { term: "Remove email sign-in", description: "The code stops opening your account and your passkey becomes the only way in." },
            ],
          },
          {
            kind: "list",
            items: [
              "Each change takes one approval with your passkey and up to a minute. Keep the page open.",
              "We send you a notice for every change, so you would notice one you did not make.",
              "Lost the mailbox? Sign in with your passkey and choose Use another email.",
            ],
          },
        ],
      },
      {
        id: "new-device",
        heading: "Signing in on a new device",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open Resonate and choose Sign in.",
              "Email: type your address and the code we send.",
              "Passkey: choose Sign in with a passkey. If your device lists none, sign in to the same password manager on it first, or use your phone to scan the code your computer shows.",
            ],
          },
        ],
      },
      {
        id: "lost-device",
        heading: "Lost a device",
        blocks: [
          {
            kind: "table",
            columns: ["Your account signs in with", "What to do"],
            rows: [
              ["Email code", "Sign in on any other device with your address and a new code. Change your mailbox password if the lost device was signed in to it."],
              ["A passkey that syncs", "Sign in on another device signed in to the same password manager. The passkey is there."],
              ["Passkey and email", "Choose Sign in, type your email address and use the code. Your account and wallet are unchanged."],
              ["Only a passkey that doesn't sync", "The account can't be recovered yet. Resonate never holds your passkey, so support can't restore it either."],
            ],
          },
          {
            kind: "list",
            items: [
              "First, lock or erase the lost device with its maker's find-my service. Resonate can't sign out another device yet.",
              "Approving a payment still needs your passkey or a signed-in email session, so lock the device quickly.",
              "Found it again? Nothing to undo: sign in as usual.",
            ],
          },
        ],
      },
      {
        id: "limits",
        heading: "Not available yet",
        blocks: [
          {
            kind: "list",
            items: [
              "A waiting period before a change to your ways in takes effect, with a way to cancel it. For now a change applies at once, and you get a notice.",
              "Signing out other devices from Settings.",
              "Google sign-in.",
              "Quick checkout when signed in with email. The standard checkout works.",
            ],
          },
        ],
      },
    ],
    appLinks: [
      { label: "Sign-in methods", href: "/settings?section=sign-in", description: "See your ways in, and add, change or remove email sign-in." },
      { label: "Email notices", href: "/settings?section=email", description: "The address for required notices, separate from sign-in." },
    ],
    related: ["getting-started", "smart-wallet", "troubleshooting"],
  },
  {
    slug: "smart-wallet",
    surfaces: ["wallet"],
    title: "Your wallet",
    summary:
      "Every account comes with a wallet, opened the way you sign in. It shows your balance in dollars and holds the money you use to back shows, buy stems, receive payouts and place stakes.",
    category: "account",
    audiences: ["everyone", "listener", "artist"],
    keywords: ["wallet", "smart account", "balance", "test money", "welcome money", "get my test money", "account menu", "sign out", "usdc", "stablecoin", "gas", "funding", "deposit", "recovery", "passkey", "budget cap", "erc-4337", "stake", "claim stake", "withdraw stake"],
    sections: [
      {
        id: "overview",
        heading: "What the wallet is for",
        blocks: [
          {
            kind: "paragraph",
            text: "Your wallet is the account Resonate created when you signed up. You approve each action the way you sign in (passkey or email code), so there are no separate keys to back up.",
          },
          {
            kind: "list",
            items: [
              "It holds your balance, receives artist payouts, pays for stems and pledges, and tracks any stakes.",
              "Open it from your name at the bottom of the sidebar: Profile, Wallet, Settings and Sign out.",
              "The top shows one balance in dollars. The address and how it is secured are under Technical details.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/wallet.png`,
              alt: "The Wallet page showing a Test money badge, Your balance in dollars, and a Start here card with three steps and a Get my test money button.",
              caption: "The Wallet page: your balance in dollars at the top, then what to do with your test money.",
              width: 1440,
              height: 900,
              source: STAGING,
            },
          },
        ],
      },
      {
        id: "test-money",
        heading: "Test money on the preview",
        blocks: [
          {
            kind: "paragraph",
            text: "On the preview, the wallet holds test money, marked with a Test money badge. It has no real value, so you can try everything: back a show, and get it back if the show doesn't happen. Every new account receives a welcome amount once, and a Start here card on the Wallet page explains what to do with it.",
          },
          {
            kind: "callout",
            tone: "tip",
            title: "No welcome money yet?",
            text: "Press Get my test money on the Wallet page. If you publish first, Resonate gets it for you before it records your release. If the day's welcome money has all been handed out, try again the next day or follow the steps on the page to get some yourself, for free.",
          },
          {
            kind: "paragraph",
            text: "Need more? The Get more test dollars card on the Wallet page lets you top up yourself for free. Copy your address, open Circle's test faucet at faucet.circle.com, pick USDC and the Base Sepolia network, paste your address under Send to, and press Send. Come back and refresh your balance. Circle hands out test dollars every couple of hours.",
          },
        ],
      },
      {
        id: "funding",
        heading: "Adding funds",
        blocks: [
          {
            kind: "paragraph",
            text: "Resonate settles payments in stablecoins (a digital dollar such as USDC) so prices stay steady. Add funds from the Wallet page, then your balance is ready for stem purchases and Shows pledges.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Network fees",
            text: "Some actions, such as publishing a release, cost a small network fee. On the preview, your free test money covers it. If your account runs out, the page tells you and shows how to get more. Where the Wallet page says we pay the network fee, buying, pledging and refunds need no fee money.",
          },
        ],
      },
      {
        id: "security",
        heading: "Security & recovery",
        blocks: [
          {
            kind: "list",
            items: [
              "Signer — the way you sign in (passkey or email code) is what approves transactions.",
              "Recovery — add a second way in (Settings → Sign-in methods → Add email sign-in) so a lost passkey doesn't lose your wallet. See Sign in on any device, and if you lose one.",
              "Spending caps — when you let an AI agent spend on your behalf, you set a budget cap it can never exceed.",
            ],
          },
        ],
      },
      {
        id: "stakes",
        heading: "Stakes",
        blocks: [
          {
            kind: "paragraph",
            text: "Once you have placed a stake on a release, My Stakes appears here: funds locked to back the authenticity of your music. Each row shows the deposit in the currency paid (usually a stablecoin such as USDC), when it was placed, and its status. See Rights & content protection.",
          },
          {
            kind: "list",
            items: [
              "Claimable on <date> — the escrow is still running. You can take your stake back from that date.",
              "Claim — the escrow has ended. Press Claim and approve with your passkey; the stake returns to your wallet in the asset you paid it in (ETH or USDC). Nobody at Resonate has to act.",
              "On hold: under dispute — the release was reported, so the stake is held while the dispute is open. It becomes claimable again if the dispute is rejected or inconclusive.",
              "A hold never lasts more than 180 days past the end of escrow: from the date shown, you can claim even if the dispute is still open.",
              "Claim date pending — the claim date for an older stake has not been recorded yet. Your deposit is safe and the Claim button appears once it is.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "If a dispute is upheld",
            text: "When a dispute finds the content was misattributed, the stake is slashed instead of returned: part goes to the reporter and part to the treasury. That is why a stake cannot be claimed while a dispute about it is open.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Open your wallet", href: "/wallet", description: "Balance, test money, stakes, and technical details." },
    ],
    related: ["getting-started", "sign-in-and-lost-device", "marketplace-buy", "shows-back", "rights-protection"],
  },
];
