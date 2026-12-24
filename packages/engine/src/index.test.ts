import { describe, expect, it } from "vitest";
import { ENGINE_VERSION, getEngineStatus } from "./index";

describe("@dueflow/engine", () => {
  it("reports engine status", () => {
    expect(getEngineStatus()).toEqual({
      name: "@dueflow/engine",
      version: ENGINE_VERSION,
    });
  });
});
