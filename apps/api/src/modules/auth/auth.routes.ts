import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authController } from "./auth.controller.js";
import { loginSchema, registerSchema } from "./auth.schemas.js";
import { validateBody } from "../../middleware/validate-body.js";
import { AppError } from "../../errors/app-error.js";

export const authRouter = Router();

authRouter.use((request, response, next) => {
  response.setHeader("Cache-Control", "no-store");
  if (request.method === "POST") {
    const origin = request.get("origin");
    const webOrigin = new URL(process.env.WEB_ORIGIN ?? "http://localhost:3000").origin;
    if ((origin !== undefined && origin !== webOrigin) || request.get("sec-fetch-site") === "cross-site") {
      return next(new AppError("Request origin is not allowed.", 403));
    }
  }
  next();
});

authRouter.post("/register", validateBody(registerSchema), authController.register);
authRouter.post("/login", validateBody(loginSchema), authController.login);
authRouter.post("/refresh", authController.refresh);
authRouter.post("/logout", authController.logout);
authRouter.get("/me", authenticate, authController.me);
