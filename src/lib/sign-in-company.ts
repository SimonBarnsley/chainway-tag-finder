type CompanyProfile = { company_slug: string | null; company_name: string | null };

export function matchesSignInCompany(profile: CompanyProfile, enteredName: string, registeredName: string | null): boolean {
  if (!profile.company_slug) return false;
  const name = registeredName ?? profile.company_name;
  return !!name && name.trim().toLowerCase() === enteredName.trim().toLowerCase();
}