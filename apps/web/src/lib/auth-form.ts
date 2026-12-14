import { z } from "zod";

const loginFields = {
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.")),
  password: z.string().min(1, "Password is required.").max(128, "Password must not exceed 128 characters.")
};

const loginSchema = z.object(loginFields);
const registrationSchema = z.object({
  ...loginFields,
  name: z.string().trim().min(1, "Name is required.").max(120, "Name must not exceed 120 characters."),
  password: loginFields.password.min(12, "Password must be at least 12 characters.").refine(
    password => new TextEncoder().encode(password).length <= 72,
    "Password must not exceed 72 UTF-8 bytes."
  )
});

export type AuthFormErrors = Partial<Record<"name" | "email" | "password", string>>;

export function validateAuthForm(input: { name: string; email: string; password: string }, registering: boolean) {
  const result = (registering ? registrationSchema : loginSchema).safeParse(input);
  if (result.success) {
    return { data: result.data };
  }

  const errors: AuthFormErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if (field === "name" || field === "email" || field === "password") {
      errors[field] ??= issue.message;
    }
  }
  return { errors };
}
