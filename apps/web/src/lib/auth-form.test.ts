import { expect, it } from "vitest";
import { validateAuthForm } from "./auth-form";

it("normalizes registration identity fields without trimming the password", () => {
  const password = " a-valid-password ";
  expect(validateAuthForm({ name: " Owner ", email: " Owner@Example.Test ", password }, true)).toEqual({
    data: { name: "Owner", email: "owner@example.test", password }
  });
});

it("reports field errors including the bcrypt byte boundary", () => {
  expect(validateAuthForm({ name: " ", email: "bad", password: "界".repeat(25) }, true)).toEqual({
    errors: {
      name: "Name is required.",
      email: "Enter a valid email address.",
      password: "Password must not exceed 72 UTF-8 bytes."
    }
  });
});

it("keeps registration-only rules out of login", () => {
  expect(validateAuthForm({ name: "", email: "member@example.test", password: "old" }, false)).toEqual({
    data: { email: "member@example.test", password: "old" }
  });
});
