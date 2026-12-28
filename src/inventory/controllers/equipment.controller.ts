import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFiles,
  UseFilters,
  UseInterceptors,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { extname } from 'path';
import { Roles } from '../../auth/decorators/roles.decorator';
import { FileStorageService } from '../../shared/storage';
import { MAX_UPLOAD_BYTES } from '../../shared/constants/upload.constants';
import { GlobalRole, BranchRole } from '../../auth/enums/role.enum';
import { MembershipService } from '../../branch/services/membership.service';
import { EquipmentService } from '../services/equipment.service';
import {
  EquipmentStationService,
  StationActor,
} from '../services/equipment-station.service';
import { AprsValidationFilter } from '../../aprs/filters/aprs-validation.filter';
import {
  CreateEquipmentDto,
  UpdateEquipmentDto,
  EquipmentQueryDto,
  CreateEquipmentRelationDto,
} from '../dto';
import { OwnerType } from '../enums/owner-type.enum';
import { Equipment } from '../entities/equipment.entity';
import {
  canManageEquipment,
  EquipmentOwnership,
} from '../utils/equipment-access.util';

@Controller('equipment')
@Roles(BranchRole.VOLUNTEER)
export class EquipmentController {
  constructor(
    private readonly equipmentService: EquipmentService,
    private readonly fileStorage: FileStorageService,
    private readonly membershipService: MembershipService,
    private readonly stationService: EquipmentStationService,
  ) {}

  @Get('operator/:operatorId')
  async findByOperator(
    @Param('operatorId') operatorId: string,
    @Query() query: EquipmentQueryDto,
    @Req() req: any,
  ) {
    const result = await this.equipmentService.findByOperator(
      operatorId,
      query,
      req.user.operatorId,
    );
    return {
      ...result,
      data: await this.stationService.attach(
        result.data,
        this.stationActor(req),
      ),
    };
  }

  @Get('branch/:branchId')
  async findByBranch(
    @Param('branchId') branchId: string,
    @Query() query: EquipmentQueryDto,
    @Req() req: any,
  ) {
    const includeHidden = await this.canManage(
      { ownerType: OwnerType.BRANCH, branchId },
      req,
    );
    return this.equipmentService.findByBranch(branchId, query, includeHidden);
  }

  @Get('branch/:branchId/members')
  findBranchMembersEquipment(
    @Param('branchId') branchId: string,
    @Query() query: EquipmentQueryDto,
  ) {
    return this.equipmentService.findBranchMembersEquipment(branchId, query);
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @Req() req: any) {
    const equipment = await this.equipmentService.findOne(id);
    if (await this.canManage(equipment, req)) {
      return this.withStation(equipment, req);
    }
    if (!equipment.isVisible) {
      throw new NotFoundException('error.equipmentNotFound');
    }
    return this.withStation(this.withoutHiddenRelations(equipment), req);
  }

  @Post()
  @UseFilters(AprsValidationFilter)
  async create(@Body() dto: CreateEquipmentDto, @Req() req: any) {
    if (!(await this.canManage(dto, req))) {
      throw new ForbiddenException('error.noPermission');
    }
    const equipment = await this.equipmentService.create(
      dto,
      req.user.email,
      this.stationActor(req),
    );
    return this.withStation(equipment, req);
  }

  @Patch(':id')
  @UseFilters(AprsValidationFilter)
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateEquipmentDto,
    @Req() req: any,
  ) {
    await this.verifyOwnership(id, req);
    const equipment = await this.equipmentService.update(
      id,
      dto,
      req.user.email,
      this.stationActor(req),
    );
    return this.withStation(equipment, req);
  }

  @Delete(':id')
  async delete(@Param('id') id: string, @Req() req: any) {
    await this.verifyOwnership(id, req);
    return this.equipmentService.delete(id);
  }

  @Post(':id/photos')
  @UseInterceptors(
    FilesInterceptor('photos', 5, {
      storage: memoryStorage(),
      fileFilter: (_req, file, cb) => {
        if (!file.originalname.match(/\.(jpg|jpeg|png|webp)$/i)) {
          return cb(new BadRequestException('error.invalidFileType'), false);
        }
        cb(null, true);
      },
      limits: { fileSize: MAX_UPLOAD_BYTES },
    }),
  )
  async uploadPhotos(
    @Param('id') id: string,
    @UploadedFiles() files: Express.Multer.File[],
    @Req() req: any,
  ) {
    if (!files?.length) {
      throw new BadRequestException('error.noFileUploaded');
    }
    await this.verifyOwnership(id, req);
    const filePaths: string[] = [];
    for (const f of files) {
      const filename = `${crypto.randomUUID()}${extname(f.originalname)}`;
      const logicalPath = `uploads/equipment/${filename}`;
      await this.fileStorage.putBytes(logicalPath, f.buffer, f.mimetype);
      filePaths.push(logicalPath);
    }
    return this.equipmentService.uploadPhotos(id, filePaths);
  }

  @Delete(':id/photos/:photoId')
  async deletePhoto(
    @Param('id') id: string,
    @Param('photoId') photoId: string,
    @Req() req: any,
  ) {
    await this.verifyOwnership(id, req);
    return this.equipmentService.deletePhoto(id, photoId);
  }

  @Post(':id/relations')
  async addRelation(
    @Param('id') id: string,
    @Body() dto: CreateEquipmentRelationDto,
    @Req() req: any,
  ) {
    await this.verifyOwnership(id, req);
    return this.equipmentService.addRelation(id, dto, req.user.email);
  }

  @Delete(':id/relations/:relationId')
  async removeRelation(
    @Param('id') id: string,
    @Param('relationId') relationId: string,
    @Req() req: any,
  ) {
    await this.verifyOwnership(id, req);
    return this.equipmentService.removeRelation(id, relationId);
  }

  private async verifyOwnership(id: string, req: any): Promise<void> {
    if (req.user.role === GlobalRole.SUPER_ADMIN) return;

    const equipment = await this.equipmentService.findOne(id);
    if (!(await this.canManage(equipment, req))) {
      throw new ForbiddenException('error.noPermission');
    }
  }

  private canManage(equipment: EquipmentOwnership, req: any): Promise<boolean> {
    return canManageEquipment(
      equipment,
      {
        isSuperAdmin: req.user.role === GlobalRole.SUPER_ADMIN,
        operatorId: req.user.operatorId,
      },
      (branchId) =>
        this.membershipService.canActAsBranchLeaderOnBranch(
          req.user.id,
          branchId,
        ),
    );
  }

  /** Related items share the owner, so hidden ones are dropped for other viewers. */
  private withoutHiddenRelations(equipment: Equipment): Equipment {
    equipment.relationsAsSource = equipment.relationsAsSource?.filter(
      (r) => r.targetEquipment?.isVisible !== false,
    );
    equipment.relationsAsTarget = equipment.relationsAsTarget?.filter(
      (r) => r.sourceEquipment?.isVisible !== false,
    );
    return equipment;
  }

  private stationActor(req: any): StationActor {
    return {
      userId: req.user.id,
      operatorId: req.user.operatorId,
      isSuperAdmin: req.user.role === GlobalRole.SUPER_ADMIN,
    };
  }

  private async withStation(equipment: Equipment, req: any) {
    const [result] = await this.stationService.attach(
      [equipment],
      this.stationActor(req),
    );
    return result;
  }
}
