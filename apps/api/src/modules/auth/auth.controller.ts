import type { Request, Response } from "express";
import { AppError } from "../../errors/app-error.js";
import { authService } from "./auth.service.js";

const secureCookies = process.env.WEB_ORIGIN?.startsWith("https://") === true;

export const authController = {
  async register(request: Request, response: Response) {
    const result = await authService.register(request.body);
    response.cookie("worksphere_access", result.accessToken, {
      httpOnly: true,
      secure: secureCookies,
      sameSite: "lax",
      path: "/api/v1",
      maxAge: 15 * 60 * 1000
    });
    response.status(201).json({ user: result.user });
  },

  async login(request: Request, response: Response) {
    const result = await authService.login(request.body);
    response.cookie("worksphere_access", result.accessToken, {
      httpOnly: true,
      secure: secureCookies,
      sameSite: "lax",
      path: "/api/v1",
      maxAge: 15 * 60 * 1000
    });
    response.status(200).json({ user: result.user });
  },

  logout(_request: Request, response: Response) {
    response.clearCookie("worksphere_access", {
      httpOnly: true,
      secure: secureCookies,
      sameSite: "lax",
      path: "/api/v1"
    });
    response.status(204).end();
  },

  async me(request: Request, response: Response) {
    if (!request.auth) {
      throw new AppError("Authentication required.", 401);
    }
    const user = await authService.getCurrentUser(request.auth.userId);
    response.status(200).json({ user });
  }
};
