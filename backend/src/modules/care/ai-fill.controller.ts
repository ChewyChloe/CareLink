import { Body, Controller, HttpCode, HttpStatus, Param, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import { AuthGuard, AuthenticatedUser } from '../auth/guards/auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { MAX_AUDIO_BYTES } from '../ai/provider/gemini-transcription.provider';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { AiFillService } from './ai-fill.service';

export class AiFillDto {
  @IsOptional() @IsString() @MaxLength(1000)
  text?: string;
}

@Controller()
@UseGuards(AuthGuard, CsrfOriginGuard)
export class AiFillController {
  constructor(private readonly aiFill: AiFillService) {}

  /**
   * POST /api/children/:childId/ai-fill — a sentence (`text`) or a voice note (multipart `audio`)
   * becomes records to check. Saves nothing.
   */
  @Post('children/:childId/ai-fill')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('audio', { limits: { fileSize: MAX_AUDIO_BYTES, files: 1 } }))
  fill(
    @CurrentUser() user: AuthenticatedUser,
    @Param('childId') childId: string,
    @Body() body: AiFillDto,
    @UploadedFile() audio?: { buffer: Buffer; mimetype: string },
  ) {
    return this.aiFill.fill(childId, user.id, {
      text: typeof body?.text === 'string' ? body.text : undefined,
      audio: audio ? { data: audio.buffer, mimeType: audio.mimetype } : undefined,
    });
  }
}
