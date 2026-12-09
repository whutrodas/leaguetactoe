import faces from "./proFaces.json";

const HOST = "https://static.wikia.nocookie.net/lolesports_gamepedia_en/images";

const known: Readonly<Record<string, string>> = faces;

/** A player's photo from Leaguepedia (CC BY-SA 3.0), or null when it has none. */
export function proFaceUrl(slug: string, width = 160): string | null {
  const path = known[slug];
  return path ? `${HOST}/${path}/revision/latest/scale-to-width-down/${width}` : null;
}
