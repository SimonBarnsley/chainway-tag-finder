import { expect, it } from "vitest";
import { matchesSignInCompany } from "./sign-in-company";

it("accepts Simon Barnsley with case-insensitive exact company matching", () => {
  expect(matchesSignInCompany({ company_slug: "simon-barnsley", company_name: "Simon Barnsley" }, " SImon barnsley ", "Simon Barnsley")).toBe(true);
});
it("uses the registered company name when the profile display name is missing", () => {
  expect(matchesSignInCompany({ company_slug: "simon-barnsley", company_name: null }, "Simon Barnsley", "Simon Barnsley")).toBe(true);
});
it("rejects another company", () => {
  expect(matchesSignInCompany({ company_slug: "simon-barnsley", company_name: "Simon Barnsley" }, "Levata", "Simon Barnsley")).toBe(false);
});
it("does not grant pending accounts membership through a matching name", () => {
  expect(matchesSignInCompany({ company_slug: null, company_name: "Simon Barnsley" }, "Simon Barnsley", "Simon Barnsley")).toBe(false);
});