import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

describe("Logo component", () => {
  it("renders full variant with decorative SVG and Bricolage wordmark", async () => {
    vi.stubGlobal("React", React);
    const { Logo } = await import("@/components/brand/logo");

    const html = renderToStaticMarkup(createElement(Logo, { variant: "full", size: 24 }));
    vi.unstubAllGlobals();

    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('viewBox="0 0 224 190"');
    expect(html).toContain('fill="#E8A317"');
    expect(html).toContain("font-display font-semibold");
    expect(html).toContain(">Dueflow<");
  });

  it("renders mark variant without wordmark and supports monochrome", async () => {
    vi.stubGlobal("React", React);
    const { Logo } = await import("@/components/brand/logo");

    const html = renderToStaticMarkup(
      createElement(Logo, { variant: "mark", size: 32, monochrome: true }),
    );
    vi.unstubAllGlobals();

    expect(html).not.toContain("Dueflow");
    expect(html).not.toContain("#E8A317");
    expect(html).toContain('fill="currentColor"');
    expect(html).toContain('height="32"');
  });
});
