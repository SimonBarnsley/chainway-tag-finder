import { describe, expect, it } from "vitest";
import { signInDestination } from "./sign-in-destination";

describe("sign-in destination", () => {
  it("returns an administrator to their company dashboard after verification, not the public website", () => {
    expect(signInDestination({ companySlug: "simon-barnsley", isAdmin: true, handheld: false }))
      .toEqual({ to: "/$company/admin-dashboard", params: { company: "simon-barnsley" }, replace: true });
  });

  it("returns a basic user to their company dashboard", () => {
    expect(signInDestination({ companySlug: "test-company", isAdmin: false, handheld: false }))
      .toEqual({ to: "/$company/dashboard", params: { company: "test-company" }, replace: true });
  });

  it("preserves the handheld destination after verification", () => {
    expect(signInDestination({ companySlug: "simon-barnsley", isAdmin: true, handheld: true }))
      .toEqual({ to: "/handheld", replace: true });
  });
});