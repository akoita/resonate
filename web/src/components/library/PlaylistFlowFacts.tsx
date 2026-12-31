"use client";

import { useTranslations } from "next-intl";
import type { FlowFacts } from "../../lib/flow/flowPlan";

/** The energy band of a 0..1 measurement; the same cut-offs the catalog uses. */
export function flowEnergyLevel(energy: number): "low" | "medium" | "high" {
    if (energy >= 0.67) return "high";
    if (energy >= 0.38) return "medium";
    return "low";
}

/**
 * A playlist row's measured tempo, key and energy, in three fixed cells so
 * they line up down the list. A value that was not measured shows a dash.
 */
export function PlaylistFlowFacts({ facts }: { facts: FlowFacts | null | undefined }) {
    const t = useTranslations("Flow.playlist");
    const tempo = facts?.tempoBpm ?? null;
    const key = facts?.camelot ?? null;
    const energy = facts?.energy ?? null;
    const level = energy === null ? null : flowEnergyLevel(energy);
    const cell = (label: string, value: string | null, title: string, extraClass = "") => (
        <span className={`pl-flow-cell ${extraClass}${value === null ? " is-empty" : ""}`} title={value === null ? `${label}: ${t("unknown")}` : title}>
            <span className="visually-hidden">{label}: {value ?? t("unknown")}</span>
            <span aria-hidden="true">{value ?? "—"}</span>
        </span>
    );
    return (
        <>
            {cell(t("tempo"), tempo === null ? null : String(Math.round(tempo)), t("tempoTitle"), "pl-flow-tempo")}
            {cell(t("key"), key, t("keyTitle"), "pl-flow-key")}
            {cell(t("energy"), level === null ? null : t("energyValue", { level }), t("energyTitle"), level ? `pl-flow-energy is-${level}` : "pl-flow-energy")}
        </>
    );
}
