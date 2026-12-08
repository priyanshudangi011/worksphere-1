import { z } from "zod";

function validateBcryptPasswordLength(password: string, context: z.RefinementCtx) {
  if (Buffer.byteLength(password, "utf8") > 72) {
    context.addIssue({ code: "custom", message: "Password must not exceed 72 UTF-8 bytes." });
  }
}

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(12).max(128).superRefine(validateBcryptPasswordLength)
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(1).max(128).superRefine(validateBcryptPasswordLength)
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
