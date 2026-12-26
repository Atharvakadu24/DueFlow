import { z } from "zod";

export const ORG_SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;

export const signInSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128, "Password is too long."),
});

export const signUpSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128, "Password is too long."),
});

export const createOrganisationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Organisation name is required.")
    .max(100, "Organisation name must be 100 characters or fewer."),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      ORG_SLUG_REGEX,
      "Slug must be 3–64 lowercase letters, numbers, or hyphens, starting and ending with a letter or number.",
    ),
});

export const selectOrganisationSchema = z.object({
  orgId: z
    .string()
    .trim()
    .regex(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      "Invalid organisation identifier.",
    ),
});

export function normalizeSafeRedirectPath(
  raw: string | null | undefined,
  fallback = "/dashboard",
): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) {
    return fallback;
  }
  return raw;
}
