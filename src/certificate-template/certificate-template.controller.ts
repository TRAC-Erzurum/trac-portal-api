import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { extname } from 'path';
import * as crypto from 'crypto';
import { CertificateTemplateService } from './certificate-template.service';
import { FileStorageService } from '../shared/storage';
import { MAX_UPLOAD_BYTES } from '../shared/constants/upload.constants';
import { CreateCertificateTemplateDto } from './dto/create-certificate-template.dto';
import { UpdateCertificateTemplateDto } from './dto/update-certificate-template.dto';
import { CopyCertificateTemplateDto } from './dto/copy-certificate-template.dto';
import { BranchAdminGuard } from '../branch/guards/branch-admin.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { GlobalRole, BranchRole } from '../auth/enums/role.enum';
import { RequestWithUser } from '../shared/types/request.types';

@Controller('branches/:branchId/certificate-templates')
export class CertificateTemplateController {
  constructor(
    private readonly certificateTemplateService: CertificateTemplateService,
    private readonly fileStorage: FileStorageService,
  ) {}

  @Get()
  async findByBranchId(@Param('branchId', ParseUUIDPipe) branchId: string) {
    return this.certificateTemplateService.findByBranchId(branchId);
  }

  @Get(':id')
  async findOne(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.certificateTemplateService.findOne(id, branchId);
  }

  @Post('upload')
  @UseGuards(BranchAdminGuard)
  @Roles(GlobalRole.GUEST)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      fileFilter: (_req, file, callback) => {
        const ext = extname(file.originalname).toLowerCase();
        const allowedExts = ['.jpg', '.jpeg', '.png'];
        if (!allowedExts.includes(ext)) {
          return callback(
            new BadRequestException('error.invalidCertificateImageType'),
            false,
          );
        }
        callback(null, true);
      },
      limits: { fileSize: MAX_UPLOAD_BYTES },
    }),
  )
  async uploadImage(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('error.noFileUploaded');
    }
    const allowedMimes = ['image/jpeg', 'image/png', 'image/x-png'];
    if (!allowedMimes.includes(file.mimetype)) {
      throw new BadRequestException('error.invalidCertificateImageType');
    }
    const filename = `${crypto.randomUUID()}${extname(file.originalname)}`;
    const logicalPath = `uploads/certificate-templates/${filename}`;
    await this.fileStorage.putBytes(logicalPath, file.buffer, file.mimetype);
    return { imagePath: `/uploads/certificate-templates/${filename}` };
  }

  @Post()
  @UseGuards(BranchAdminGuard)
  @Roles(GlobalRole.GUEST)
  async create(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: CreateCertificateTemplateDto,
    @Req() req: RequestWithUser,
  ) {
    return this.certificateTemplateService.create(
      branchId,
      dto,
      req.user.email,
    );
  }

  @Post(':id/copy')
  @UseGuards(BranchAdminGuard)
  @Roles(GlobalRole.GUEST)
  async copy(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CopyCertificateTemplateDto,
    @Req() req: RequestWithUser,
  ) {
    return this.certificateTemplateService.copy(
      id,
      branchId,
      dto,
      req.user.email,
    );
  }

  @Get(':id/usage')
  @UseGuards(BranchAdminGuard)
  @Roles(GlobalRole.GUEST)
  async getUsage(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.certificateTemplateService.findOne(id, branchId);
    return this.certificateTemplateService.getUsage(id);
  }

  @Patch(':id')
  @UseGuards(BranchAdminGuard)
  @Roles(GlobalRole.GUEST)
  async update(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCertificateTemplateDto,
    @Req() req: RequestWithUser,
  ) {
    return this.certificateTemplateService.update(
      id,
      branchId,
      dto,
      req.user.email,
    );
  }

  @Delete(':id')
  @UseGuards(BranchAdminGuard)
  @Roles(GlobalRole.GUEST)
  async remove(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('force') force?: string,
  ) {
    return this.certificateTemplateService.remove(
      id,
      branchId,
      force === 'true',
    );
  }

  @Get(':id/nets-using')
  @UseGuards(BranchAdminGuard)
  @Roles(GlobalRole.GUEST)
  async getNetsUsing(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.certificateTemplateService.findOne(id, branchId);
    return this.certificateTemplateService.getNetsUsingTemplate(id);
  }

  @Get(':id/contests-using')
  @UseGuards(BranchAdminGuard)
  @Roles(GlobalRole.GUEST)
  async getContestsUsing(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.certificateTemplateService.findOne(id, branchId);
    return this.certificateTemplateService.getContestsUsingTemplate(id);
  }
}
