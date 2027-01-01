/**
 * Resonate Shows — fan-funded artist-booking campaigns.
 *
 * This module defines the UI campaign shape used by the home page and the
 * `/shows` routes. Async reads hit the backend Shows API first and fall back
 * to seeded campaign data for local demos and offline UI tests.
 */

export * from "./shows/campaign";
export * from "./shows/artistCandidates";
export * from "./shows/api";
export * from "./shows/sampleCampaigns";
export * from "./shows/mapCampaign";
