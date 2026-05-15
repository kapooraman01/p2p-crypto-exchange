import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { parse as parseCookie } from 'cookie';
import { Server, Socket } from 'socket.io';
import { EnvService } from '../../common/config/env.service';
import { ChatService } from './chat.service';
import { PrismaService } from '../../common/prisma/prisma.service';

interface SocketUser {
  id: string;
  role: 'USER' | 'ADMIN';
}

@WebSocketGateway({
  path: '/realtime',
  cors: { credentials: true, origin: true },
})
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server!: Server;
  private readonly logger = new Logger(ChatGateway.name);

  constructor(
    private readonly chat: ChatService,
    private readonly jwt: JwtService,
    private readonly env: EnvService,
    private readonly prisma: PrismaService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    try {
      const user = await this.authenticate(client);
      (client.data as any).user = user;
      // Auto-join all rooms the user is a member of.
      const memberships = await this.prisma.chatMember.findMany({
        where: { userId: user.id },
        select: { roomId: true },
      });
      for (const m of memberships) client.join(`room:${m.roomId}`);
      client.join(`user:${user.id}`);
      this.logger.log(
        `Socket connected: ${client.id} as ${user.id} (${user.role}); joined ${memberships.length} rooms`,
      );
    } catch (err) {
      this.logger.warn(`Socket auth failed: ${(err as Error).message}`);
      client.disconnect(true);
    }
  }

  async handleDisconnect(client: Socket): Promise<void> {
    this.logger.log(`Socket disconnected: ${client.id}`);
  }

  // ---------- Client → server: join an order room ----------
  @SubscribeMessage('chat:joinOrder')
  async onJoinOrder(@ConnectedSocket() client: Socket, @MessageBody() data: { orderId: string }) {
    const user = (client.data as any).user as SocketUser;
    const room = await this.chat.ensureOrderRoom(data.orderId);
    await this.chat.assertAccess(room.id, user.id, user.role);
    client.join(`room:${room.id}`);
    return { roomId: room.id };
  }

  @SubscribeMessage('chat:joinSupport')
  async onJoinSupport(@ConnectedSocket() client: Socket) {
    const user = (client.data as any).user as SocketUser;
    const room = await this.chat.ensureSupportRoom(user.id);
    client.join(`room:${room.id}`);
    return { roomId: room.id };
  }

  @SubscribeMessage('chat:send')
  async onSend(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { roomId: string; body: string; attachmentKey?: string },
  ) {
    const user = (client.data as any).user as SocketUser;
    const message = await this.chat.sendMessage(
      data.roomId,
      user.id,
      user.role,
      data.body,
      data.attachmentKey,
    );
    this.server.to(`room:${data.roomId}`).emit('chat:message', message);
    return message;
  }

  // ---------- Server-side push helpers (called by other modules) ----------
  emitToRoom(roomId: string, event: string, payload: unknown): void {
    this.server.to(`room:${roomId}`).emit(event, payload);
  }

  emitToUser(userId: string, event: string, payload: unknown): void {
    this.server.to(`user:${userId}`).emit(event, payload);
  }

  // ---------- Auth ----------
  private async authenticate(client: Socket): Promise<SocketUser> {
    // Allow either Authorization Bearer or cookie-based JWT for browser clients.
    let token: string | null =
      (client.handshake.auth?.token as string | undefined) ?? null;
    if (!token) {
      const authHeader = client.handshake.headers['authorization'];
      if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        token = authHeader.slice('Bearer '.length);
      }
    }
    if (!token) {
      const rawCookie = client.handshake.headers.cookie;
      if (rawCookie) {
        const parsed = parseCookie(rawCookie);
        token = parsed['exchange_access'] ?? parsed['access_token'] ?? null;
      }
    }
    if (!token) throw new Error('No auth token');
    const payload = this.jwt.verify(token, { secret: this.env.get('JWT_ACCESS_SECRET') }) as {
      sub: string;
      role: 'USER' | 'ADMIN';
    };
    return { id: payload.sub, role: payload.role };
  }
}
