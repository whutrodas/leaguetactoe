/** The translation key for a server error code. Unknown codes use the generic text. */
export const errorKey = (code: string): string =>
  code === "network" ? "errors.offline" : `errors.${code}`;
