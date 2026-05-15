import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/auth/current-user.decorator';
import { ValidatedZodPipe } from '../../common/pipes/zod-body.pipe';
import { ChatService } from './chat.service';
import { SendMessageDto, SendMessageSchema } from './chat.dto';
import { ChatGateway } from './chat.gateway';

@UseGuards(JwtAuthGuard)
@Controller('chat')
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly gateway: ChatGateway,
  ) {}

  @Get('rooms')
  listRooms(@CurrentUser() me: AuthUser) {
    return this.chat.listMyRooms(me.id);
  }

  @Post('order/:orderId/ensure')
  ensureOrderRoom(@CurrentUser() me: AuthUser, @Param('orderId') orderId: string) {
    return this.chat.ensureOrderRoom(orderId);
  }

  @Post('support/ensure')
  ensureSupport(@CurrentUser() me: AuthUser) {
    return this.chat.ensureSupportRoom(me.id);
  }

  @Get(':roomId/messages')
  list(@CurrentUser() me: AuthUser, @Param('roomId') roomId: string) {
    return this.chat.listMessages(roomId, me.id, me.role);
  }

  @Post(':roomId/messages')
  async send(
    @CurrentUser() me: AuthUser,
    @Param('roomId') roomId: string,
    @Body(new ValidatedZodPipe(SendMessageSchema)) dto: SendMessageDto,
  ) {
    const message = await this.chat.sendMessage(roomId, me.id, me.role, dto.body, dto.attachmentKey);
    this.gateway.emitToRoom(roomId, 'chat:message', message);
    return message;
  }
}
