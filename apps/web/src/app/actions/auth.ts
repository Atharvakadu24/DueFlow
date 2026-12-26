"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACTIVE_ORG_COOKIE_NAME, createServerOrgContextDataSource } from "@/lib/auth/org-context";
import {
  createOrganisationSchema,
  normalizeSafeRedirectPath,
  selectOrganisationSchema,
  signInSchema,
  signUpSchema,
} from "@/lib/auth/schemas";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface AuthActionState {
  readonly error: string | null;
  readonly message: string | null;
}

const INITIAL_ERROR = (error: string): AuthActionState => ({
  error,
  message: null,
});

export async function signInAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return INITIAL_ERROR(parsed.error.issues[0]?.message ?? "Invalid sign-in details.");
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    return INITIAL_ERROR("Invalid email or password.");
  }

  const rawRedirect = formData.get("redirectTo");
  const target = normalizeSafeRedirectPath(
    typeof rawRedirect === "string" ? rawRedirect : null,
    "/dashboard",
  );
  redirect(target);
}

export async function signUpAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const parsed = signUpSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return INITIAL_ERROR(parsed.error.issues[0]?.message ?? "Invalid sign-up details.");
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    return INITIAL_ERROR("Unable to create account. Please verify your email and try again.");
  }

  if (data.session) {
    redirect("/onboarding");
  }

  return {
    error: null,
    message: "Check your email to confirm your account before signing in.",
  };
}

export async function signOutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  const cookieStore = await cookies();
  cookieStore.delete(ACTIVE_ORG_COOKIE_NAME);
  redirect("/login");
}

export async function createOrganisationAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const parsed = createOrganisationSchema.safeParse({
    name: formData.get("name"),
    slug: formData.get("slug"),
  });

  if (!parsed.success) {
    return INITIAL_ERROR(parsed.error.issues[0]?.message ?? "Invalid organisation details.");
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    redirect("/login");
  }

  const { data, error } = await supabase.rpc("create_organisation", {
    p_name: parsed.data.name,
    p_slug: parsed.data.slug,
  });

  if (error) {
    if (error.code === "23505") {
      return INITIAL_ERROR("An organisation with this slug already exists.");
    }
    return INITIAL_ERROR("Could not create organisation. Please try again.");
  }

  const created = Array.isArray(data) ? data[0] : data;
  const createdId =
    created && typeof created === "object" && "id" in created && typeof created.id === "string"
      ? created.id
      : null;

  if (createdId) {
    const cookieStore = await cookies();
    cookieStore.set(ACTIVE_ORG_COOKIE_NAME, createdId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    });
  }

  redirect("/dashboard");
}

export async function switchOrganisationAction(formData: FormData): Promise<void> {
  const parsed = selectOrganisationSchema.safeParse({
    orgId: formData.get("orgId"),
  });

  if (!parsed.success) {
    redirect("/dashboard");
  }

  const dataSource = await createServerOrgContextDataSource();
  const user = await dataSource.getAuthenticatedUser();
  if (!user) {
    redirect("/login");
  }

  const memberships = await dataSource.listMemberships(user.id);
  const isMember = memberships.some((m) => m.orgId === parsed.data.orgId);
  if (!isMember) {
    redirect("/dashboard");
  }

  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_ORG_COOKIE_NAME, parsed.data.orgId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });

  redirect("/dashboard");
}
