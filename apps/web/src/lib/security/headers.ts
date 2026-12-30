export interface SecurityHeaderEntry {
  readonly key: string;
  readonly value: string;
}

export interface BuildSecurityHeadersOptions {
  readonly isProduction: boolean;
  readonly supabaseUrl?: string;
}

function resolveSupabaseConnectSources(supabaseUrl?: string): string[] {
  if (supabaseUrl) {
    try {
      const parsed = new URL(supabaseUrl);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        const wsProtocol = parsed.protocol === "https:" ? "wss:" : "ws:";
        return [parsed.origin, `${wsProtocol}//${parsed.host}`];
      }
    } catch {
      // Fall back to wildcard Supabase domain if env URL is malformed.
    }
  }
  return ["https://*.supabase.co", "wss://*.supabase.co"];
}

export function buildContentSecurityPolicy(options: BuildSecurityHeadersOptions): string {
  const supabaseSources = resolveSupabaseConnectSources(options.supabaseUrl);
  // Next.js App Router emits inline RSC scripts and layout.tsx runs a static theme-init script.
  // Avoid 'unsafe-eval' in production; keep it only for local development Fast Refresh.
  const scriptSrc = options.isProduction
    ? "script-src 'self' 'unsafe-inline'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";

  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${supabaseSources.join(" ")}`,
    "worker-src 'self' blob:",
  ];

  return directives.join("; ");
}

export function buildSecurityHeaders(
  options: BuildSecurityHeadersOptions,
): readonly SecurityHeaderEntry[] {
  const headers: SecurityHeaderEntry[] = [
    {
      key: "Content-Security-Policy",
      value: buildContentSecurityPolicy(options),
    },
    {
      key: "X-Frame-Options",
      value: "DENY",
    },
    {
      key: "X-Content-Type-Options",
      value: "nosniff",
    },
    {
      key: "Referrer-Policy",
      value: "strict-origin-when-cross-origin",
    },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    },
  ];

  if (options.isProduction) {
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains; preload",
    });
  }

  return headers;
}
