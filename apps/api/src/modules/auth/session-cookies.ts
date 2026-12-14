import type { CookieOptions, Request, Response } from "express";
import { accessTokenLifetimeSeconds } from "./access-token.js";

const accessCookieName = "worksphere_access";
const refreshCookieName = "worksphere_refresh";

function cookieOptions(path: string): CookieOptions {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" || process.env.WEB_ORIGIN?.startsWith("https://") === true,
    sameSite: "lax",
    path
  };
}

function readCookie(request: Request, name: string) {
  const prefix = `${name}=`;
  return request.headers.cookie?.split(";").map((value) => value.trim())
    .find((value) => value.startsWith(prefix))?.slice(prefix.length);
}

export function accessCredential(request: Request) {
  const authorization = request.get("authorization");
  if (authorization === undefined) {
    return readCookie(request, accessCookieName);
  }
  const [scheme, token, ...extra] = authorization.split(" ");
  return scheme === "Bearer" && token && extra.length === 0 ? token : undefined;
}

export function refreshCredential(request: Request) {
  return readCookie(request, refreshCookieName);
}

export function setSessionCookies(response: Response, credentials: {
  accessToken: string; refreshToken: string; expiresAt: Date;
}) {
  response.cookie(accessCookieName, credentials.accessToken, {
    ...cookieOptions("/api/v1"),
    maxAge: accessTokenLifetimeSeconds * 1000
  });
  response.cookie(refreshCookieName, credentials.refreshToken, {
    ...cookieOptions("/api/v1/auth"),
    expires: credentials.expiresAt
  });
}

export function clearSessionCookies(response: Response) {
  response.clearCookie(accessCookieName, cookieOptions("/api/v1"));
  response.clearCookie(refreshCookieName, cookieOptions("/api/v1/auth"));
}
