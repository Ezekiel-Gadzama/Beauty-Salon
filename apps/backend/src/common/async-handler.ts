import type { Request, Response, NextFunction, RequestHandler } from "express";
import { ZodError } from "zod";
import { isAppError } from "./errors.js";
import type { Logger } from "pino";

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
): RequestHandler {
  return (req, res, next) => {
    void fn(req, res, next).catch(next);
  };
}

export function errorMiddleware(logger: Logger) {
  return (
    err: unknown,
    _req: Request,
    res: Response,
    _next: NextFunction
  ): void => {
    if (err instanceof ZodError) {
      res.status(400).json({
        message: "Validation error",
        code: "VALIDATION",
        details: err.flatten(),
      });
      return;
    }
    if (isAppError(err)) {
      res.status(err.statusCode).json({
        message: err.message,
        code: err.code,
        details: err.details,
      });
      return;
    }
    logger.error({ err }, "unhandled error");
    res.status(500).json({
      message: "Internal server error",
      code: "INTERNAL",
    });
  };
}
