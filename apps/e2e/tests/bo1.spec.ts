import { expect, test, type Page } from "@playwright/test";
import { championsFor, distinctPicks, wrongFor } from "./answers.js";

const headers = async (page: Page, role: "rowheader" | "columnheader") =>
  (await page.getByRole(role).allTextContents()).map((text) => text.trim());

/** Claims or misses a cell: click it, type the champion, pick it from the list. */
async function play(page: Page, cell: number, championName: string) {
  await page.getByRole("gridcell").nth(cell).click();
  // By its label: the language switcher is a combobox too.
  await page.getByRole("combobox", { name: /claim the cell/i }).fill(championName);
  await page.getByRole("option", { name: championName, exact: true }).click();
}

test("two players create a lobby, join it and play a Bo1 to a win", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();

  // The host creates a lobby from the home page.
  await host.goto("/");
  await host.getByLabel("Nickname").fill("Ana");
  await host.getByRole("button", { name: "Create lobby" }).click();
  await expect(host.getByRole("heading", { name: /^Lobby [A-Z0-9]{6}$/ })).toBeVisible();
  const code = (await host.getByLabel("Lobby code").textContent())?.trim() ?? "";
  expect(code).toMatch(/^[A-Z0-9]{6}$/);

  // The guest opens the shared link, picks a nickname and joins.
  await guest.goto(`/l/${code}`);
  await guest.getByLabel("Nickname").fill("Bo");
  await guest.getByRole("button", { name: "Join" }).click();
  await expect(host.getByRole("listitem").filter({ hasText: "Bo" })).toBeVisible();
  await expect(guest.getByRole("listitem").filter({ hasText: "Ana" })).toBeVisible();

  // The host starts the game with the default settings (Bo1, 30 s).
  await host.getByRole("button", { name: "Start game" }).click();
  await expect(host.getByRole("grid")).toBeVisible();
  await expect(guest.getByRole("grid")).toBeVisible();

  // Both players see the same grid.
  const rows = await headers(host, "rowheader");
  const cols = await headers(host, "columnheader");
  expect(rows).toHaveLength(3);
  expect(cols).toHaveLength(3);
  expect(await headers(guest, "rowheader")).toEqual(rows);
  expect(await headers(guest, "columnheader")).toEqual(cols);

  // Whoever starts claims the top row; the other player misses on purpose.
  const hostStarts = await host.getByText("Your turn").isVisible();
  const [winner, loser] = hostStarts ? [host, guest] : [guest, host];
  const winnerName = hostStarts ? "Ana" : "Bo";
  const picks = distinctPicks([0, 1, 2].map((col) => championsFor(rows[0] ?? "", cols[col] ?? "")));
  const miss = wrongFor(rows[2] ?? "", cols[2] ?? "", picks);

  for (const col of [0, 1, 2]) {
    await expect(winner.getByText("Your turn")).toBeVisible();
    await play(winner, col, picks[col]?.name.en ?? "");
    if (col < 2) {
      await expect(loser.getByText("Your turn")).toBeVisible();
      await play(loser, 8, miss.name.en);
    }
  }

  // The series is over, so each side sees only the series result, not the round's.
  await expect(winner.getByText("You won the series!")).toBeVisible();
  await expect(loser.getByText("You lost the series.")).toBeVisible();
  await expect(winner.getByText("You won the round!")).toHaveCount(0);
  await expect(loser.getByText(`${winnerName} won the round.`)).toHaveCount(0);

  // A series that ended on the score can be replayed.
  await expect(winner.getByRole("button", { name: "Rematch" })).toBeVisible();
  await expect(loser.getByRole("button", { name: "Rematch" })).toBeVisible();

  await hostContext.close();
  await guestContext.close();
});
