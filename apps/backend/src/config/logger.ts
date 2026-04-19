import pino from "pino";
import type { Env } from "./env.js";

export function createLogger(env: Env) {
  return pino({
    level: env.NODE_ENV === "development" ? "debug" : "info",
    transport:
      env.NODE_ENV === "development"
        ? { target: "pino-pretty", options: { colorize: true } }
        : undefined,
  });
}
