export const userRoles = [
  "PLATFORM_ADMIN",
  "ORGANIZATION_OWNER",
  "PROJECT_MANAGER",
  "TEAM_MEMBER",
  "AUDITOR"
] as const;

export type UserRole = (typeof userRoles)[number];
export type OrganizationRole = Exclude<UserRole, "PLATFORM_ADMIN">;

export type DashboardSession = {
  userId: string;
  name: string;
  email: string;
  role: UserRole;
  organizationId?: string;
  organizationName?: string;
  organizations: AuthUser["memberships"];
};

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  platformRole: "USER" | "PLATFORM_ADMIN";
  memberships: {
    role: OrganizationRole;
    organization: { id: string; name: string };
  }[];
};

export const roleLabels: Record<UserRole, string> = {
  PLATFORM_ADMIN: "Platform admin",
  ORGANIZATION_OWNER: "Organization owner",
  PROJECT_MANAGER: "Project manager",
  TEAM_MEMBER: "Team member",
  AUDITOR: "Auditor"
};

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && userRoles.includes(value as UserRole);
}

export function getDashboardRole(user: AuthUser, organizationId?: string | null): UserRole | null {
  if (user.platformRole === "PLATFORM_ADMIN") {
    return "PLATFORM_ADMIN";
  }
  if (organizationId) {
    const membership = user.memberships.find((item) => item.organization.id === organizationId);
    if (membership) {
      return membership.role;
    }
  }
  return user.memberships[0]?.role ?? null;
}

export function toDashboardSession(
  user: AuthUser,
  role: UserRole,
  organizationId?: string | null
): DashboardSession {
  const membership =
    user.memberships.find((item) => item.organization.id === organizationId && item.role === role) ??
    user.memberships.find((item) => item.role === role);
  return {
    userId: user.id,
    name: user.name,
    email: user.email,
    role,
    organizations: user.memberships,
    ...(membership
      ? {
          organizationId: membership.organization.id,
          organizationName: membership.organization.name
        }
      : {})
  };
}
