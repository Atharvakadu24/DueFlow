import { describe, expect, it } from "vitest";
import {
  OrgAuthorizationError,
  assertAllowedRole,
  hasMinimumRole,
  resolveOrgContext,
  type OrgContextDataSource,
  type OrganisationMembership,
} from "./org-context";
import {
  createOrganisationSchema,
  normalizeSafeRedirectPath,
  selectOrganisationSchema,
  signInSchema,
} from "./schemas";

const USER_1 = { id: "11111111-1111-1111-1111-111111111111", email: "user@example.com" };

const ORG_A: OrganisationMembership = {
  orgId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  name: "Alpha Works",
  slug: "alpha-works",
  role: "owner",
  currencyCode: "INR",
  cashBufferPaise: 500_000,
};

const ORG_B: OrganisationMembership = {
  orgId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
  name: "Beta Logistics",
  slug: "beta-logistics",
  role: "viewer",
  currencyCode: "INR",
  cashBufferPaise: 100_000,
};

describe("@dueflow/web organisation context resolution", () => {
  it("returns unauthenticated when no user session exists", async () => {
    const dataSource: OrgContextDataSource = {
      async getAuthenticatedUser() {
        return null;
      },
      async listMemberships() {
        throw new Error("Should not query memberships when unauthenticated");
      },
    };

    const result = await resolveOrgContext(dataSource, ORG_A.orgId);
    expect(result).toEqual({ status: "unauthenticated" });
  });

  it("returns no_organisation when authenticated user has zero memberships", async () => {
    const dataSource: OrgContextDataSource = {
      async getAuthenticatedUser() {
        return USER_1;
      },
      async listMemberships() {
        return [];
      },
    };

    const result = await resolveOrgContext(dataSource, ORG_A.orgId);
    expect(result).toEqual({ status: "no_organisation", user: USER_1 });
  });

  it("resolves active membership and ignores forged or non-member requestedOrgId", async () => {
    const dataSource: OrgContextDataSource = {
      async getAuthenticatedUser() {
        return USER_1;
      },
      async listMemberships() {
        return [ORG_A, ORG_B];
      },
    };

    const validSwitch = await resolveOrgContext(dataSource, ORG_B.orgId);
    expect(validSwitch.status).toBe("authenticated");
    if (validSwitch.status === "authenticated") {
      expect(validSwitch.activeOrg).toEqual(ORG_B);
      expect(validSwitch.memberships).toEqual([ORG_A, ORG_B]);
    }

    // Forged org_id must never be trusted
    const forgedSwitch = await resolveOrgContext(
      dataSource,
      "cccccccc-cccc-cccc-cccc-cccccccccccc",
    );
    expect(forgedSwitch.status).toBe("authenticated");
    if (forgedSwitch.status === "authenticated") {
      expect(forgedSwitch.activeOrg).toEqual(ORG_A);
    }
  });
});

describe("@dueflow/web role authorization helpers", () => {
  it("enforces owner, accounts, and viewer role hierarchy", () => {
    expect(hasMinimumRole("owner", "owner")).toBe(true);
    expect(hasMinimumRole("owner", "accounts")).toBe(true);
    expect(hasMinimumRole("owner", "viewer")).toBe(true);

    expect(hasMinimumRole("accounts", "owner")).toBe(false);
    expect(hasMinimumRole("accounts", "accounts")).toBe(true);
    expect(hasMinimumRole("accounts", "viewer")).toBe(true);

    expect(hasMinimumRole("viewer", "owner")).toBe(false);
    expect(hasMinimumRole("viewer", "accounts")).toBe(false);
    expect(hasMinimumRole("viewer", "viewer")).toBe(true);

    expect(() => assertAllowedRole("viewer", ["owner", "accounts"])).toThrowError(
      OrgAuthorizationError,
    );
    expect(() => assertAllowedRole("accounts", ["owner"])).toThrowError(OrgAuthorizationError);
    expect(() => assertAllowedRole("accounts", ["owner", "accounts"])).not.toThrow();
  });
});

describe("@dueflow/web auth & onboarding Zod schemas", () => {
  it("validates sign-in, onboarding slug, org UUID, and safe redirect paths", () => {
    expect(signInSchema.safeParse({ email: "invalid", password: "short" }).success).toBe(false);
    expect(
      signInSchema.safeParse({ email: "user@example.com", password: "password123" }).success,
    ).toBe(true);

    expect(createOrganisationSchema.safeParse({ name: "Apex Ltd", slug: "Apex-Ltd" }).success).toBe(
      true,
    );
    expect(createOrganisationSchema.safeParse({ name: "Apex", slug: "-bad-" }).success).toBe(false);

    expect(selectOrganisationSchema.safeParse({ orgId: "not-a-uuid" }).success).toBe(false);
    expect(selectOrganisationSchema.safeParse({ orgId: ORG_A.orgId }).success).toBe(true);

    expect(normalizeSafeRedirectPath("/dashboard")).toBe("/dashboard");
    expect(normalizeSafeRedirectPath("//evil.example/phish")).toBe("/dashboard");
    expect(normalizeSafeRedirectPath("https://evil.example")).toBe("/dashboard");
  });
});
