import { describe, expect, test } from "bun:test";
import { TerminalDashboard } from "../../utils/terminal.ts";

describe("TerminalDashboard", () => {
  test("repaints dashboard and recent logs in TTY mode", () => {
    const writes: string[] = [];
    const terminal = new TerminalDashboard({
      isTTY: true,
      rows: 6,
      write: (chunk) => writes.push(chunk),
    });

    terminal.update(["POLYTERM", "Strategy      simulation"]);
    terminal.log("[2026-05-12T00:00:00.000Z] started", "green");

    const last = writes.at(-1)!;
    expect(last).toStartWith("\x1b[H\x1b[J");
    expect(last).toContain("POLYTERM");
    expect(last).toContain("Strategy      simulation");
    expect(last).toContain(
      "\x1b[32m[2026-05-12T00:00:00.000Z] started\x1b[0m",
    );
  });

  test("prints only log lines when TTY mode is disabled", () => {
    const writes: string[] = [];
    const terminal = new TerminalDashboard({
      isTTY: false,
      write: (chunk) => writes.push(chunk),
    });

    terminal.update(["POLYTERM"]);
    terminal.log("plain log");

    expect(writes).toEqual(["plain log\n"]);
  });
});
