import { z } from "zod";
import { CategoryFamilySchema, MIN_CATEGORY_FAMILIES } from "../families.js";
import { SERIES_FORMATS } from "../engine/series.js";

/** The two players, by seat. Same as `Seat` in the engine. */
export const SeatSchema = z.union([z.literal(0), z.literal(1)]);

/** Lobby codes are 6 upper-case letters and digits. The server generates them. */
export const LOBBY_CODE_PATTERN = /^[A-Z0-9]{6}$/;
export const LobbyCodeSchema = z.string().regex(LOBBY_CODE_PATTERN);

export const PlayerNameSchema = z.string().trim().min(1).max(24);

export const MIN_TURN_SECONDS = 10;
export const MAX_TURN_SECONDS = 120;

/** What the host chooses in the lobby. */
export const LobbySettingsSchema = z.strictObject({
  format: z.enum(SERIES_FORMATS),
  steals: z.boolean(),
  turnSeconds: z.number().int().min(MIN_TURN_SECONDS).max(MAX_TURN_SECONDS),
  families: z
    .array(CategoryFamilySchema)
    .min(MIN_CATEGORY_FAMILIES)
    .refine((families) => new Set(families).size === families.length, {
      message: "Families must be listed once each",
    }),
});
export type LobbySettings = z.infer<typeof LobbySettingsSchema>;

export const DEFAULT_LOBBY_SETTINGS: LobbySettings = {
  format: "bo1",
  steals: false,
  turnSeconds: 30,
  families: ["attributes", "lore", "cosmetics", "pro-play", "kit"],
};

/** Cell index 0-8, row * 3 + column. */
export const CellIndexSchema = z.number().int().min(0).max(8);
/** A Data Dragon champion id, such as "MonkeyKing". */
export const ChampionIdSchema = z.string().min(1).max(64);

// ---- What clients send ----------------------------------------------------

export const LobbyCreatePayloadSchema = z.strictObject({
  playerName: PlayerNameSchema,
  settings: LobbySettingsSchema.optional(),
});

export const LobbyJoinPayloadSchema = z.strictObject({
  code: LobbyCodeSchema,
  playerName: PlayerNameSchema,
});

export const LobbySettingsPayloadSchema = z.strictObject({ settings: LobbySettingsSchema });

export const EmptyPayloadSchema = z.strictObject({});

export const GameAnswerPayloadSchema = z.strictObject({
  cell: CellIndexSchema,
  championId: ChampionIdSchema,
});

export const GameDrawRespondPayloadSchema = z.strictObject({ accept: z.boolean() });

/** Picks a game back up after a dropped connection. */
export const SessionResumePayloadSchema = z.strictObject({
  code: LobbyCodeSchema,
  /** Secret the server handed out when the player joined. */
  token: z.string().min(1).max(128),
});

// ---- What the server sends ------------------------------------------------

export const PlayerViewSchema = z.strictObject({
  seat: SeatSchema,
  name: PlayerNameSchema,
  connected: z.boolean(),
  host: z.boolean(),
});

export const LobbyStateSchema = z.strictObject({
  code: LobbyCodeSchema,
  status: z.enum(["waiting", "playing", "finished"]),
  settings: LobbySettingsSchema,
  players: z.array(PlayerViewSchema).max(2),
});
export type LobbyState = z.infer<typeof LobbyStateSchema>;

/** A category as clients see it: no predicate and no member list. */
export const CategoryViewSchema = z.strictObject({
  id: z.string().min(1),
  family: CategoryFamilySchema,
  labelKey: z.string().min(1),
});

const CellViewSchema = z.strictObject({
  owner: SeatSchema.nullable(),
  championId: ChampionIdSchema.nullable(),
});

const Triple = <T extends z.ZodType>(item: T) => z.tuple([item, item, item]);

/**
 * The round as a client may see it. It has no list of valid answers: the
 * server holds those and only reveals examples after the round ends.
 */
export const RoundViewSchema = z.strictObject({
  rows: Triple(CategoryViewSchema),
  cols: Triple(CategoryViewSchema),
  cells: z.array(CellViewSchema).length(9),
  /**
   * Every champion that claimed a cell this round, including ones a steal
   * replaced since. None of them can be played again this round.
   */
  usedChampionIds: z.array(ChampionIdSchema),
  turn: SeatSchema,
  /** When the turn times out, in server time (ms). Null once the round is over. */
  deadline: z.number().int().nullable(),
  stealsLeft: z.tuple([z.number().int().min(0), z.number().int().min(0)]),
  drawOffer: SeatSchema.nullable(),
  /** Whether the player whose turn it is may offer a draw right now. */
  canOfferDraw: z.boolean(),
  status: z.enum(["playing", "won", "draw"]),
  winner: SeatSchema.nullable(),
  winLine: Triple(CellIndexSchema).nullable(),
});
export type RoundView = z.infer<typeof RoundViewSchema>;

export const SeriesViewSchema = z.strictObject({
  format: z.enum(SERIES_FORMATS),
  wins: z.tuple([z.number().int().min(0), z.number().int().min(0)]),
  draws: z.number().int().min(0),
  roundsPlayed: z.number().int().min(0),
  status: z.enum(["playing", "finished"]),
  winner: SeatSchema.nullable(),
  endedBy: z.enum(["score", "forfeit"]).nullable(),
  forfeitedBy: SeatSchema.nullable(),
});

/** Everything a player needs to draw the game. Sent after every change. */
export const GameStateSchema = z.strictObject({
  /** Which seat the receiving player has. */
  seat: SeatSchema,
  series: SeriesViewSchema,
  round: RoundViewSchema.nullable(),
  /** Seats that asked for a rematch. The series restarts once both have. */
  rematch: z.array(SeatSchema).max(2),
  /** When the next round starts after one ended (server time, ms), else null. */
  nextRoundAt: z.number().int().nullable(),
  /** Server clock (ms), so clients can fix their timers for clock drift. */
  serverTime: z.number().int(),
});
export type GameState = z.infer<typeof GameStateSchema>;

/** How a claimed cell, steal or lost turn turned out. */
export const GameTurnResultSchema = z.strictObject({
  seat: SeatSchema,
  cell: CellIndexSchema.nullable(),
  championId: ChampionIdSchema.nullable(),
  outcome: z.enum(["claimed", "stolen", "wrong", "already-used", "timeout"]),
});

/** One example answer per unclaimed cell, sent once a round has ended. */
export const GameRevealSchema = z.strictObject({
  cells: z.array(z.strictObject({ cell: CellIndexSchema, championId: ChampionIdSchema })).max(9),
});

export const LobbyClosedSchema = z.strictObject({
  reason: z.enum(["idle", "host-left", "server-shutdown"]),
});

/** Why a request was refused. */
export const ERROR_CODES = [
  "invalid-payload",
  "not-implemented",
  "lobby-not-found",
  "lobby-full",
  "not-in-lobby",
  "not-host",
  "rate-limited",
  "illegal-action",
  /** The server failed while handling the request. Not the player's fault. */
  "internal-error",
] as const;
export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

/**
 * Why an action was refused, so clients can show it in the player's
 * language. Sent with `illegal-action` errors from game events, from starting
 * a game, from joining with a taken name, from entering a lobby while in
 * another one or after disconnecting, and from changing settings mid-game.
 */
export const GAME_ERROR_REASONS = [
  // Answers and steals
  "round-over",
  "not-your-turn",
  "invalid-cell",
  "cell-taken",
  "steals-disabled",
  "no-steals-left",
  "not-stealable",
  "unknown-champion",
  // Draw offers
  "not-available",
  "offer-pending",
  "already-offered",
  "no-offer",
  "own-offer",
  // The series
  "game-not-started",
  "game-over",
  "series-not-over",
  "rematch-unavailable",
  "opponent-away",
  // Starting and joining
  "already-started",
  "waiting-for-opponent",
  "opponent-offline",
  "no-grid",
  "name-taken",
  "in-another-lobby",
  "disconnected",
  "settings-locked",
  // Chat
  "chat-links",
] as const;
export const GameErrorReasonSchema = z.enum(GAME_ERROR_REASONS);
export type GameErrorReason = z.infer<typeof GameErrorReasonSchema>;

export const ErrorInfoSchema = z.strictObject({
  code: ErrorCodeSchema,
  /** The English explanation, for logs and for clients without a translation. */
  message: z.string(),
  reason: GameErrorReasonSchema.optional(),
});
export type ErrorInfo = z.infer<typeof ErrorInfoSchema>;
