/**
 * "Post on …" links for Resonance share cards. Each network's own compose
 * page, opened with the caption and link already filled in. None of these
 * pages can take an image from another site, so the panel copies the image to
 * the clipboard (or saves it) first, ready to paste or attach.
 */

export interface SocialTarget {
  id: string;
  label: string;
  href: string;
  /** Whether the network's compose box accepts a pasted image. */
  pasteImage: boolean;
}

export function socialShareTargets(text: string, url: string): SocialTarget[] {
  const t = encodeURIComponent(text);
  const u = encodeURIComponent(url);
  const both = encodeURIComponent(`${text} ${url}`);
  return [
    { id: "x", label: "X", href: `https://x.com/intent/post?text=${t}&url=${u}`, pasteImage: true },
    { id: "bluesky", label: "Bluesky", href: `https://bsky.app/intent/compose?text=${both}`, pasteImage: true },
    { id: "threads", label: "Threads", href: `https://www.threads.net/intent/post?text=${both}`, pasteImage: true },
    { id: "linkedin", label: "LinkedIn", href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}`, pasteImage: false },
    { id: "facebook", label: "Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${u}`, pasteImage: false },
    { id: "whatsapp", label: "WhatsApp", href: `https://wa.me/?text=${both}`, pasteImage: false },
    { id: "telegram", label: "Telegram", href: `https://t.me/share/url?url=${u}&text=${t}`, pasteImage: false },
  ];
}
