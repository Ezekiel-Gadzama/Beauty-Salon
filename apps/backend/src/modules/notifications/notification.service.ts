import type { Logger } from "pino";
import type { RealtimeNotifier } from "../../socket/notifier.js";

export type NotificationContext = {
  tenantId: string;
  channel: string;
  title: string;
  body: string;
  meta?: Record<string, unknown>;
};

export interface NotificationProvider {
  readonly name: string;
  send(ctx: NotificationContext, logger: Logger): Promise<void>;
}

/** SMTP placeholder — wire real transport when env is set */
export class EmailNotificationProvider implements NotificationProvider {
  readonly name = "email";
  async send(ctx: NotificationContext, logger: Logger): Promise<void> {
    if (!process.env.SMTP_HOST) {
      logger.debug({ channel: this.name, ctx }, "notification (stub)");
      return;
    }
    logger.info({ to: "tenant", title: ctx.title }, "email notification queued (stub)");
  }
}

export class TelegramNotificationProvider implements NotificationProvider {
  readonly name = "telegram";
  async send(ctx: NotificationContext, logger: Logger): Promise<void> {
    if (!process.env.TELEGRAM_BOT_TOKEN) {
      logger.debug({ channel: this.name }, "telegram notification (stub)");
      return;
    }
    logger.info({ title: ctx.title }, "telegram notification queued (stub)");
  }
}

export class NoopNotificationProvider implements NotificationProvider {
  constructor(readonly name: string) {}
  async send(_ctx: NotificationContext, _logger: Logger): Promise<void> {
    /* vk / max placeholders */
  }
}

export class NotificationService {
  constructor(
    private readonly providers: NotificationProvider[],
    private readonly notifier: RealtimeNotifier,
    private readonly logger: Logger
  ) {}

  /** Domain events call this; also pushes realtime for parity with existing notifier usage */
  async dispatch(ctx: NotificationContext): Promise<void> {
    for (const p of this.providers) {
      try {
        await p.send(ctx, this.logger);
      } catch (e) {
        this.logger.error({ err: e, provider: p.name }, "notification provider failed");
      }
    }
  }

  get realtime(): RealtimeNotifier {
    return this.notifier;
  }
}
