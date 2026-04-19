import { MessageSenderType } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../common/errors.js";
import type { JwtPayload } from "@beauty-salon/types";
import type { RealtimeNotifier } from "../../socket/notifier.js";

export class ConversationService {
  constructor(private readonly notifier: RealtimeNotifier) {}

  async openOrCreate(tenantId: string, customerId: string, staffId?: string | null) {
    return prisma.conversation.upsert({
      where: {
        tenantId_customerId: { tenantId, customerId },
      },
      create: {
        tenantId,
        customerId,
        staffId: staffId ?? undefined,
      },
      update: {},
    });
  }

  async listForTenant(tenantId: string, take = 50, skip = 0) {
    return prisma.conversation.findMany({
      where: { tenantId },
      orderBy: { updatedAt: "desc" },
      take: Math.min(take, 200),
      skip,
      include: {
        customer: { include: { user: { select: { email: true } } } },
        staff: { include: { user: { select: { email: true } } } },
      },
    });
  }

  async messages(conversationId: string, tenantId: string, take = 100, skip = 0) {
    const c = await prisma.conversation.findFirst({
      where: { id: conversationId, tenantId },
    });
    if (!c) throw new AppError(404, "Conversation not found", "NOT_FOUND");
    return prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: "asc" },
      take: Math.min(take, 200),
      skip,
    });
  }

  async postMessage(
    tenantId: string,
    conversationId: string,
    actor: JwtPayload,
    body: string
  ) {
    const conv = await prisma.conversation.findFirst({
      where: { id: conversationId, tenantId },
    });
    if (!conv) throw new AppError(404, "Conversation not found", "NOT_FOUND");

    let senderType: MessageSenderType = MessageSenderType.STAFF;
    const senderUserId: string | undefined = actor.sub;

    if (actor.role === "CUSTOMER") {
      const cust = await prisma.customer.findUnique({ where: { userId: actor.sub } });
      if (!cust || cust.id !== conv.customerId) {
        throw new AppError(403, "Forbidden", "FORBIDDEN");
      }
      senderType = MessageSenderType.CUSTOMER;
    }

    const msg = await prisma.message.create({
      data: {
        conversationId,
        body,
        senderType,
        senderUserId,
      },
    });

    await prisma.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });

    this.notifier.messagePosted(tenantId, {
      conversationId,
      messageId: msg.id,
    });

    return msg;
  }

  async flagForModeration(messageId: string, tenantId: string, reason: string) {
    const msg = await prisma.message.findFirst({
      where: { id: messageId, conversation: { tenantId } },
    });
    if (!msg) throw new AppError(404, "Message not found", "NOT_FOUND");
    return prisma.moderationFlag.create({
      data: { messageId, reason },
    });
  }
}
