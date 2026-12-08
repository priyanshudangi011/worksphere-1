import { prisma } from "../../db/prisma.js";

export const userRepository = {
  create(input: { name: string; email: string; passwordHash: string }) {
    return prisma.user.create({
      data: input,
      select: { id: true, name: true, email: true, platformRole: true }
    });
  },

  findForAuthentication(email: string) {
    return prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        name: true,
        email: true,
        passwordHash: true,
        platformRole: true
      }
    });
  },

  findPublicById(id: string) {
    return prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        email: true,
        platformRole: true,
        memberships: {
          select: {
            role: true,
            organization: { select: { id: true, name: true } }
          },
          orderBy: { joinedAt: "asc" }
        }
      }
    });
  }
};
