import { describe, expect, it } from "vitest";
import { imagePath, latestImageFiles } from "./faces.js";

describe("latestImageFiles", () => {
  it("picks the photo from the newest year for each player", () => {
    const rows = [
      { Link: "Faker", FileName: "Faker2014.jpg", Tournament: "All-Star Paris 2014" },
      { Link: "Faker", FileName: "T1 Faker 2024 Summer.png", Tournament: "LCK/2024 Season/Summer" },
      { Link: "Faker", FileName: "SKT Faker 2017.png", Tournament: "LCK/2017 Season/Spring" },
      { Link: "Bin", FileName: "Bin.png", Tournament: null },
    ];
    expect(latestImageFiles(rows)).toEqual(
      new Map([
        ["faker", "T1 Faker 2024 Summer.png"],
        ["bin", "Bin.png"],
      ]),
    );
  });

  it("treats differently cased links as the same player", () => {
    const rows = [
      { Link: "Perkz", FileName: "TH Perkz 2024 Split 1.png", Tournament: "LEC/2024 Season" },
      { Link: "PerkZ", FileName: "G2-Perkz-2015eucs.jpg", Tournament: "EU CS/2015 Season" },
    ];
    expect(latestImageFiles(rows).get("perkz")).toBe("TH Perkz 2024 Split 1.png");
  });

  it("skips rows without a player or a file", () => {
    expect(
      latestImageFiles([
        { Link: null, FileName: "a.png" },
        { Link: "X", FileName: null },
      ]),
    ).toEqual(new Map());
  });
});

describe("imagePath", () => {
  it("returns the hashed path of a Leaguepedia image", () => {
    const url =
      "https://static.wikia.nocookie.net/lolesports_gamepedia_en/images/3/31/Faker2014.jpg/revision/latest?cb=2017";
    expect(imagePath(url)).toBe("3/31/Faker2014.jpg");
  });

  it("rejects other hosts", () => {
    expect(imagePath("https://example.com/images/3/31/a.jpg/revision/latest")).toBeNull();
  });
});
