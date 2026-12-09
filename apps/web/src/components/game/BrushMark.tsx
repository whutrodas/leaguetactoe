/** The shared roughening filter for the brush marks. Render once per board. */
export function BrushDefs() {
  return (
    <svg className="brush-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <filter id="brush-rough" x="-10%" y="-10%" width="120%" height="120%">
        <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="3" seed="7" />
        <feDisplacementMap in="SourceGraphic" scale="7" />
      </filter>
    </svg>
  );
}

const X_PATHS = ["M20 17C40 38 62 62 83 85", "M82 15C62 38 38 63 17 83"];
const O_PATH = "M54 11C26 9 9 34 14 59C19 84 47 93 71 84C93 74 95 41 80 24C71 14 58 11 46 13";

/** A hand-painted X or O, in the current text color. */
export function BrushMark({ kind }: { kind: "X" | "O" }) {
  return (
    <svg className="brush" viewBox="0 0 100 100" aria-hidden="true">
      <g
        filter="url(#brush-rough)"
        fill="none"
        stroke="currentColor"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {kind === "X" ? X_PATHS.map((d) => <path key={d} d={d} />) : <path d={O_PATH} />}
      </g>
    </svg>
  );
}
