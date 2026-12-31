"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "../ui/Button";
import { DJ_SEED_HREF, queueDjSeed, type DjSeed } from "../../lib/djSeed";

/** Queues `seed` for the AI DJ prompt and opens the AI DJ page (#2244, #2746). */
export function useStartDjFromSeed() {
    const router = useRouter();
    return (seed: DjSeed) => {
        if (queueDjSeed(seed)) router.push(DJ_SEED_HREF);
    };
}

/** The button used on artist and playlist pages. */
export default function StartDjFromSeedButton({ seed, variant = "ghost" }: { seed: DjSeed; variant?: "ghost" | "primary" }) {
    const t = useTranslations("Dj");
    const start = useStartDjFromSeed();
    return (
        <Button variant={variant} onClick={() => start(seed)}>
            {t("startFrom")}
        </Button>
    );
}
