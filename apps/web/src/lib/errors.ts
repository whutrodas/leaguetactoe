import type { TFunction } from "i18next";

/** The translation key for a server error code. Unknown codes use the generic text. */
export const errorKey = (code: string): string =>
  code === "network" ? "errors.offline" : `errors.${code}`;

/** A refused request as the screens get it from the server or the connection. */
export interface RefusedRequest {
  code: string;
  message?: string;
  reason?: string;
}

/**
 * The text for a refused request, in the player's language: the reason's own
 * text, then the code's. A server failure gets the generic text. The server's
 * (English) words only for a code the app has no text for, which a newer
 * server can send.
 */
export function errorText(t: TFunction, { code, message, reason }: RefusedRequest): string {
  const general =
    code === "internal-error"
      ? t("errors.generic")
      : t(errorKey(code), { defaultValue: message ?? t("errors.generic") });
  return reason ? t(`errors.game.${reason}`, { defaultValue: general }) : general;
}
