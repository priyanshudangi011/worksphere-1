import bcrypt from "bcryptjs";
import { prisma } from "../../db/prisma.js";
import { AppError } from "../../errors/app-error.js";
import { userRepository } from "./user.repository.js";
import { sessionRepository } from "./session.repository.js";
import type { LoginInput, RegisterInput } from "./auth.schemas.js";

export const authService = {
  async register(input: RegisterInput) {
    const passwordHash = await bcrypt.hash(input.password, 12);
    return prisma.$transaction(async (transaction) => {
      const user = await userRepository.create({
        name: input.name,
        email: input.email,
        passwordHash
      }, transaction);
      return { user, ...await sessionRepository.create(user, transaction) };
    });
  },

  async login(input: LoginInput) {
    const user = await userRepository.findForAuthentication(input.email);
    if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
      throw new AppError("Invalid email or password.", 401);
    }

    const { passwordHash: _passwordHash, ...safeUser } = user;
    const credentials = await prisma.$transaction((transaction) => sessionRepository.create(safeUser, transaction));
    return { user: safeUser, ...credentials };
  },

  async getCurrentUser(id: string) {
    const user = await userRepository.findPublicById(id);
    if (!user) {
      throw new AppError("User no longer exists.", 401);
    }
    return user;
  }
};
