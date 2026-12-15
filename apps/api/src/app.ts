import cors from "cors";
import express from "express";
import helmet from "helmet";
import { randomUUID } from "node:crypto";
import { errorHandler } from "./middleware/error-handler.js";
import { healthRouter } from "./routes/health.js";
import { readinessRouter } from "./routes/readiness.js";
import { openApiRouter } from "./routes/openapi.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { organizationRouter } from "./modules/organizations/organization.routes.js";
import { invitationRouter } from "./modules/invitations/invitation.routes.js";
import { notificationRouter } from "./modules/notifications/notification.routes.js";
import { adminRouter } from "./routes/admin.js";

export const app = express();

app.disable("x-powered-by");
app.use((_request, response, next) => {
  response.setHeader("X-Request-Id", randomUUID());
  next();
});
app.use(helmet());
app.use(cors({
  origin: process.env.WEB_ORIGIN ?? "http://localhost:3000",
  credentials: true,
  exposedHeaders: ["X-Request-Id"]
}));
app.use(express.json({ limit: "1mb" }));

app.use("/api/v1/health", healthRouter);
app.use("/api/v1/ready", readinessRouter);
app.use("/api/v1/openapi.json", openApiRouter);
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/organizations", organizationRouter);
app.use("/api/v1/invitations", invitationRouter);
app.use("/api/v1/notifications", notificationRouter);
app.use("/api/v1/admin", adminRouter);
app.use(errorHandler);
