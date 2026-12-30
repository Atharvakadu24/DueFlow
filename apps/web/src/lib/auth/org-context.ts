import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type OrgRole = "owner" | "accounts" | "viewer";

export const ACTIVE_ORG_COOKIE_NAME = "dueflow_active_org_id";

const ROLE_RANK: Readonly<Record<OrgRole, number>> = {
  viewer: 1,
  accounts: 2,
  owner: 3,
};

export interface AuthenticatedUser {
  readonly id: string;
  readonly email: string | null;
}

export interface OrganisationMembership {
  readonly orgId: string;
  readonly name: string;
  readonly slug: string;
  readonly role: OrgRole;
  readonly currencyCode: string;
  readonly cashBufferPaise: number;
}

export type OrgContextResolution =
  | { readonly status: "unauthenticated" }
  | { readonly status: "no_organisation"; readonly user: AuthenticatedUser }
  | {
      readonly status: "authenticated";
      readonly user: AuthenticatedUser;
      readonly activeOrg: OrganisationMembership;
      readonly memberships: readonly OrganisationMembership[];
    };

export class OrgAuthorizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OrgAuthorizationError";
  }
}

export interface OrgContextDataSource {
  getAuthenticatedUser(): Promise<AuthenticatedUser | null>;
  listMemberships(userId: string): Promise<readonly OrganisationMembership[]>;
}

export function hasMinimumRole(actualRole: OrgRole, minimumRole: OrgRole): boolean {
  return ROLE_RANK[actualRole] >= ROLE_RANK[minimumRole];
}

export function assertAllowedRole(actualRole: OrgRole, allowedRoles: readonly OrgRole[]): void {
  if (!allowedRoles.includes(actualRole)) {
    throw new OrgAuthorizationError(`Role "${actualRole}" is not permitted for this operation.`);
  }
}

/**
 * Resolves the authenticated user and verifies organisation membership from the database.
 * Never trusts a client-supplied org_id unless it matches a verified DB membership row.
 */
export async function resolveOrgContext(
  dataSource: OrgContextDataSource,
  requestedOrgId?: string | null,
): Promise<OrgContextResolution> {
  const user = await dataSource.getAuthenticatedUser();
  if (!user) {
    return { status: "unauthenticated" };
  }

  const memberships = await dataSource.listMemberships(user.id);
  const firstMembership = memberships[0];
  if (!firstMembership) {
    return { status: "no_organisation", user };
  }

  const matched =
    requestedOrgId !== undefined && requestedOrgId !== null
      ? memberships.find((m) => m.orgId === requestedOrgId)
      : undefined;

  return {
    status: "authenticated",
    user,
    activeOrg: matched ?? firstMembership,
    memberships,
  };
}

function isOrgRole(value: unknown): value is OrgRole {
  return value === "owner" || value === "accounts" || value === "viewer";
}

interface RawMembershipRow {
  readonly role: unknown;
  readonly organisations:
    | {
        readonly id: unknown;
        readonly name: unknown;
        readonly slug: unknown;
        readonly currency_code: unknown;
        readonly cash_buffer_paise: unknown;
      }
    | ReadonlyArray<{
        readonly id: unknown;
        readonly name: unknown;
        readonly slug: unknown;
        readonly currency_code: unknown;
        readonly cash_buffer_paise: unknown;
      }>
    | null;
}

export async function createServerOrgContextDataSource(): Promise<OrgContextDataSource> {
  const supabase = await createSupabaseServerClient();

  return {
    async getAuthenticatedUser() {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user) {
        return null;
      }
      return {
        id: data.user.id,
        email: data.user.email ?? null,
      };
    },

    async listMemberships(userId: string) {
      const { data, error } = await supabase
        .from("memberships")
        .select("role, organisations(id, name, slug, currency_code, cash_buffer_paise)")
        .eq("user_id", userId)
        .order("created_at", { ascending: true });

      if (error || !data) {
        return [];
      }

      const result: OrganisationMembership[] = [];
      for (const raw of data as RawMembershipRow[]) {
        if (!isOrgRole(raw.role)) {
          continue;
        }
        const org = Array.isArray(raw.organisations) ? raw.organisations[0] : raw.organisations;
        if (
          !org ||
          typeof org.id !== "string" ||
          typeof org.name !== "string" ||
          typeof org.slug !== "string"
        ) {
          continue;
        }
        result.push({
          orgId: org.id,
          name: org.name,
          slug: org.slug,
          role: raw.role,
          currencyCode: typeof org.currency_code === "string" ? org.currency_code : "INR",
          cashBufferPaise: typeof org.cash_buffer_paise === "number" ? org.cash_buffer_paise : 0,
        });
      }
      return result;
    },
  };
}

export const getServerOrgContext = cache(async (): Promise<OrgContextResolution> => {
  const dataSource = await createServerOrgContextDataSource();
  const cookieStore = await cookies();
  const requestedOrgId = cookieStore.get(ACTIVE_ORG_COOKIE_NAME)?.value ?? null;
  return resolveOrgContext(dataSource, requestedOrgId);
});

/**
 * Server-side guard for protected routes and server actions.
 * Redirects unauthenticated users to /login and users without an org to /onboarding.
 */
export async function requireOrgContext(options?: {
  readonly allowedRoles?: readonly OrgRole[];
}): Promise<{
  readonly user: AuthenticatedUser;
  readonly activeOrg: OrganisationMembership;
  readonly memberships: readonly OrganisationMembership[];
}> {
  const ctx = await getServerOrgContext();

  if (ctx.status === "unauthenticated") {
    redirect("/login");
  }
  if (ctx.status === "no_organisation") {
    redirect("/onboarding");
  }

  if (options?.allowedRoles) {
    assertAllowedRole(ctx.activeOrg.role, options.allowedRoles);
  }

  return {
    user: ctx.user,
    activeOrg: ctx.activeOrg,
    memberships: ctx.memberships,
  };
}
