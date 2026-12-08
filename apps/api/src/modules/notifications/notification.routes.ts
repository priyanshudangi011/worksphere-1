import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { notificationController } from "./notification.controller.js";

export const notificationRouter = Router();

notificationRouter.use(authenticate);
notificationRouter.get("/", notificationController.list);
notificationRouter.patch("/:notificationId/read", notificationController.markRead);
notificationRouter.patch("/:notificationId/unread", notificationController.markUnread);
