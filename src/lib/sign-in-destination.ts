/** Both password sign-in and two-step verification return to the same workspace. */
export function signInDestination({
  companySlug,
  isAdmin,
  handheld,
}: {
  companySlug: string | null;
  isAdmin: boolean;
  handheld: boolean;
}) {
  if (handheld) return { to: "/handheld" as const, replace: true };
  return {
    to: isAdmin ? "/$company/admin-dashboard" as const : "/$company/dashboard" as const,
    params: { company: companySlug ?? "default" },
    replace: true,
  };
}