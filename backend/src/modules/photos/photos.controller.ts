import { Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { AuthGuard, AuthenticatedUser } from '../auth/guards/auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import { MAX_PHOTO_BYTES, PhotosService } from './photos.service';

const upload = FileInterceptor('photo', { limits: { fileSize: MAX_PHOTO_BYTES, files: 1 } });
type File = { buffer: Buffer } | undefined;

@Controller()
@UseGuards(AuthGuard, CsrfOriginGuard)
export class PhotosController {
  constructor(private readonly photos: PhotosService) {}

  @Get('children/:childId/contract-photos')
  contract(@CurrentUser() u: AuthenticatedUser, @Param('childId') childId: string) { return this.photos.listContract(u.id, childId); }

  @Post('children/:childId/contract-photos')
  @UseInterceptors(upload)
  addContract(@CurrentUser() u: AuthenticatedUser, @Param('childId') childId: string, @UploadedFile() f: File) { return this.photos.addContract(u.id, childId, f); }

  @Post('children/:childId/contract-photos/read')
  @HttpCode(HttpStatus.OK)
  readContract(@CurrentUser() u: AuthenticatedUser, @Param('childId') childId: string) { return this.photos.readContract(u.id, childId); }

  @Delete('children/:childId/contract-photos/:photoId')
  removeContract(@CurrentUser() u: AuthenticatedUser, @Param('childId') childId: string, @Param('photoId') photoId: string) { return this.photos.removeContract(u.id, childId, photoId); }

  @Post('care-events/:eventId/photos')
  @UseInterceptors(upload)
  addToEvent(@CurrentUser() u: AuthenticatedUser, @Param('eventId') eventId: string, @UploadedFile() f: File) { return this.photos.addToEvent(u.id, eventId, f); }

  @Delete('care-events/:eventId/photos/:photoId')
  @HttpCode(HttpStatus.OK)
  removeFromEvent(@CurrentUser() u: AuthenticatedUser, @Param('eventId') eventId: string, @Param('photoId') photoId: string) { return this.photos.removeFromEvent(u.id, eventId, photoId); }

  /** The picture itself. Private: only for people who can see the child, and never cached by shared caches. */
  @Get('photos/:photoId')
  async read(@CurrentUser() u: AuthenticatedUser, @Param('photoId') photoId: string, @Res() res: Response) {
    const p = await this.photos.read(u.id, photoId);
    res.setHeader('Content-Type', p.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline');
    res.end(p.data);
  }
}
