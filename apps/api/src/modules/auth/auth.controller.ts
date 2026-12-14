import type { Request, Response } from "express";
import { AppError } from "../../errors/app-error.js";
import { authService } from "./auth.service.js";
import { readAccessToken } from "./access-token.js";
import { sessionRepository } from "./session.repository.js";
import { accessCredential, clearSessionCookies, refreshCredential, setSessionCookies } from "./session-cookies.js";

export const authController = {
  async register(request: Request, response: Response) {
    const result = await authService.register(request.body);
    setSessionCookies(response, result);
    response.status(201).json({ user: result.user });
  },

  async login(request: Request, response: Response) {
    const result = await authService.login(request.body);
    setSessionCookies(response, result);
    response.status(200).json({ user: result.user });
  },

  async refresh(request: Request, response: Response) {
    const credentials = await sessionRepository.rotate(refreshCredential(request));
    if (!credentials) {
      clearSessionCookies(response);
      throw new AppError("Session expired or unavailable. Please sign in again.", 401);
    }
    setSessionCookies(response, credentials);
    response.status(204).end();
  },

  async logout(request: Request, response: Response) {
    await sessionRepository.revoke(readAccessToken(accessCredential(request)), refreshCredential(request));
    clearSessionCookies(response);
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
