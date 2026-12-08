import type { CategoryFamily } from "@leaguetactoe/shared";

/** One simple glyph per category family, drawn in the current text color. */
const PATHS: Record<CategoryFamily, string> = {
  // Sword
  attributes: "M12 2l2 2v9l3 2v2h-4v5h-2v-5H7v-2l3-2V4z",
  // Open book
  lore: "M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1z",
  // Shirt-like skin
  cosmetics: "M8 3l4 2 4-2 5 4-3 3-2-1v11H8V9l-2 1-3-3z",
  // Trophy
  "pro-play":
    "M7 3h10v4a5 5 0 01-4 4.9V15h3v3H8v-3h3v-3.1A5 5 0 017 7zM3 4h3v3a2 2 0 01-3-2zm15 0h3v1a2 2 0 01-3 2z",
  // Lightning
  kit: "M13 2L5 14h6l-1 8 8-12h-6z",
};

export function FamilyIcon({ family }: { family: CategoryFamily }) {
  return (
    <svg className="family-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d={PATHS[family]} fill="currentColor" />
    </svg>
  );
}
