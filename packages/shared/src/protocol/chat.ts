import { z } from "zod";
import { ChampionIdSchema, SeatSchema } from "./schemas.js";

/** Longest chat message, in characters. */
export const CHAT_MAX_LENGTH = 200;

/** Entries a lobby keeps. The oldest go first once there are more. */
export const CHAT_HISTORY_LIMIT = 200;

export const ChatSendPayloadSchema = z.strictObject({
  text: z.string().trim().min(1).max(CHAT_MAX_LENGTH),
});

const RoundNumber = z.number().int().min(1);

/**
 * What happened in the room, as data. The web app turns each one into text in
 * the player's language, so the log is translated like the rest of the screen.
 */
export const LogEventSchema = z.discriminatedUnion("type", [
  /** A turn's result. `row` and `col` are the cell's category label keys. */
  z.strictObject({
    type: z.literal("turn"),
    outcome: z.enum(["claimed", "stolen", "wrong", "already-used", "timeout"]),
    seat: SeatSchema,
    championId: ChampionIdSchema.nullable(),
    row: z.string().min(1).nullable(),
    col: z.string().min(1).nullable(),
  }),
  z.strictObject({ type: z.literal("draw-offered"), seat: SeatSchema }),
  z.strictObject({ type: z.literal("draw-accepted"), seat: SeatSchema }),
  z.strictObject({ type: z.literal("draw-declined"), seat: SeatSchema }),
  z.strictObject({ type: z.literal("round-started"), round: RoundNumber }),
  z.strictObject({ type: z.literal("round-won"), seat: SeatSchema, round: RoundNumber }),
  z.strictObject({ type: z.literal("round-draw"), round: RoundNumber }),
  z.strictObject({ type: z.literal("series-won"), seat: SeatSchema }),
  z.strictObject({ type: z.literal("forfeit"), seat: SeatSchema }),
  z.strictObject({
    type: z.literal("presence"),
    seat: SeatSchema,
    change: z.enum(["joined", "left", "away", "back"]),
  }),
]);
export type LogEvent = z.infer<typeof LogEventSchema>;

const EntryBase = { id: z.number().int().min(0), at: z.number().int() };

/** One line of the room's feed: a player's message or something the server logged. */
export const ChatEntrySchema = z.discriminatedUnion("kind", [
  z.strictObject({
    ...EntryBase,
    kind: z.literal("message"),
    seat: SeatSchema,
    text: z.string().min(1).max(CHAT_MAX_LENGTH),
  }),
  z.strictObject({ ...EntryBase, kind: z.literal("log"), event: LogEventSchema }),
]);
export type ChatEntry = z.infer<typeof ChatEntrySchema>;

/** The feed so far, sent to a player who joins or comes back. */
export const ChatHistorySchema = z.strictObject({
  entries: z.array(ChatEntrySchema).max(CHAT_HISTORY_LIMIT),
});
export type ChatHistory = z.infer<typeof ChatHistorySchema>;
