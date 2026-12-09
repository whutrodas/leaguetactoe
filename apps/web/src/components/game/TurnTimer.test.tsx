// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import i18n from "../../i18n/index.js";
import { TurnTimer } from "./TurnTimer.js";

beforeEach(async () => {
  await i18n.changeLanguage("en");
});
afterEach(cleanup);

const renderTimer = (ui: ReactElement) =>
  render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);
const timer = () => screen.getByRole("timer").parentElement as HTMLElement;
const arc = () => timer().querySelector(".timer-arc");

describe("TurnTimer", () => {
  it("shows the seconds left and empties the ring as the turn runs out", () => {
    renderTimer(<TurnTimer secondsLeft={15} totalSeconds={30} mine />);
    expect(screen.getByRole("timer").textContent).toBe("15 s");
    const full = Number(arc()?.getAttribute("stroke-dasharray"));
    expect(Number(arc()?.getAttribute("stroke-dashoffset"))).toBeCloseTo(full / 2);
    expect(timer().className).toBe("timer mine");
  });

  it("turns urgent in the last 5 seconds", () => {
    renderTimer(<TurnTimer secondsLeft={5} totalSeconds={30} mine={false} />);
    expect(timer().className).toBe("timer theirs urgent");
  });

  it("draws no arc on an empty ring and no text before the clock is known", () => {
    renderTimer(<TurnTimer secondsLeft={null} totalSeconds={30} mine />);
    expect(screen.getByRole("timer").textContent).toBe("");
    expect(arc()).toBeNull();
    expect(timer().className).toBe("timer mine");
  });
});
