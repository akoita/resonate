import type { HelpArticle } from "../types";
import { SHOT, LOCAL_PUBLIC, LOCAL } from "./shared";

/** Account, privacy and connected apps. */
export const accountArticles: HelpArticle[] = [
  // ────────────────────── Account, wallet & privacy ───────────────────────
  {
    slug: "settings-privacy",
    title: "Settings & privacy controls",
    summary:
      "Manage your profile, notifications, library sources, and exactly how your listening shapes recommendations.",
    category: "account",
    audiences: ["everyone", "listener"],
    keywords: ["settings", "privacy", "profile", "notifications", "taste memory", "preferences", "opt out", "cohorts", "data", "taste edits", "more of this", "less of this", "tell us what you want", "declared taste", "show ai-generated music", "hide ai music"],
    sections: [
      {
        id: "taste-memory",
        heading: "Taste memory controls",
        blocks: [
          {
            kind: "paragraph",
            text: "You decide how much your activity personalizes Resonate. Settings shows a plain summary of your taste, never your raw history. From there you can:",
          },
          {
            kind: "list",
            items: [
              "Opt in or out of social taste matching, and control city and scene discovery.",
              "Turn on Show AI-generated music to see fully AI-generated releases in Home and the catalog. It is off by default, and the AI DJ, recommendations and charts never pick them either way.",
              "Choose whether AI DJ playback trains your taste. Turning it off also pauses learning from player starts, skips, completions, loops, library saves and removals, and playlist additions.",
              "Hide or downrank signals, or reset your taste inputs.",
            ],
          },
          {
            kind: "list",
            items: [
              "This feedback is used only with your permission for optional usage measurement.",
              "Playback sends only broad time of day and weekday or weekend, never your time zone or exact local time.",
            ],
          },
          {
            kind: "paragraph",
            text: "Taste Memory shows your top genres, moods and artists, energy and pace preferences when music has measured features, and preferences by time of day on weekdays and weekends. These are summaries, not a list of plays; recent listening counts more as older signals fade.",
          },
          {
            kind: "list",
            items: [
              "Hiding a preference removes it from learned summaries.",
              "Reset clears all learned summaries and keeps the edits you explicitly saved.",
            ],
          },
          { kind: "subheading", text: "Your listening lanes" },
          {
            kind: "paragraph",
            text: "Once you have enough repeated listening, your lanes show the different sides of your taste, labelled with music styles and broad times such as weekday evenings. My Mix in the AI DJ blends the visible ones.",
          },
          {
            kind: "list",
            items: [
              "Hide from mixes leaves a lane out of future mixes; Restore to mixes brings it back.",
              "Reset clears learned lanes and their hide choices, and keeps preferences you explicitly saved.",
            ],
          },
        ],
      },
      {
        id: "taste-in-your-words",
        heading: "Tell it in your own words",
        blocks: [
          {
            kind: "steps",
            items: [
              "Under Taste Memory, type what you want, such as \"less drill, more live instruments\", and choose Preview changes.",
              "Check the plain statements, such as Show less Drill. Untick, switch more and less, or remove any line.",
              "Choose Apply. Nothing is saved before that, and anything not understood is shown as such and never saved.",
            ],
          },
          {
            kind: "paragraph",
            text: "If you asked for more of something a while ago and your listening has moved on, Taste Memory says Your saved taste and your listening have drifted apart. Saved boosts never fade or change on their own.",
          },
          {
            kind: "definitions",
            items: [
              { term: "Show more", description: "For what you've been playing. It only fills in the preview below; nothing is added until you apply." },
              { term: "Remove the boost", description: "Takes it off your list straight away, like removing it from the list." },
            ],
          },
          {
            kind: "list",
            items: [
              "What you apply shows up in the same list as your other taste controls, marked as declared by you. Remove an entry there to undo it.",
              "Declared taste stays until you remove it — it never fades with time — and it counts for more than what we have inferred from your listening.",
              "You can ask for more or less of a genre or a mood, hide an artist by name, or say how energetic you like your music.",
              "Other wishes, such as \"more live instruments\", are saved as a note you can read back.",
              "Where music matching is on, a note also helps find tracks that sound like what you wrote. It is a gentle nudge, not a filter; removing the note stops it.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/settings.png`,
              alt: "The Settings page with its list of sections on the left and the Taste Memory section open on the right: a summary of your taste, listening lane cards, the privacy toggles, and the \"Tell us what you want more or less of\" box with a preview listing \"Show less Drill\", \"Show more Jazz\" and a calmer-energy preference, each with Switch and Remove buttons, plus an Apply button.",
              caption: "In Settings, pick Taste Memory, type what you want in your own words, and review the proposed changes before you apply them.",
              width: 1440,
              height: 2800,
              source: LOCAL,
            },
          },
        ],
      },
      {
        id: "notifications",
        heading: "Notifications",
        blocks: [
          {
            kind: "paragraph",
            text: "Choose which updates you receive, including marketplace listing reminders (for example, when your listings are about to expire).",
          },
        ],
      },
      {
        id: "library-sources",
        heading: "Library & profile",
        blocks: [
          {
            kind: "list",
            items: [
              "Manage your display profile.",
              "Configure library sources and scan behavior (especially in the desktop app).",
              "Manage cohort participation, which links through to Community.",
            ],
          },
        ],
      },
    ],
    appLinks: [
      { label: "Open Settings", href: "/settings", description: "Profile, privacy, notifications, and library." },
    ],
    related: ["ai-dj", "community", "product-analytics", "download-your-data", "delete-your-account", "troubleshooting"],
  },
  {
    slug: "product-analytics",
    title: "Usage measurement: your choice",
    summary:
      "We only record how you use Resonate if you say yes. Saying no disables no features, but it gives Resonate less information for personalization and aggregate insights.",
    category: "account",
    audiences: ["everyone", "listener", "artist"],
    status: "available",
    keywords: [
      "analytics",
      "usage",
      "tracking",
      "telemetry",
      "consent",
      "opt in",
      "opt out",
      "data collection",
      "privacy",
      "measure",
      "stop collecting",
    ],
    sections: [
      {
        id: "what-we-ask",
        heading: "What we ask permission for",
        blocks: [
          {
            kind: "paragraph",
            text: "After you have looked around or listened for a little, Resonate asks one question: may we record how you use the app? If yes, we note which parts you use and when, such as starting a track, saving to your library, searching or opening a listing.",
          },
          {
            kind: "list",
            items: [
              "It helps improve discovery and recommendations, show artists aggregate patterns, and guide what Resonate builds.",
              "If you share your city with a show pledge, that city and the confirmed pledge can feed aggregate artist demand. We never infer your location from an IP address, wallet or campaign city.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/analytics-consent-banner.png`,
              alt: "The question May we measure how you use Resonate?, one sentence about what is recorded, a What this covers link, and two equal buttons: No, do not measure and Yes, measure my use.",
              caption: "What this covers opens the full text. Saying no and saying yes have equal weight.",
              width: 1064,
              height: 153,
              source: LOCAL,
            },
          },
          {
            kind: "list",
            items: [
              "We ask before anything is recorded. Until you answer, nothing about how you use the app is collected.",
              "This is about how you use Resonate, not about who you are or what you say.",
              "Your purchases, uploads, and payouts are kept whatever you choose, because they are records of things that actually happened — a sale, a release, a payment.",
            ],
          },
        ],
      },
      {
        id: "saying-no",
        heading: "Saying no is a real option",
        blocks: [
          {
            kind: "paragraph",
            text: "Refusing is exactly as easy as accepting. Saying no does not disable features, change prices, or affect your music, wallet, purchases, or account. Discovery and recommendations still work, but Resonate has less activity data to personalize them or produce aggregate insights, so some results may be less tailored or complete.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "No answer means no",
            text: "Until you answer, nothing is recorded. The question sits in a strip under the top bar and never covers the page, so you can keep listening and browsing. It stays until you pick an answer, because permission only starts when you actively give it.",
          },
        ],
      },
      {
        id: "change-your-answer",
        heading: "Changing your answer later",
        blocks: [
          {
            kind: "paragraph",
            text: "Your answer is never final. Settings → Privacy shows your choice with a tick and lets you switch it either way, as often as you like.",
          },
          {
            kind: "list",
            items: [
              "Turning it off stops collection at once, removes optional pledge city declarations, and deletes usage records collected under your earlier yes.",
              "A scheduled clean-up deletes them, normally within a day, retrying if a system is down. Records of things that happened, such as payments, remain.",
              "Pledge city declarations expire after 28 days even with measurement on.",
              "If Settings can't reach the server to check your choice, it says so, records nothing, and keeps trying.",
            ],
          },
          {
            kind: "steps",
            items: [
              "Open Settings.",
              "Choose Privacy in the list of sections.",
              "Pick 'Measure my use' or 'Do not measure'. The change takes effect straight away.",
            ],
          },
        ],
      },
      {
        id: "asked-again",
        heading: "Why we might ask you once more",
        blocks: [
          {
            kind: "paragraph",
            text: "We ask again only if what we collect changes in a way that matters, with the new wording in front of you. We won't reuse an old yes for something new, or nag you about wording tweaks.",
          },
          {
            kind: "paragraph",
            text: "If the wording happens to change while the question is on your screen, we will show it again rather than record your answer against text you did not read.",
          },
        ],
      },
    ],
    appLinks: [
      {
        label: "Open Settings",
        href: "/settings",
        description: "The Privacy section shows your current answer and lets you change it.",
      },
    ],
    related: ["settings-privacy", "download-your-data", "troubleshooting"],
  },
  {
    slug: "download-your-data",
    title: "Download a copy of your data",
    summary:
      "Get everything Resonate holds about you in one file, from Settings, whenever you want it — and know exactly what the file can and cannot contain.",
    category: "account",
    audiences: ["everyone", "listener", "artist", "producer", "curator"],
    status: "available",
    keywords: [
      "download my data",
      "export",
      "data export",
      "copy of my data",
      "my data",
      "personal data",
      "portability",
      "take my data",
      "json",
      "privacy",
      "gdpr",
      "subject access request",
    ],
    sections: [
      {
        id: "how-to",
        heading: "How to get your file",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open Settings and choose Privacy in the list of sections.",
              "Under 'Download your data', select 'Download my data'.",
              "Wait while we put the file together. If you have a lot of history this can take a minute — the button says it is working, and the file downloads on its own when it is ready.",
            ],
          },
          {
            kind: "paragraph",
            text: "You can do this a few times an hour. If you ask again straight away we will tell you to come back a little later; nothing has gone wrong and nothing is missing, you simply already have a recent copy.",
          },
        ],
      },
      {
        id: "whats-inside",
        heading: "What is in the file",
        blocks: [
          {
            kind: "paragraph",
            text: "One file with everything Resonate keeps about you, gathered in one place instead of scattered across the app.",
          },
          {
            kind: "list",
            items: [
              "Your account and profile, including the ways we recognise you when you sign in.",
              "Your library, playlists, and follows.",
              "What you have uploaded or released, and what you have bought, sold, or earned.",
              "Messages, reports, and other things you have sent us.",
              "If you allowed usage measurement, the record of how you use Resonate. If you did not, there is nothing of that kind to include.",
            ],
          },
        ],
      },
      {
        id: "opening-it",
        heading: "Opening the file",
        blocks: [
          {
            kind: "paragraph",
            text: "The file ends in .json, which is a plain-text format built to be read by both people and other software. Any text editor will open it — Notepad, TextEdit, or whatever you already use. Your web browser will also display it if you drag the file onto an empty tab.",
          },
          {
            kind: "paragraph",
            text: "It is yours to keep, read, store, or take somewhere else. It is not encrypted, so treat it like any other personal document: it contains your information, and anyone you send it to can read all of it.",
          },
        ],
      },
      {
        id: "not-included",
        heading: "What the file does not contain",
        blocks: [
          {
            kind: "paragraph",
            text: "The file holds what Resonate keeps about you in our own systems. Some of what you have done with Resonate lives outside them, and we would be overstating things if we let you believe otherwise.",
          },
          {
            kind: "list",
            items: [
              "Files stored on IPFS — such as published audio and artwork — stay where they are. IPFS is a public network that is not ours, and we cannot pull other people's copies of a file back in.",
              "Entries written to the blockchain — purchases, listings, payouts recorded on-chain — are public records that also live outside Resonate.",
              "Where we hold our own copy of one of those, or our own record of it, that copy and that record are in your file.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Something missing?",
            text: "If you expected something in your file that is not there, tell us. We would rather correct the file, or correct this page, than leave you guessing.",
          },
        ],
      },
    ],
    appLinks: [
      {
        label: "Open Settings",
        href: "/settings",
        description: "The Privacy section is where you download your data.",
      },
    ],
    related: ["delete-your-account", "settings-privacy", "product-analytics", "troubleshooting"],
  },
  {
    slug: "delete-your-account",
    title: "Delete your account",
    summary:
      "Ask us to delete your account and the data we hold about you. It happens after 30 days, signing in cancels it, and some records stay — here is exactly which.",
    category: "account",
    audiences: ["everyone", "listener", "artist", "producer", "curator"],
    status: "available",
    keywords: [
      "delete my account",
      "delete account",
      "close account",
      "erase my data",
      "erasure",
      "remove my data",
      "right to be forgotten",
      "cancel deletion",
      "leave resonate",
      "quit",
      "privacy",
      "gdpr",
    ],
    sections: [
      {
        id: "how-to",
        heading: "How to ask for deletion",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open Settings and choose Privacy in the list of sections.",
              "Under 'Delete your account', select 'Delete my account'.",
              "Read the confirmation and confirm it.",
              "Approve the passkey prompt. This is how we know the request is really from you, and not from someone who found your screen unlocked.",
            ],
          },
          {
            kind: "paragraph",
            text: "We do not ask why, and you do not have to give a reason. If you change your mind at the passkey prompt, simply dismiss it — nothing is requested until you approve it.",
          },
          {
            kind: "paragraph",
            text: "If you also want a copy of your information, download it before the deletion runs. Afterwards there is nothing left for us to put in a file.",
          },
        ],
      },
      {
        id: "thirty-days",
        heading: "It happens after 30 days, and signing in cancels it",
        blocks: [
          {
            kind: "paragraph",
            text: "Nothing is deleted straight away. We wait 30 days first. During that time your account works exactly as it did before, and Resonate shows you the date it is due to run every time you use the app.",
          },
          {
            kind: "callout",
            tone: "warning",
            title: "Signing in cancels it",
            text: "Signing in at any point in those 30 days cancels the deletion. Or press Cancel deletion in the notice at the top of the app or in Settings → Privacy; neither asks for anything.",
          },
          {
            kind: "list",
            items: [
              "Seeing a deletion you didn't ask for? Cancel it now and change how you sign in.",
            ],
          },
          {
            kind: "paragraph",
            text: "Once the 30 days are up and the deletion runs, it is permanent. It cannot be undone, and we cannot bring your account or your data back.",
          },
        ],
      },
      {
        id: "what-goes",
        heading: "What deletion removes",
        blocks: [
          {
            kind: "paragraph",
            text: "What Resonate keeps about you in our own systems, apart from the records described below.",
          },
          {
            kind: "list",
            items: [
              "Your account and profile, including the ways we recognise you when you sign in.",
              "Your library, playlists, and follows.",
              "Messages, reports, and other things you have sent us.",
              "The record of how you use Resonate, if you allowed usage measurement.",
            ],
          },
        ],
      },
      {
        id: "what-stays",
        heading: "What stays, and why",
        blocks: [
          {
            kind: "paragraph",
            text: "Some things cannot be deleted, and we would rather tell you before you decide than after.",
          },
          {
            kind: "list",
            items: [
              "Records we are legally obliged to keep — for example what the law requires us to hold about a sale or a payment. We keep only what we must, and only for as long as we must.",
              "Entries written to the blockchain — purchases, listings, payouts recorded on-chain — are public records that live outside Resonate. They are permanent by design and nobody can remove them.",
              "Files stored on IPFS, such as published audio and artwork, stay where they are. IPFS is a public network that is not ours, and we cannot pull other people's copies of a file back in.",
            ],
          },
        ],
      },
      {
        id: "if-you-released-music",
        heading: "If you have released music",
        blocks: [
          {
            kind: "paragraph",
            text: "Your releases stop streaming on Resonate. People who bought something from you keep it: a purchase belongs to the person who made it, and deleting your account does not take it away from them.",
          },
          {
            kind: "paragraph",
            text: "Anything you are owed is worth settling before you ask for deletion, because afterwards there is no account left to pay into.",
          },
        ],
      },
    ],
    appLinks: [
      {
        label: "Open Settings",
        href: "/settings",
        description: "The Privacy section is where you ask for deletion, and where you cancel it.",
      },
    ],
    related: ["download-your-data", "product-analytics", "settings-privacy", "troubleshooting"],
  },
  {
    slug: "troubleshooting",
    title: "Troubleshooting & resetting your session",
    summary:
      "What to do if something looks off — including a safe session reset that never touches your passkey.",
    category: "account",
    audiences: ["everyone"],
    keywords: ["troubleshooting", "reset", "session", "sign out", "stuck", "error", "401", "clear cache", "update", "reload"],
    sections: [
      {
        id: "reload",
        heading: "If a new version is available",
        blocks: [
          {
            kind: "paragraph",
            text: "When Resonate ships an update, you may see a banner inviting you to reload. This is non-destructive — it just refreshes the app to the latest version.",
          },
        ],
      },
      {
        id: "reset",
        heading: "Resetting your local session",
        blocks: [
          {
            kind: "paragraph",
            text: "If you start seeing unexpected sign-outs or errors after an environment change, Resonate offers a guided session reset. It clears only Resonate's saved session data on this browser and signs you out so you can sign back in cleanly. You can also trigger it manually under Settings → Troubleshooting.",
          },
          {
            kind: "callout",
            tone: "warning",
            title: "Your passkey is never deleted",
            text: "A reset only clears local app data on this device. Your passkey lives in your device's authenticator and still controls any account it created — you sign back in with it as usual.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Settings → Troubleshooting", href: "/settings", description: "Reset this browser's saved session." },
      { label: "Contact support", href: "/support", description: "Still stuck? Send a message to the Resonate team." },
    ],
    related: ["getting-started", "smart-wallet", "settings-privacy", "contact-support"],
  },
  {
    slug: "contact-support",
    title: "Contact support",
    summary:
      "Ask the Resonate team for help, signed in or not, and see whether something is wrong with the service right now. For operators: answering requests and posting a service status.",
    category: "account",
    audiences: ["everyone", "operator"],
    keywords: ["support", "help", "contact", "feedback", "tell us", "opinion", "bug", "question", "problem", "stuck", "status", "outage", "down", "not working", "email us"],
    sections: [
      {
        id: "send-a-message",
        heading: "Send a message",
        blocks: [
          {
            kind: "paragraph",
            text: "Choose Contact support at the bottom of any page, in Settings under Troubleshooting, or below. Pick what your message is about, say what you were trying to do and what happened, and send it. A person on the Resonate team reads every message.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/contact-support.png`,
              alt: "The Contact support page with a short introduction, a topic menu, a message box, an optional reply address field and a Send message button.",
              caption: "Contact support works with or without an account.",
              width: 1440,
              height: 900,
              source: LOCAL_PUBLIC,
            },
          },
          {
            kind: "table",
            columns: ["You are", "We answer"],
            rows: [
              ["Signed in", "At the email in your settings, or a different address you give. The message is linked to your account."],
              ["Not signed in", "At the email you leave, if you want an answer. We use it only for that message."],
            ],
          },
          {
            kind: "list",
            items: [
              "Either way you get a reference, also emailed when we have an address.",
            ],
          },
          {
            kind: "callout",
            tone: "warning",
            title: "Never send secrets",
            text: "Do not put passwords, recovery phrases or card numbers in a message. Nobody at Resonate will ever ask for them.",
          },
          {
            kind: "paragraph",
            text: "You can send a few messages a day. If you reach the limit, we still have your earlier messages and will answer them. To report content that uses your work without permission, use the report form instead: it goes to the people who review takedown notices.",
          },
          {
            kind: "paragraph",
            text: "Messages and feedback you send while signed in are part of your data download, and they are deleted if you delete your account.",
          },
        ],
      },
      {
        id: "tell-us",
        heading: "Tell us how a page feels",
        blocks: [
          {
            kind: "paragraph",
            text: "Signed in, choose the speech bubble at the top of any page and tap Love it, Confusing or Broken. That sends it. Before you tap, you can add a few words or a picture.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/tell-us.png`,
              alt: "The Tell us panel open under the top bar, with a box for words, a link to add a picture and three buttons: Love it, Confusing and Broken.",
              caption: "Tapping a feeling sends it.",
              width: 1440,
              height: 900,
              source: LOCAL,
            },
          },
          {
            kind: "list",
            items: [
              "We get your account, the kind of page and the app version, shown in the panel. Never which release was open or what you are listening to.",
              "The team reads all of it but does not answer. If you need an answer, contact support.",
              "Resonate may ask you itself after an AI DJ session or when your release goes live, at most once a week. Turn that off in Settings, under Help & tips.",
            ],
          },
        ],
      },
      {
        id: "service-status",
        heading: "If something is wrong with Resonate",
        blocks: [
          {
            kind: "paragraph",
            text: "During an outage or slowdown, the team posts a service status: a bar at the top of the app and a notification when signed in, and on the sign-in screen for everyone. Once fixed, it says so and then disappears.",
          },
        ],
      },
      {
        id: "answering-requests",
        heading: "Answering requests (operators)",
        audience: "operator",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open Support Requests in the sidebar (operators and admins only). New requests are listed first.",
              "Read the message and answer from your own mailbox, using the reply address shown. If there is none, the person cannot be answered.",
              "Choose Feedback at the top to read what people sent with Tell us, and pick a page to see everything about it.",
              "Choose Mark answered, or Mark closed if no answer is needed. Reopen a request if it needs more work.",
            ],
          },
          {
            kind: "paragraph",
            text: "Opening the list and every status change are recorded in the admin audit log.",
          },
        ],
      },
      {
        id: "posting-a-status",
        heading: "Posting a service status (operators)",
        audience: "operator",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open Notices and, under Service status, choose Slow or partly down, Outage or Resolved. The notice is filled in for everyone.",
              "Adjust the words if needed, then choose Review and send and confirm.",
              "When the problem is fixed, send Resolved. It ends by itself after 24 hours. To clear any status at once, choose End now on it under Sent broadcasts.",
            ],
          },
        ],
      },
    ],
    appLinks: [
      { label: "Contact support", href: "/support", description: "Send a message to the Resonate team." },
      { label: "Report content", href: "/report", description: "Report content that uses your work without permission." },
      { label: "Support Requests (operators)", href: "/admin/support", description: "Read and answer support requests.", audience: "operator" },
      { label: "Notices (operators)", href: "/admin/notices", description: "Post or end a service status.", audience: "operator" },
    ],
    related: ["troubleshooting", "platform-notices", "legal-privacy-refunds"],
  },
  {
    slug: "desktop-app",
    title: "The Resonate desktop app",
    summary:
      "Resonate in its own window on Windows, macOS and Linux, with a mini player that stays on top of your other apps.",
    category: "account",
    audiences: ["everyone", "listener", "artist"],
    status: "partial",
    keywords: ["desktop", "app", "download", "install", "native", "windows", "mac", "linux", "mini player", "always on top", "picture in picture", "small player", "shortcut", "can't reach resonate", "update", "new version", "taskbar", "dock", "minimize", "right-click", "install app", "home screen", "phone", "tablet"],
    sections: [
      {
        id: "about",
        heading: "What the desktop app gives you",
        blocks: [
          {
            kind: "paragraph",
            text: "Everything you do on the web, in a window of its own. Drag the top bar to move it. It opens again at the size and place you left it.",
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/desktop-app.png`,
              alt: "The Resonate desktop app: Back and Forward beside the page's name, the window buttons in the top bar, and the mini player over the bottom right corner with a cover, a title and play controls.",
              caption: "The desktop app, with the mini player open.",
              width: 1920,
              height: 1200,
              source: LOCAL,
            },
          },
          {
            kind: "callout",
            tone: "note",
            title: "Still maturing",
            text: "This is an early version. If an update doesn't work, install the latest one from the download page.",
          },
        ],
      },
      {
        id: "install",
        heading: "Install it",
        blocks: [
          {
            kind: "steps",
            items: [
              "In your browser, choose Install app in the top bar, then Download. It picks the file for Windows, Mac or Linux.",
              "Open the file. The download page shows the steps for your computer.",
              "Your computer may warn you, because the app isn't signed yet. Only continue with a file from that page.",
            ],
          },
          {
            kind: "paragraph",
            text: "On a phone or tablet, open the menu and choose Install app. It shows how to put Resonate on your home screen, where it opens full screen like an app.",
          },
        ],
      },
      {
        id: "update",
        heading: "Update it",
        blocks: [
          {
            kind: "paragraph",
            text: "When a new version is ready, the app says so at the bottom of the window. Choose Update: the app downloads it, closes and opens again as the new version. On a Mac the button downloads the new version, and you install it over the old one. About Resonate shows the version you have.",
          },
        ],
      },
      {
        id: "mini-player",
        heading: "Use the mini player",
        blocks: [
          {
            kind: "paragraph",
            text: "Choose Open the mini player beside the volume. A small window with the cover and controls stays on top while you work in other apps. On the web, Chrome and Edge on a computer have it too.",
          },
          {
            kind: "definitions",
            items: [
              { term: "Play, previous, next and the bar", description: "The same as in the player. Drag the bar to move through the track." },
              { term: "Show Resonate", description: "Brings the main window to the front (desktop app)." },
              { term: "Close the mini player", description: "Closes the small window. The music keeps playing." },
            ],
          },
        ],
      },
      {
        id: "minimized",
        heading: "Control music while Resonate is minimized",
        blocks: [
          {
            kind: "definitions",
            items: [
              { term: "Point at the taskbar icon (Windows)", description: "Shows the song's name, with previous, play or pause, and next. The icon's badge tells you if music is playing." },
              { term: "Right-click the icon (Windows taskbar, Mac Dock)", description: "Play or pause, skip, open the mini player, or go back to something you played lately. On Windows this also works when Resonate is closed." },
              { term: "Open the mini player when I minimize", description: "Off at first. Turn it on in Settings, under Desktop app: the mini player opens when you minimize during a song and closes when you come back." },
            ],
          },
        ],
      },
      {
        id: "shortcuts",
        heading: "Keyboard shortcuts",
        blocks: [
          {
            kind: "table",
            caption: "Desktop app shortcuts",
            columns: ["To", "Windows and Linux", "macOS"],
            rows: [
              ["Open or close the mini player", "Ctrl + Shift + M", "Cmd + Shift + M"],
              ["Go back or forward", "Alt + Left or Right", "Cmd + [ or ]"],
              ["Reload", "Ctrl + R", "Cmd + R"],
            ],
          },
        ],
      },
      {
        id: "cant-reach",
        heading: "If it says it can't reach Resonate",
        blocks: [
          {
            kind: "paragraph",
            text: "Check your internet connection. The app keeps trying and opens by itself when Resonate answers. Choose Try again to check right away.",
          },
        ],
      },
    ],
    appLinks: [{ label: "Download the desktop app", href: "/download", description: "For Windows, Mac and Linux." }],
    related: ["getting-started"],
  },
  {
    slug: "connected-assistants",
    title: "Connect an AI assistant",
    summary:
      "Let an AI assistant you trust search Resonate, edit your library or play music for you, and disconnect it whenever you like. It can never buy or pay.",
    category: "account",
    audiences: ["everyone", "listener"],
    status: "available",
    keywords: ["assistant", "ai assistant", "connect", "connector", "custom connector", "claude", "claude code", "codex", "mcp server", "address", "set up", "permission", "consent", "disconnect", "mcp", "chat", "agent", "focus", "focus session", "deep work", "work music"],
    sections: [
      {
        id: "what-it-is",
        heading: "What connecting does",
        blocks: [
          {
            kind: "paragraph",
            text: "Some AI assistants can work with Resonate for you. When one asks to connect, a Resonate page names it and lists what it wants in plain words. You choose Allow or Cancel; nothing is shared before you allow it.",
          },
          {
            kind: "list",
            items: [
              "It may ask to browse the catalog, see or edit your library, play on a Resonate app you have open, or read your taste summary.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Free actions only",
            text: "A connected assistant can never buy anything, pay, sign with your wallet or move money. Those permissions do not exist.",
          },
          {
            kind: "paragraph",
            text: "Resonate does not review the assistants that ask. Only allow one when you started the request yourself, from an assistant you trust, and check the name and the address it returns to.",
          },
        ],
      },
      {
        id: "connect",
        heading: "Connect an assistant",
        blocks: [
          {
            kind: "paragraph",
            text: "In Settings, under Connected assistants, pick your app: it shows the exact steps with Resonate's address filled in, and a Copy button. The first time the assistant uses Resonate, it opens a Resonate page where you sign in and choose Allow.",
          },
          {
            kind: "table",
            caption: "Where to add the address",
            columns: ["App", "What to do"],
            rows: [
              ["Claude (web, desktop, Cowork)", "Customize → Connectors → + Add → Add custom connector. Name it Resonate and paste the address. Authentication: Sign in now. OAuth client: Register automatically. Then Add and Connect. Step by step: see Try Resonate in Claude or ChatGPT."],
              ["Claude Code", "Run claude mcp add --transport http resonate followed by the address, then type /mcp and choose resonate to sign in."],
              ["ChatGPT", "Plugins → Add → Add custom MCP server, on chatgpt.com in a browser. Name it Resonate, paste the address and choose OAuth. Not every ChatGPT plan allows it: see Try Resonate in Claude or ChatGPT."],
              ["Codex", "Run codex mcp add resonate --url followed by the address, then codex mcp login resonate."],
              ["VS Code and Cursor", "Use Add to VS Code or Add to Cursor in Settings, under Connected assistants, then choose Install."],
              ["Gemini CLI", "Run gemini mcp add --transport http resonate followed by the address, then /mcp auth resonate."],
              ["Other apps", "Add a remote MCP server of type HTTP with the address, and choose OAuth sign-in with automatic registration if asked."],
            ],
          },
          {
            kind: "steps",
            items: [
              "Check that the sign-in page names the assistant you just set up, and what it may do.",
              "Choose Allow. Back in the chat, ask for something, for example \"find calm instrumental music on Resonate\".",
              "To play music, keep Resonate open on the device you listen on, and confirm the play there.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Why Claude says no sign-in was detected",
            text: "Anyone can browse the catalog through Resonate without signing in, so Claude sees that first. Choose Sign in now anyway: your library, playlists and playback need you to sign in. Without it, the assistant can only look up music.",
          },
          {
            kind: "callout",
            tone: "tip",
            title: "Nothing happens?",
            text: "Check that the address ends in /mcp, sign in again from the assistant's connector settings, and make sure you are signed in to Resonate in the same browser.",
          },
        ],
      },
      {
        id: "what-it-can-do",
        heading: "What a connected assistant can do",
        blocks: [
          {
            kind: "list",
            items: [
              "Find music and tell you about a track: who made it, its tempo and key, the artist's note, and how the artist says AI was used. Anyone can ask this, connected or not.",
              "Show a track or album as a small Resonate card in the chat, where the assistant supports it, with Play, Save and Support this artist. The card never asks for money.",
              "Under More ways to listen: Play here opens Resonate on the device you are chatting from, and Play on my open Resonate sends it to a Resonate app you have open. Support this artist opens the artist's page.",
              "With See your library: list your playlists, show one as a card that plays it in the chat, and play it.",
              "With Edit your library: save a track, follow an artist, create a playlist and add tracks to one. Only music that is public on Resonate can be added.",
              "With Play on your devices: ask Resonate to play tracks or a whole album on a Resonate tab or app you have open. Resonate asks you to confirm there first, naming the assistant and the track.",
              "With several Resonate players open (say, your laptop and your phone), the assistant can list them by browser and device and ask which one to use. If nothing is open, nothing plays and the assistant is told so.",
              "With Read your taste summary: your top genres and moods, how energetic you like it, and how many new finds you came back to this week.",
              "With See your listening stats: your Resonance (year in review) as a card that plays your top songs and opens the Resonance page, and your listening stats for the last week, month, 3 months or year.",
              "Never notes you wrote, or anything about anyone else. What you played is shared only with See your listening stats.",
            ],
          },
          {
            kind: "paragraph",
            text: "Resonate counts how often each assistant uses each action, without recording what you asked or which music it was.",
          },
        ],
      },
      {
        id: "player-in-the-chat",
        heading: "The player in the chat",
        blocks: [
          {
            kind: "list",
            items: [
              "Play on the card plays the music right in the chat, with pause, next, a progress bar and the album's tracks. No Resonate app needs to be open.",
              "The card's player has repeat (all or this track), and the assistant can loop a whole track, an album, a playlist, or just part of a track, like \"loop 1:05 to 1:30\".",
              "Ask the assistant to add songs to your queue: the card that is playing adds them under Up next and plays them after the current song.",
              "The card tells the assistant what is playing, so you can ask \"what is this?\" or tap More like this or DJ session from this. Those buttons send the request as your message.",
              "With Play on your devices, a card that is not playing shows what your other Resonate player (say, your phone) is playing.",
            ],
          },
        ],
      },
      {
        id: "focus-sessions",
        heading: "Focus sessions",
        blocks: [
          {
            kind: "paragraph",
            text: "With Play on your devices, you can ask an assistant for music to work to, for example \"50 minutes, no vocals, low energy\". It builds a set from public Resonate tracks and plays it on your open Resonate.",
          },
          {
            kind: "steps",
            items: [
              "Open Resonate on the device you want to listen on.",
              "Ask your assistant for a focus or DJ session: a length (10 to 180 minutes), and optionally a genre (\"an hour of world music\"), a mood, an energy, no vocals, or a track, album or playlist it should sound like.",
              "Choose Play in the prompt on Resonate. Decline and nothing plays.",
            ],
          },
          {
            kind: "definitions",
            items: [
              { term: "Focus session banner", description: "Shown above the player while a session runs: the time left and your choices." },
              { term: "Stop", description: "Ends the session and the music it started, and lists the artists in the set." },
            ],
          },
          {
            kind: "list",
            items: [
              "Picks are measured, not guessed: no vocals keeps only instrumental tracks. Each pick says why it is there, and one artist never fills the set.",
              "The set follows your AI DJ's choices: no fully AI-generated tracks, explicit tracks only if you turned on Include explicit tracks, and nothing you hid from your taste.",
              "When it ends, the assistant can list the artists you heard and, with Edit your library, save the set as a playlist.",
            ],
          },
        ],
      },
      {
        id: "rules",
        heading: "Rules assistants are told to follow",
        blocks: [
          {
            kind: "paragraph",
            text: "A connected assistant gets the same rules as Resonate's own AI DJ. The full list is on the Rules our agents follow page, which anyone can read.",
          },
          {
            kind: "list",
            items: [
              "No paid placement, and a readable reason for every pick.",
              "The artist's share shown on any quote, and no spending without a quote a person approved.",
              "Nothing you type is kept.",
              "A play an assistant starts counts toward an artist's earnings only after you confirm it on your own Resonate.",
              "Each artist's choices for agents are followed: an artist can keep their music out of focus sessions or refuse any AI use.",
              "Fully AI-generated music is never bought, sold or paid.",
            ],
          },
        ],
      },
      {
        id: "disconnect",
        heading: "See and disconnect assistants",
        blocks: [
          {
            kind: "paragraph",
            text: "Settings, under Connected assistants, lists every assistant you allowed, what it may do and when it was last used. Choose Disconnect and it stops working with your account straight away. You can connect it again later.",
          },
          {
            kind: "paragraph",
            text: "For an assistant that may read your taste summary, Share my taste summary switches it off or on without disconnecting the assistant, shows when it last read it, and Preview what it sees shows exactly what it gets. If you turn off AI DJ playback trains taste, the summary is empty.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Connected assistants", href: "/settings?section=assistants", description: "Copy the address for assistants, and see or disconnect the ones you allowed." },
      { label: "Rules our agents follow", href: "/agent-rules", description: "The public rules the AI DJ and connected assistants follow." },
    ],
    related: ["settings-privacy", "try-in-claude-or-chatgpt"],
  },
  {
    slug: "try-in-claude-or-chatgpt",
    title: "Try Resonate in Claude or ChatGPT",
    summary:
      "Add Resonate to your own Claude or ChatGPT in five minutes: find music, see it as a card that plays in the chat, and build a playlist by asking.",
    category: "account",
    audiences: ["everyone", "listener"],
    status: "available",
    keywords: ["claude", "chatgpt", "openai", "try", "demo", "connector", "custom connector", "plugin", "custom mcp server", "mcp", "address", "invitation", "invite code", "sign in", "continue with claude", "claude account", "allow", "catalog", "assistant"],
    sections: [
      {
        id: "what-you-need",
        heading: "What you need",
        blocks: [
          {
            kind: "list",
            items: [
              "A Resonate account. Accounts are by invitation during the preview: see Step 1.",
              "Claude or ChatGPT on a plan that lets you add your own connector (table below), in a web browser or the desktop app.",
            ],
          },
          {
            kind: "table",
            caption: "Who can add Resonate today",
            columns: ["App", "Plans", "What works"],
            rows: [
              ["Claude", "Free, Pro, Max, Team and Enterprise. Free allows one custom connector; on Team and Enterprise an owner adds it.", "Everything: search, cards that play in the chat, saving, playlists, playing on your devices."],
              ["ChatGPT", "Business, Enterprise and Edu (an admin may need to allow it), and Pro.", "Business, Enterprise and Edu: everything. Pro: looking up music and cards only; saving and playlists are refused by ChatGPT."],
              ["ChatGPT Free, Go and Plus", "Not possible yet: ChatGPT does not let these plans add their own connector.", "Use Claude, or Resonate itself."],
            ],
          },
        ],
      },
      {
        id: "invitation",
        heading: "Step 1: Get an invitation and an account",
        blocks: [
          {
            kind: "steps",
            items: [
              "Open Resonate and choose Create account. Enter your invitation code, or open the invitation link, which fills it in.",
              "Approve the passkey. You are signed in.",
              "No code? Join the waiting list in the same window. See Getting started.",
            ],
          },
        ],
      },
      {
        id: "copy-address",
        heading: "Step 2: Copy Resonate's address",
        blocks: [
          {
            kind: "steps",
            items: [
              "Go to Settings → Connected assistants.",
              "Pick Claude or ChatGPT. The exact steps appear with the address filled in.",
              "Choose Copy. The address ends in /mcp.",
            ],
          },
          {
            kind: "figure",
            figure: {
              src: `${SHOT}/connect-chatgpt.png`,
              alt: "Settings, Connected assistants, with ChatGPT picked: four short steps and Resonate's address with a Copy button.",
              caption: "Pick your app, then Copy. You never paste a password or key.",
              width: 779,
              height: 591,
            },
          },
          {
            kind: "callout",
            tone: "note",
            title: "Why not search for Resonate in the app?",
            text: "Resonate is not listed in the Claude or ChatGPT directories yet, so you add it by its address once. After that it stays in your account.",
          },
        ],
      },
      {
        id: "add-claude",
        heading: "Step 3a: Add it to Claude",
        blocks: [
          {
            kind: "steps",
            items: [
              "On claude.ai or the desktop app: Customize → Connectors → + Add → Add custom connector.",
              "Name: Resonate. Paste the address.",
              "Authentication: Sign in now. OAuth client: Register automatically. Choose Add.",
              "Choose Connect. Go to Step 4.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "No sign-in detected?",
            text: "Claude may say so because anyone can browse the catalog without signing in. Choose Sign in now anyway, or your library and playback stay out of reach.",
          },
        ],
      },
      {
        id: "add-chatgpt",
        heading: "Step 3b: Add it to ChatGPT",
        blocks: [
          {
            kind: "steps",
            items: [
              "On chatgpt.com in a browser (not the phone app): Plugins in the sidebar → Add → Add custom MCP server.",
              "Name: Resonate. Connection: Server URL, and paste the address.",
              "Authentication: OAuth. Tick I understand and want to continue, then create it.",
              "Sign in and Allow (Step 4), then Install the plugin.",
              "In a new chat, type @ and pick Resonate, or say \"on Resonate\" in your request.",
            ],
          },
          {
            kind: "callout",
            tone: "tip",
            title: "On a ChatGPT workspace",
            text: "Don't see Add custom MCP server? Your workspace admin adds it under Plugins in the admin console, or gives you the permission.",
          },
        ],
      },
      {
        id: "sign-in",
        heading: "Step 4: Sign in and Allow",
        blocks: [
          {
            kind: "steps",
            items: [
              "A Resonate page opens. Sign in with your passkey if asked.",
              "Check it names the app you just set up, and read what it may do.",
              "Choose Allow. You return to the chat.",
            ],
          },
          {
            kind: "callout",
            tone: "note",
            title: "Free actions only",
            text: "No assistant can buy, pay or move money on Resonate. You can disconnect it at any time in Settings → Connected assistants.",
          },
          {
            kind: "callout",
            tone: "note",
            title: "Continue with Claude (coming soon)",
            text: "Resonate is getting ready for Claude's Continue with Claude option: when Claude offers it, you sign in or sign up with your Claude account, link it to your Resonate account, and still see this Allow page. It isn't offered on custom connectors, and your passkey keeps working either way.",
          },
        ],
      },
      {
        id: "try-it",
        heading: "Step 5: Try it",
        blocks: [
          {
            kind: "table",
            caption: "Things to ask",
            columns: ["Ask", "What you get"],
            rows: [
              ["Find me something calm and acoustic on Resonate", "A few tracks, each with its artist."],
              ["Show me the first one", "A Resonate card. Play plays it right in the chat."],
              ["Who is this artist, and what are their best tracks?", "The artist's own profile, their releases and their most listened tracks."],
              ["Save it, and make a playlist called Sunday morning with it", "Done in your library. ChatGPT asks you to confirm each change."],
              ["What do you know about my taste?", "A short summary of your genres and moods, never a listening history."],
            ],
          },
          {
            kind: "paragraph",
            text: "The assistant sees the same catalog you see in Resonate. Some artists share their music only with invited listeners: if you can't find them in Resonate, the assistant can't either.",
          },
        ],
      },
      {
        id: "troubleshooting",
        heading: "If something goes wrong",
        blocks: [
          {
            kind: "definitions",
            items: [
              { term: "The sign-in page says the request expired", description: "Start again from the app's connector settings and finish within 10 minutes." },
              { term: "ChatGPT says it can't add a server", description: "Your plan doesn't allow it (see What you need), or your workspace admin hasn't allowed it." },
              { term: "Saving or playlists fail in ChatGPT Pro", description: "ChatGPT Pro allows read-only tools only. Searching and cards still work." },
              { term: "The card shows as text", description: "The app doesn't show cards there. Everything else works the same." },
              { term: "Resonate changed and the app hasn't noticed", description: "In ChatGPT, open the plugin and choose Refresh, then start a new chat." },
            ],
          },
        ],
      },
    ],
    appLinks: [
      { label: "Connected assistants", href: "/settings?section=assistants", description: "Copy Resonate's address and the steps for your app." },
      { label: "Rules our agents follow", href: "/agent-rules", description: "What every connected assistant may and may not do." },
    ],
    related: ["connected-assistants", "getting-started"],
  },
];
