import { Router } from "express";
import { probeDatabase } from "../db/readiness.js";

export const readinessRouter = Router();

readinessRouter.get("/", async (_request, response) => {
  response.set("Cache-Control", "no-store");

  try {
    await probeDatabase();
  } catch {
    response.status(503).json({ status: "unavailable", service: "worksphere-api" });
    return;
  }

  response.status(200).json({ status: "ready", service: "worksphere-api" });
});
