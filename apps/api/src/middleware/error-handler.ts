import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { Prisma } from "../generated/client.js";
import { AppError } from "../errors/app-error.js";

export const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof AppError) {
    response.status(error.statusCode).json({ error: { message: error.message } });
    return;
  }
  if (error instanceof ZodError) {
    response.status(400).json({ error: { message: "Invalid request data." } });
    return;
  }
  if (error instanceof SyntaxError && "body" in error) {
    response.status(400).json({ error: { message: "Malformed JSON request body." } });
    return;
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    response.status(409).json({ error: { message: "A record with that value already exists." } });
    return;
  }

  console.error(error);
  response.status(500).json({ error: { message: "Internal server error" } });
};
