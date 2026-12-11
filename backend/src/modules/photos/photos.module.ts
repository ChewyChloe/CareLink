import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PHOTO_STORAGE, photoStorageFromEnv } from './photo-storage';
import { PhotosController } from './photos.controller';
import { PhotosService } from './photos.service';
import { ContractRedactor } from './contract-redactor';

@Module({
  imports: [AuthModule],
  controllers: [PhotosController],
  providers: [PhotosService, ContractRedactor, { provide: PHOTO_STORAGE, useFactory: () => photoStorageFromEnv() }],
  exports: [PhotosService, PHOTO_STORAGE],
})
export class PhotosModule {}
