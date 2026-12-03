import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { isHandheldMode } from "@/lib/handheld-mode";
import { signInDestination } from "@/lib/sign-in-destination";
import { matchesSignInCompany } from "@/lib/sign-in-company";
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import scanLoc8Logo from "@/assets/scanloc8-logo.jpg.asset.json";

export const Route = createFileRoute("/signin")({
  component: SignInPage,
  head: () => ({
    meta: [
      { title: "Sign In — ScanLoc8" },
      {
        name: "description",
        content: "Sign in to ScanLoc8, the UHF RFID tag scanning and tracking system.",
      },
      { property: "og:title", content: "Sign In — ScanLoc8" },
      {
        property: "og:description",
        content: "Sign in to ScanLoc8, the UHF RFID tag scanning and tracking system.",
      },
      { name: "twitter:card", content: "summary" },
      { property: "og:type", content: "website" },
    ],
  }),
});

function SignInPage() {
  const { signIn, isAuthenticated, isAdmin, companySlug, isLoading } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // True while a sign-in submission is validating the entered company, so the
  // auto-redirect effect waits until we know the user belongs to that company.
  const [checkingCompany, setCheckingCompany] = useState(false);
  const [submissionStarted, setSubmissionStarted] = useState(false);

  useEffect(() => {
    if (checkingCompany || submissionStarted) return; // a failed company read must not auto-redirect
    if (!isLoading && isAuthenticated) {
      navigate(signInDestination({ companySlug, isAdmin, handheld: isHandheldMode() }));
    }
  }, [isAuthenticated, isLoading, isAdmin, companySlug, checkingCompany, submissionStarted, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const company = companyName.trim();
    if (!company) {
      toast.error("Please enter your company name");
      return;
    }
    setLoading(true);
    setCheckingCompany(true);
    setSubmissionStarted(true);

    try {
      await signIn(email, password);

      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw new Error("Your sign-in session could not be checked. Please try again.");
      if (!user) throw new Error("Your sign-in session could not be confirmed. Please try again.");
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("company_slug, company_name, pending_company_name")
        .eq("user_id", user?.id ?? "")
        .single();
      if (profileError) throw new Error("Your company details could not be loaded. Please try signing in again; this does not mean you are not registered.");

      if (profile && !profile.company_slug && profile.pending_company_name) {
        await supabase.auth.signOut();
        toast.error(`Your request to join "${profile.pending_company_name}" is waiting for an administrator to approve it.`);
        return;
      }
      let registeredName: string | null = null;
      if (profile?.company_slug) {
        const { data: registeredCompany, error: companyError } = await supabase
          .from("companies")
          .select("name")
          .eq("slug", profile.company_slug)
          .maybeSingle();
        if (companyError) throw new Error("Your registered company could not be checked. Please try again.");
        registeredName = registeredCompany?.name ?? null;
      }
      if (!profile || !matchesSignInCompany(profile, company, registeredName)) {
        // Not registered under the entered company — reject and sign back out.
        await supabase.auth.signOut();
        toast.error(
          `You are not registered under "${company}". Check the spelling or contact your administrator.`
        );
        return;
      }

      const { data: roles, error: rolesError } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id);
      if (rolesError) throw new Error("Your account permissions could not be loaded. Please try again.");
      const roleSet = new Set((roles ?? []).map((r) => r.role as string));
      const admin = roleSet.has("admin") || roleSet.has("super_admin");

      toast.success("Logged in successfully");
      navigate(signInDestination({ companySlug: profile.company_slug, isAdmin: admin, handheld: isHandheldMode() }));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Login failed";
      toast.error(msg);
    } finally {
      setLoading(false);
      setCheckingCompany(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <img
            src={scanLoc8Logo.url}
            alt="ScanLoc8"
            className="mx-auto mb-4 h-auto w-full max-w-xs rounded-lg object-contain"
          />
          <h1 className="font-heading text-2xl font-bold text-foreground">Sign In</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Enter your company and credentials to access the system
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="company">Company</Label>
            <Input
              id="company"
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="Your company name"
              autoComplete="organization"
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Signing in..." : "Sign In"}
          </Button>

          <p className="text-center text-sm">
            <Link to="/forgot-password" className="text-primary hover:underline">
              Forgot your password?
            </Link>
          </p>
        </form>

        <p className="text-center text-sm text-muted-foreground">
          Don't have an account?{" "}
          <Link to="/signup" className="text-primary hover:underline">
            Sign up
          </Link>
        </p>

        <p className="text-center text-xs text-muted-foreground">
          By signing in you agree to our{" "}
          <Link to="/terms" className="text-primary hover:underline">Terms of Service</Link>
          {" "}and{" "}
          <Link to="/privacy" className="text-primary hover:underline">Privacy Policy</Link>.
        </p>
      </div>
    </div>
  );
}
