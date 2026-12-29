import { describe, expect, it } from "vitest";
import { BLOCKLIST } from "./blocklist.js";
import { containsLink, maskSlurs, moderate, sanitize } from "./moderation.js";

describe("sanitize", () => {
  it("drops control and invisible characters and tidies spaces", () => {
    expect(sanitize("  hi\u0000 \u200bthere\n\n  you ")).toBe("hi there you");
  });
});

describe("containsLink", () => {
  it.each([
    "https://example.com/x",
    "go to HTTP://evil.example",
    "discord://invite",
    "www.example",
    "example.com",
    "visit sub.example.gg now",
    "ｅｘａｍｐｌｅ．ｃｏｍ",
    "example。com",
    "exa\u200bmple.com",
  ])("finds a link in %j", (text) => {
    expect(containsLink(text)).toBe(true);
  });

  it.each([
    "gg wp",
    "nice one. thanks",
    "that was a 3.5 second play",
    "I said it... so what",
    "Kai'Sa vs Ahri",
    "e.g. Ahri",
    "ok.so",
    "visit the commons",
  ])("leaves %j alone", (text) => {
    expect(containsLink(text)).toBe(false);
  });
});

describe("maskSlurs", () => {
  const words = ["badword", "mal", "悪い"];

  it("masks a word with asterisks of the same length", () => {
    expect(maskSlurs("you badword!", words)).toEqual({ text: "you *******!", masked: true });
  });

  it("matches whole words only", () => {
    expect(maskSlurs("a malicious animal", words)).toEqual({
      text: "a malicious animal",
      masked: false,
    });
    expect(maskSlurs("so mal", words).text).toBe("so ***");
  });

  it("sees through case, accents, repeated letters, look-alikes and separators", () => {
    for (const text of [
      "BADWORD",
      "bàdwórd",
      "baaadwoorrd",
      "b4dw0rd",
      "b.a.d.w.o.r.d",
      "b a d w o r d",
    ]) {
      expect(maskSlurs(text, words).masked, text).toBe(true);
    }
  });

  it("allows a plural", () => {
    expect(maskSlurs("badwords", words).text).toBe("********");
  });

  it("matches other scripts anywhere in the message", () => {
    expect(maskSlurs("君は悪いね", words)).toEqual({ text: "君は**ね", masked: true });
  });

  it("keeps the rest of the message, spaces included", () => {
    expect(maskSlurs("a  badword  b", words).text).toBe("a  *******  b");
  });

  it("works with emoji around the word", () => {
    expect(maskSlurs("😀 badword 😀", words).text).toBe("😀 ******* 😀");
  });

  it("has a default list for every supported language", () => {
    expect(Object.keys(BLOCKLIST).sort()).toEqual(["en", "es", "fr", "ja", "ko", "pt", "tr", "zh"]);
    for (const [language, list] of Object.entries(BLOCKLIST)) {
      for (const word of list) {
        expect(maskSlurs(`x ${word} x`).masked, `${language}: it masks its own word`).toBe(true);
      }
    }
  });

  it("leaves ordinary words alone with the default list", () => {
    for (const text of [
      "gg wp",
      "Class assassin",
      "I am a fan",
      "classic",
      "Thresh hook",
      "그래서 좋아요",
    ]) {
      expect(maskSlurs(text).masked, text).toBe(false);
    }
  });
});

describe("moderate", () => {
  it("refuses a link, an empty message, and cleans the rest", () => {
    expect(moderate("see example.com")).toEqual({ ok: false, reason: "links" });
    expect(moderate(" \u200b ")).toEqual({ ok: false, reason: "empty" });
    expect(moderate("  gg   wp ")).toEqual({ ok: true, text: "gg wp", masked: false });
    expect(moderate("you badword", ["badword"])).toEqual({
      ok: true,
      text: "you *******",
      masked: true,
    });
  });
});
