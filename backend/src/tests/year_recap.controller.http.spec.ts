import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { YearRecapController, parseRecapYear } from "../modules/listening_stats/year_recap.controller";
import { YearRecapService } from "../modules/listening_stats/year_recap.service";
import { authToken, createControllerTestApp } from "./e2e-helpers";

describe("YearRecapController (HTTP)", () => {
  let app: INestApplication;
  const getRecap = jest.fn();
  const getArtistRecap = jest.fn();

  beforeAll(async () => {
    app = await createControllerTestApp(YearRecapController, [
      { provide: YearRecapService, useValue: { getRecap, getArtistRecap } },
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    getRecap.mockReset().mockResolvedValue({ schemaVersion: "year-recap/v1" });
    getArtistRecap.mockReset().mockResolvedValue({ schemaVersion: "artist-year-recap/v1" });
  });

  const auth = () => `Bearer ${authToken("listener-1")}`;
  const thisYear = new Date().getUTCFullYear();

  it("rejects requests without a JWT", async () => {
    await request(app.getHttpServer()).get("/listening/recap").expect(401);
    await request(app.getHttpServer()).get("/listening/recap/artist").expect(401);
    expect(getRecap).not.toHaveBeenCalled();
    expect(getArtistRecap).not.toHaveBeenCalled();
  });

  it("reads only the JWT user", async () => {
    await request(app.getHttpServer())
      .get(`/listening/recap?year=${thisYear}&userId=someone-else`)
      .set("Authorization", auth())
      .expect(200);
    expect(getRecap).toHaveBeenCalledWith("listener-1", { year: thisYear });
  });

  it("passes the artist profile asked for", async () => {
    await request(app.getHttpServer())
      .get(`/listening/recap/artist?year=${thisYear}&artistId=artist_1`)
      .set("Authorization", auth())
      .expect(200);
    expect(getArtistRecap).toHaveBeenCalledWith("listener-1", { year: thisYear, artistId: "artist_1" });
  });

  it.each(["year=1999", "year=abc", `year=${thisYear + 1}`, "year=20266"])("refuses %s", async (query) => {
    await request(app.getHttpServer()).get(`/listening/recap?${query}`).set("Authorization", auth()).expect(400);
    expect(getRecap).not.toHaveBeenCalled();
  });

  it("refuses a malformed artist id", async () => {
    await request(app.getHttpServer())
      .get("/listening/recap/artist?artistId=a%20b")
      .set("Authorization", auth())
      .expect(400);
    expect(getArtistRecap).not.toHaveBeenCalled();
  });

  it("defaults to the season's year", () => {
    expect(parseRecapYear(undefined, new Date("2027-01-10T00:00:00Z"))).toBe(2026);
    expect(parseRecapYear("2025", new Date("2026-06-10T00:00:00Z"))).toBe(2025);
  });
});
