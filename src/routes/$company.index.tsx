import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAuth } from "@/hooks/use-auth";
import { isHandheldMode } from "@/lib/handheld-mode";
import { signInDestination } from "@/lib/sign-in-destination";

export const Route = createFileRoute("/$company/")({
  head: () => ({ meta: [{ title: "Company workspace \u2014 ScanLoc8" },{ name: "description", content: "Open your ScanLoc8 company workspace." },{ property: "og:title", content: "Company workspace \u2014 ScanLoc8" },{ property: "og:description", content: "Open your ScanLoc8 company workspace." },{ property: "og:type", content: "website" },{ name: "twitter:card", content: "summary" }] }),
  component: CompanyIndexRedirect,
});

/**
 * The old Scanner page was removed. This route now redirects to the
 * role-appropriate dashboard (or the handheld menu on handheld devices).
 */
function CompanyIndexRedirect() {
  const { company } = Route.useParams();
  const { isAdmin, isLoading, isAuthenticated } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      navigate({ to: "/signin", replace: true });
      return;
    }
    navigate(signInDestination({ companySlug: company, isAdmin, handheld: isHandheldMode() }));
  }, [isLoading, isAuthenticated, isAdmin, company, navigate]);

  return null;
}
