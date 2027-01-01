"use client";

import { useState, type ImgHTMLAttributes } from "react";
import { resizedCover } from "../../lib/coverUrl";

type CoverThumbProps = Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "srcSet" | "sizes" | "width" | "height"> & {
  src: string;
  alt: string;
  /** About how wide it is shown, in CSS pixels. Only picks the file to download; CSS still sets the size. */
  size: number;
};

/**
 * A cover shown small, in a list or a grid. Uploaded covers can be 4096 pixels
 * wide; for a public release this downloads one the size it is shown, and only
 * once it is near the screen. Any other address (a picture kept on this device,
 * another host) loads as it is, and so does a cover that can't be resized.
 */
export function CoverThumb({ src, alt, size, onError, ...rest }: CoverThumbProps) {
  const [unresizable, setUnresizable] = useState<string | null>(null);
  const resized = unresizable === src ? null : resizedCover(src, size);
  return (
    // eslint-disable-next-line @next/next/no-img-element -- next/image answers from its own copy first, and sets the size each list's CSS owns
    <img
      {...rest}
      alt={alt}
      // Before the address: some browsers start the download as soon as they see one.
      loading="lazy"
      decoding="async"
      srcSet={resized?.srcSet}
      src={resized?.src ?? src}
      onError={(event) => {
        if (resized) setUnresizable(src);
        else onError?.(event);
      }}
    />
  );
}
