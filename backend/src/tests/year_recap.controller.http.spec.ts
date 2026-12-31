import { type INestApplication } from "@nestjs/common";
import request from "supertest";
import { YearRecapController, parseRecapYear } from "../modules/listening_stats/year_recap.controller";
import { YearRecapService } from "../modules/listening_stats/year_recap.service";
import { authToken, createControllerTestApp } from "./e2e-helpers";

describe("YearRecapController (HTTP)", () => {
  let app: INestApplication;
  const getRecap = jest.fn();
  const getArtistRecap = jest.fn();
  const createShare = jest.fn();
  const getShare = jest.fn();
  const revokeShare = jest.fn();
  const getPublicShare = jest.fn();
  const getYearPlaylist = jest.fn();
  const saveYearPlaylist = jest.fn();

  beforeAll(async () => {
    app = await createControllerTestApp(YearRecapController, [
      { provide: YearRecapService, useValue: { getRecap, getArtistRecap, createShare, getShare, revokeShare, getPublicShare, getYearPlaylist, saveYearPlaylist } },
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    getRecap.mockReset().mockResolvedValue({ schemaVersion: "year-recap/v1" });
    getArtistRecap.mockReset().mockResolvedValue({ schemaVersion: "artist-year-recap/v1" });
    createShare.mockReset().mockResolvedValue({ token: "t".repeat(22), year: 2026 });
    getShare.mockReset().mockResolvedValue(null);
    revokeShare.mockReset().mockResolvedValue({ revoked: true });
    getPublicShare.mockReset().mockResolvedValue({ schemaVersion: "year-recap/v1" });
    getYearPlaylist.mockReset().mockResolvedValue(null);
    saveYearPlaylist.mockReset().mockResolvedValue({ playlistId: "p1", name: "Resonance 2026", trackCount: 3 });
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

  it("manages only the JWT user's own public link", async () => {
    const server = app.getHttpServer();
    await request(server).post(`/listening/recap/share?year=${thisYear}`).expect(401);
    await request(server).delete(`/listening/recap/share?year=${thisYear}`).expect(401);
    await request(server).post(`/listening/recap/share?year=${thisYear}&userId=x`).set("Authorization", auth()).expect(200);
    expect(createShare).toHaveBeenCalledWith("listener-1", thisYear);
    const res = await request(server).get(`/listening/recap/share?year=${thisYear}`).set("Authorization", auth()).expect(200);
    expect(res.body).toEqual({ share: null });
    await request(server).delete(`/listening/recap/share?year=${thisYear}`).set("Authorization", auth()).expect(200);
    expect(revokeShare).toHaveBeenCalledWith("listener-1", thisYear);
    await request(server).post("/listening/recap/share?year=1999").set("Authorization", auth()).expect(400);
  });

  it("opens a shared year without sign-in, and 404s a malformed token", async () => {
    const token = "Abc-_".padEnd(22, "x");
    await request(app.getHttpServer()).get(`/listening/recap/shared/${token}`).expect(200);
    expect(getPublicShare).toHaveBeenCalledWith(token);
    await request(app.getHttpServer()).get("/listening/recap/shared/not-a-token").expect(404);
    expect(getPublicShare).toHaveBeenCalledTimes(1);
  });

  it("saves and reads only the JWT user's year playlist", async () => {
    const server = app.getHttpServer();
    await request(server).post(`/listening/recap/playlist?year=${thisYear}`).expect(401);
    await request(server).post(`/listening/recap/playlist?year=${thisYear}`).set("Authorization", auth()).expect(200);
    expect(saveYearPlaylist).toHaveBeenCalledWith("listener-1", thisYear);
    const res = await request(server).get(`/listening/recap/playlist?year=${thisYear}`).set("Authorization", auth()).expect(200);
    expect(res.body).toEqual({ playlist: null });
    await request(server).post("/listening/recap/playlist?year=1999").set("Authorization", auth()).expect(400);
  });
});
