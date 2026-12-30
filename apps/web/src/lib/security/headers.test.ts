import { describe, expect, it } from "vitest";
import { buildContentSecurityPolicy, buildSecurityHeaders } from "@/lib/security/headers";

describe("security headers configuration", () => {
  it("includes strict production security headers and HSTS when isProduction is true", () => {
    const headers = buildSecurityHeaders({
      isProduction: true,
      supabaseUrl: "https://example.supabase.co",
    });

    const map = new Map(headers.map((h) => [h.key, h.value]));

    expect(map.get("X-Frame-Options")).toBe("DENY");
    expect(map.get("X-Content-Type-Options")).toBe("nosniff");
    expect(map.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(map.get("Permissions-Policy")).toContain("camera=()");
    expect(map.get("Strict-Transport-Security")).toBe(
      "max-age=63072000; includeSubDomains; preload",
    );

    const csp = map.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain(
      "connect-src 'self' https://example.supabase.co wss://example.supabase.co",
    );
    expect(csp).not.toContain("'unsafe-eval'");
  });

  it("omits HSTS in development and allows unsafe-eval only in non-production", () => {
    const headers = buildSecurityHeaders({
      isProduction: false,
      supabaseUrl: "https://example.supabase.co",
    });
    const map = new Map(headers.map((h) => [h.key, h.value]));

    expect(map.has("Strict-Transport-Security")).toBe(false);
    expect(map.get("Content-Security-Policy")).toContain("'unsafe-eval'");
  });

  it("falls back safely when supabaseUrl is absent", () => {
    const csp = buildContentSecurityPolicy({ isProduction: true });
    expect(csp).toContain("https://*.supabase.co wss://*.supabase.co");
  });
});
