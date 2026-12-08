import { describe, expect, it } from "vitest";
import { championName, normalize, searchChampions, type Champion } from "./champions.js";

const champion = (id: string, en: string, ko = en): Champion => ({
  id,
  name: { en, ko },
  icon: `${id}.png`,
});
const list = [
  champion("Kaisa", "Kai'Sa", "카이사"),
  champion("Kayle", "Kayle"),
  champion("Leblanc", "LeBlanc"),
  champion("Velkoz", "Vel'Koz"),
  champion("Chogath", "Cho'Gath"),
  champion("Renata", "Renata Glasc"),
  champion("Nunu", "Nunu & Willump"),
  champion("Sona", "Sona"),
];

describe("normalize", () => {
  it("ignores case, accents, spaces and punctuation", () => {
    expect(normalize("  Kha'Zix ")).toBe("khazix");
    expect(normalize("Nunu & Willump")).toBe("nunuwillump");
    expect(normalize("Ré-né")).toBe("rene");
  });
});

describe("searchChampions", () => {
  it("matches however the player types the name", () => {
    for (const query of ["kaisa", "KAI'SA", "kai sa", "Kai"]) {
      expect(searchChampions(list, query, "en")[0]?.id).toBe("Kaisa");
    }
    expect(searchChampions(list, "vel koz", "en").map((c) => c.id)).toEqual(["Velkoz"]);
    expect(searchChampions(list, "leblanc", "en").map((c) => c.id)).toEqual(["Leblanc"]);
  });

  it("lists names that start with the query before names that contain it", () => {
    expect(searchChampions(list, "ka", "en").map((c) => c.id)).toEqual(["Kaisa", "Kayle"]);
    expect(searchChampions(list, "son", "en").map((c) => c.id)).toEqual(["Sona"]);
    expect(searchChampions(list, "ath", "en").map((c) => c.id)).toEqual(["Chogath"]);
  });

  it("searches the player's language and English", () => {
    expect(searchChampions(list, "카이", "ko").map((c) => c.id)).toEqual(["Kaisa"]);
    expect(searchChampions(list, "kaisa", "ko").map((c) => c.id)).toEqual(["Kaisa"]);
  });

  it("returns nothing for an empty query and caps the list", () => {
    expect(searchChampions(list, "  ", "en")).toEqual([]);
    expect(searchChampions(list, "a", "en", 3)).toHaveLength(3);
  });
});

describe("championName", () => {
  it("falls back to English, then to the id", () => {
    expect(championName(list[0] as Champion, "ko")).toBe("카이사");
    expect(championName(list[0] as Champion, "fr")).toBe("Kai'Sa");
    expect(championName({ id: "X", name: {}, icon: "" }, "en")).toBe("X");
  });
});
