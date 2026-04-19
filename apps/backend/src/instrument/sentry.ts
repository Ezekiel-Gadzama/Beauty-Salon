import type { Logger } from "pino";

/** Sentry-ready: set `SENTRY_DSN` and add `@sentry/node`; call `Sentry.init` from their docs. */
export function initSentry(logger: Logger): void {
  if (!process.env.SENTRY_DSN) return;
  logger.info("SENTRY_DSN is set — wire @sentry/node in production if needed");
}
