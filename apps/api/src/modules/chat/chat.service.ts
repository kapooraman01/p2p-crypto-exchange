import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ChatRoomKind, ChatRoomStatus, NotificationKind, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

/**
 * ChatService owns all the chat-room data plus the per-user "support" room
 * with admins. It is agnostic of transport (HTTP vs Socket.IO), the gateway
 * delegates here for state changes.
 */
@Injectable()
export class ChatService {
  constructor(private readonly prisma: PrismaService) {}

  /** Ensure an order room exists with buyer + seller as members. */
  async ensureOrderRoom(orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    return this.prisma.$transaction(async (tx) => {
      let room = await tx.chatRoom.findUnique({ where: { orderId } });
      if (!room) {
        room = await tx.chatRoom.create({
          data: { kind: ChatRoomKind.ORDER, orderId, status: ChatRoomStatus.ACTIVE },
        });
        await tx.chatMember.createMany({
          data: [
            { roomId: room.id, userId: order.buyerId, isAdmin: false },
            { roomId: room.id, userId: order.sellerId, isAdmin: false },
          ],
          skipDuplicates: true,
        });
      }
      return room;
    });
  }

  /** Ensure a user's support room exists. */
  async ensureSupportRoom(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.chatRoom.findFirst({
        where: {
          kind: ChatRoomKind.SUPPORT,
          status: ChatRoomStatus.ACTIVE,
          members: { some: { userId, isAdmin: false } },
        },
      });
      if (existing) return existing;
      const room = await tx.chatRoom.create({
        data: { kind: ChatRoomKind.SUPPORT, status: ChatRoomStatus.ACTIVE },
      });
      await tx.chatMember.create({
        data: { roomId: room.id, userId, isAdmin: false },
      });
      return room;
    });
  }

  /** Make sure a user can read/write to a room. Admins can always join. */
  async assertAccess(roomId: string, userId: string, role: 'USER' | 'ADMIN'): Promise<void> {
    const member = await this.prisma.chatMember.findUnique({
      where: { roomId_userId: { roomId, userId } },
    });
    if (!member && role === 'ADMIN') {
      // Auto-join admins on demand.
      await this.prisma.chatMember.create({
        data: { roomId, userId, isAdmin: true },
      });
      return;
    }
    if (!member) {
      throw new ForbiddenException({ message: 'Not a chat member', reasonCode: 'NOT_CHAT_MEMBER' });
    }
  }

  async listMessages(roomId: string, userId: string, role: 'USER' | 'ADMIN', limit = 100) {
    await this.assertAccess(roomId, userId, role);
    return this.prisma.chatMessage.findMany({
      where: { roomId },
      orderBy: { createdAt: 'asc' },
      take: Math.min(limit, 500),
      include: { author: { select: { id: true, username: true, displayName: true } } },
    });
  }

  async sendMessage(
    roomId: string,
    authorId: string,
    role: 'USER' | 'ADMIN',
    body: string,
    attachmentKey?: string,
  ) {
    await this.assertAccess(roomId, authorId, role);
    const room = await this.prisma.chatRoom.findUnique({
      where: { id: roomId },
      include: { members: true },
    });
    if (!room) throw new NotFoundException('Room not found');
    if (room.status !== ChatRoomStatus.ACTIVE) {
      throw new BadRequestException({
        message: 'Room is closed',
        reasonCode: 'ROOM_CLOSED',
      });
    }
    const message = await this.prisma.chatMessage.create({
      data: { roomId, authorId, body, attachmentKey: attachmentKey ?? null },
      include: { author: { select: { id: true, username: true, displayName: true } } },
    });
    // Fan-out notifications to all members except the author. The transport
    // layer (gateway) also pushes a live event; notifications survive across
    // sessions.
    const others = room.members.filter((m) => m.userId !== authorId).map((m) => m.userId);
    if (others.length > 0) {
      await this.prisma.notification.createMany({
        data: others.map((uid) => ({
          userId: uid,
          kind: NotificationKind.GENERIC,
          payload: { roomId, messageId: message.id, preview: body.slice(0, 80) } as Prisma.InputJsonValue,
        })),
      });
    }
    return message;
  }

  async closeRoom(roomId: string) {
    await this.prisma.chatRoom.update({
      where: { id: roomId },
      data: { status: ChatRoomStatus.CLOSED, closedAt: new Date() },
    });
  }

  async listMyRooms(userId: string) {
    return this.prisma.chatRoom.findMany({
      where: { members: { some: { userId } } },
      include: {
        order: { select: { id: true, status: true } },
        _count: { select: { messages: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }
}
