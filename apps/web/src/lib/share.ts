/** The link a friend opens to join `code`. */
export const lobbyUrl = (code: string, origin = window.location.origin): string =>
  `${origin}/l/${code}`;
