import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

describe("GlobalError boundary", () => {
  it("renders accessible recovery UI without exposing internal error details", async () => {
    vi.stubGlobal("React", React);
    const { default: GlobalError } = await import("@/app/global-error");

    const html = renderToStaticMarkup(
      createElement(GlobalError, {
        error: Object.assign(new Error("SECRET_DB_CONNECTION_STRING=postgres://leak"), {
          digest: "12345",
        }),
        reset: vi.fn(),
      }),
    );

    vi.unstubAllGlobals();

    expect(html).toContain('role="alert"');
    expect(html).toContain("Something went wrong while loading Dueflow");
    expect(html).toContain("Try again");
    expect(html).toContain("Back to Runway");
    expect(html).not.toContain("SECRET_DB_CONNECTION_STRING");
    expect(html).not.toContain("postgres://leak");
  });
});
