import { describe, expect, it } from "vitest";
import { MODULES, PHASES, phase } from "./roadmap";

describe("roadmap", () => {
  it("numbers phases consecutively from 1", () => {
    expect(PHASES.map((p) => p.number)).toEqual(PHASES.map((_, i) => i + 1));
  });

  it("has at most one phase in progress", () => {
    expect(PHASES.filter((p) => p.status === "inProgress").length).toBeLessThanOrEqual(1);
  });

  it("never marks a phase done after an unfinished one", () => {
    const firstUnfinished = PHASES.findIndex((p) => p.status !== "done");
    if (firstUnfinished === -1) return;
    expect(PHASES.slice(firstUnfinished).some((p) => p.status === "done")).toBe(false);
  });

  it("only presents modules as available when their phase has started", () => {
    for (const [id, module] of Object.entries(MODULES)) {
      if (module.available) expect(phase(module.phase).status, id).not.toBe("planned");
    }
  });
});
