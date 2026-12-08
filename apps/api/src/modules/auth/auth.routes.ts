import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authController } from "./auth.controller.js";
import { loginSchema, registerSchema } from "./auth.schemas.js";
import { validateBody } from "../../middleware/validate-body.js";

export const authRouter = Router();

authRouter.post("/register", validateBody(registerSchema), authController.register);
authRouter.post("/login", validateBody(loginSchema), authController.login);
authRouter.post("/logout", authenticate, authController.logout);
authRouter.get("/me", authenticate, authController.me);
