import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { AppError } from "../../errors/app-error.js";
import { userRepository } from "./user.repository.js";
import type { LoginInput, RegisterInput } from "./auth.schemas.js";

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("JWT_SECRET must be configured with at least 32 characters.");
  }
  return secret;
}

function createAccessToken(user: { id: string; platformRole: string }) {
  return jwt.sign({ platformRole: user.platformRole }, getJwtSecret(), {
    subject: user.id,
    expiresIn: "15m"
  });
}

export const authService = {
  async register(input: RegisterInput) {
    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await userRepository.create({
      name: input.name,
      email: input.email,
      passwordHash
    });

    return { user, accessToken: createAccessToken(user) };
  },

  async login(input: LoginInput) {
    const user = await userRepository.findForAuthentication(input.email);
    if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
      throw new AppError("Invalid email or password.", 401);
    }

    const { passwordHash: _passwordHash, ...safeUser } = user;
    return { user: safeUser, accessToken: createAccessToken(user) };
  },

  async getCurrentUser(id: string) {
    const user = await userRepository.findPublicById(id);
    if (!user) {
      throw new AppError("User no longer exists.", 401);
    }
    return user;
  }
};
