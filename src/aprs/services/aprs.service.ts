import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { EquipmentCategory } from '../../inventory/entities/equipment-category.entity';
import { EquipmentStatus } from '../../inventory/entities/equipment-status.entity';
import { Equipment } from '../../inventory/entities/equipment.entity';
import { OwnerType } from '../../inventory/enums/owner-type.enum';
import { Operator } from '../../operator/entities/operator.entity';
import {
  AprsDeviceResponse,
  AprsEquipmentOptions,
  AprsEquipmentRef,
  AprsMeResponse,
} from '../dto/aprs-responses';
import { CreateAprsDeviceDto } from '../dto/create-aprs-device.dto';
import { UpdateAprsDeviceDto } from '../dto/update-aprs-device.dto';
import { AprsConsent } from '../entities/aprs-consent.entity';
import { AprsDevice } from '../entities/aprs-device.entity';
import { APRS_CONFIG_CHANGED } from '../events/aprs.events';
import { AprsConnectionService } from './aprs-connection.service';
import { AprsSettingsService } from './aprs-settings.service';

/** AX.25 address limit: call sign, hyphen and SSID. */
const MAX_STATION_LENGTH = 9;

/** The caller's operator, with a verified current call sign. */
interface AprsOperator {
  id: string;
  callSign: string;
}

@Injectable()
export class AprsService {
  constructor(
    @InjectRepository(AprsConsent)
    private readonly consentRepository: Repository<AprsConsent>,
    @InjectRepository(AprsDevice)
    private readonly deviceRepository: Repository<AprsDevice>,
    @InjectRepository(Operator)
    private readonly operatorRepository: Repository<Operator>,
    @InjectRepository(Equipment)
    private readonly equipmentRepository: Repository<Equipment>,
    @InjectRepository(EquipmentCategory)
    private readonly categoryRepository: Repository<EquipmentCategory>,
    private readonly dataSource: DataSource,
    private readonly settingsService: AprsSettingsService,
    private readonly connectionService: AprsConnectionService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async getMe(userId: string): Promise<AprsMeResponse> {
    return this.buildMe(userId, await this.requireEligible(userId));
  }

  async acceptConsent(userId: string, email: string): Promise<AprsMeResponse> {
    const operator = await this.requireEligible(userId);
    // A repeated consent keeps the first acceptance date.
    await this.consentRepository
      .createQueryBuilder()
      .insert()
      .values({
        userId,
        acceptedAt: new Date(),
        createdBy: email,
        updatedBy: [],
      })
      .orIgnore()
      .execute();
    this.eventEmitter.emit(APRS_CONFIG_CHANGED);
    return this.buildMe(userId, operator);
  }

  /** Devices, pairings and positions go with the consent row (cascade). */
  async deleteConsent(userId: string): Promise<void> {
    await this.consentRepository.delete({ userId });
    this.eventEmitter.emit(APRS_CONFIG_CHANGED);
  }

  async getEquipmentOptions(userId: string): Promise<AprsEquipmentOptions> {
    const operator = await this.requireEligible(userId);
    const [owned, devices, categories] = await Promise.all([
      this.equipmentRepository.find({
        where: { ownerType: OwnerType.OPERATOR, operatorId: operator.id },
        relations: { category: true },
        order: { createdAt: 'ASC' },
      }),
      this.deviceRepository.find({ where: { userId } }),
      this.findOfferedCategories(),
    ]);
    const paired = new Set(devices.map((device) => device.equipmentId));
    return {
      equipment: owned
        .filter((equipment) => !paired.has(equipment.id))
        .map((equipment) => this.toEquipmentRef(equipment)),
      categories: categories.map(({ id, name }) => ({ id, name })),
    };
  }

  async createDevice(
    userId: string,
    email: string,
    dto: CreateAprsDeviceDto,
  ): Promise<AprsDeviceResponse> {
    const operator = await this.requireEligible(userId);
    if (dto.equipmentId && dto.newEquipment) {
      throw new BadRequestException('error.invalidData');
    }
    if (
      this.stationCallSign(operator.callSign, dto.ssid).length >
      MAX_STATION_LENGTH
    ) {
      throw new BadRequestException('error.invalidData');
    }

    const id = await this.save(() =>
      this.dataSource.transaction(async (manager) => {
        const consented = await manager.existsBy(AprsConsent, { userId });
        if (!consented) {
          throw new BadRequestException('error.aprsConsentRequired');
        }
        if (await manager.existsBy(AprsDevice, { userId, ssid: dto.ssid })) {
          throw new ConflictException('error.aprsDeviceExists');
        }

        let equipmentId = dto.equipmentId ?? null;
        if (equipmentId) {
          await this.claimEquipment(manager, userId, operator, equipmentId);
        }
        if (dto.newEquipment) {
          equipmentId = await this.createEquipment(
            manager,
            operator,
            email,
            dto.newEquipment.categoryId,
            dto.newEquipment.label ?? null,
          );
        }

        const device = await manager.save(
          AprsDevice,
          manager.create(AprsDevice, {
            userId,
            ssid: dto.ssid,
            label: dto.label ?? null,
            equipmentId,
            createdBy: email,
            updatedBy: [],
          }),
        );
        return device.id;
      }),
    );
    return this.findDevice(userId, operator, id);
  }

  async updateDevice(
    userId: string,
    email: string,
    deviceId: string,
    dto: UpdateAprsDeviceDto,
  ): Promise<AprsDeviceResponse> {
    const operator = await this.requireEligible(userId);

    await this.save(() =>
      this.dataSource.transaction(async (manager) => {
        const device = await manager.findOne(AprsDevice, {
          where: { id: deviceId, userId },
        });
        if (!device) {
          throw new NotFoundException('error.notFound');
        }
        if (dto.equipmentId) {
          await this.claimEquipment(
            manager,
            userId,
            operator,
            dto.equipmentId,
            device.id,
          );
        }
        await manager.update(
          AprsDevice,
          { id: device.id, userId },
          {
            ...(dto.label !== undefined && { label: dto.label }),
            ...(dto.equipmentId !== undefined && {
              equipmentId: dto.equipmentId,
            }),
            updatedBy: [...(device.updatedBy ?? []), email],
          },
        );
      }),
    );
    return this.findDevice(userId, operator, deviceId);
  }

  async deleteDevice(userId: string, deviceId: string): Promise<void> {
    await this.requireEligible(userId);
    const result = await this.deviceRepository.delete({
      id: deviceId,
      userId,
    });
    if (!result.affected) {
      throw new NotFoundException('error.notFound');
    }
  }

  /** A verified call sign; the role is checked on the route. */
  async requireEligible(userId: string): Promise<AprsOperator> {
    const operator = await this.operatorRepository.findOne({
      where: { user: { id: userId } },
    });
    if (!operator?.callSignVerified || !operator.callSign) {
      throw new ForbiddenException('error.aprsCallSignUnverified');
    }
    return { id: operator.id, callSign: operator.callSign.toUpperCase() };
  }

  private async buildMe(
    userId: string,
    operator: AprsOperator,
  ): Promise<AprsMeResponse> {
    const consent = await this.consentRepository.findOne({
      where: { userId },
    });
    const devices = consent
      ? await this.deviceRepository.find({
          where: { userId },
          relations: { equipment: { category: true } },
          order: { ssid: 'ASC' },
        })
      : [];
    const connectionState =
      consent && (await this.settingsService.isConfigured())
        ? this.connectionService.getConnectionState(userId)
        : null;

    return {
      callSign: operator.callSign,
      consentAcceptedAt: consent?.acceptedAt ?? null,
      connectionState,
      devices: devices.map((device) => this.toDevice(device, operator)),
    };
  }

  private async findDevice(
    userId: string,
    operator: AprsOperator,
    id: string,
  ): Promise<AprsDeviceResponse> {
    const device = await this.deviceRepository.findOne({
      where: { id, userId },
      relations: { equipment: { category: true } },
    });
    if (!device) {
      throw new NotFoundException('error.notFound');
    }
    return this.toDevice(device, operator);
  }

  /**
   * The equipment must belong to the caller. A pairing left on it by a previous
   * owner is cleared.
   */
  private async claimEquipment(
    manager: EntityManager,
    userId: string,
    operator: AprsOperator,
    equipmentId: string,
    deviceId?: string,
  ): Promise<void> {
    const owned = await manager.existsBy(Equipment, {
      id: equipmentId,
      ownerType: OwnerType.OPERATOR,
      operatorId: operator.id,
    });
    if (!owned) {
      throw new ForbiddenException('error.aprsEquipmentNotOwned');
    }

    const holder = await manager.findOne(AprsDevice, {
      where: { equipmentId },
    });
    if (!holder || holder.id === deviceId) return;
    if (holder.userId === userId) {
      throw new ConflictException('error.aprsEquipmentAlreadyPaired');
    }
    await manager.update(AprsDevice, { id: holder.id }, { equipmentId: null });
  }

  private async createEquipment(
    manager: EntityManager,
    operator: AprsOperator,
    email: string,
    categoryId: string,
    label: string | null,
  ): Promise<string> {
    const categories = await this.findOfferedCategories();
    if (!categories.some((category) => category.id === categoryId)) {
      throw new BadRequestException('error.invalidData');
    }

    const status = await manager.findOne(EquipmentStatus, {
      where: { isActive: true },
      order: { isDefault: 'DESC', sortOrder: 'ASC', name: 'ASC' },
    });
    if (!status) {
      throw new BadRequestException('error.aprsNoEquipmentStatus');
    }

    const equipment = await manager.save(
      Equipment,
      manager.create(Equipment, {
        categoryId,
        statusId: status.id,
        ownerType: OwnerType.OPERATOR,
        operatorId: operator.id,
        branchId: null,
        label,
        isVisible: true,
        quantity: 1,
        createdBy: email,
        updatedBy: [],
      }),
    );
    return equipment.id;
  }

  /** Categories with no required property, their own or inherited. */
  private async findOfferedCategories(): Promise<EquipmentCategory[]> {
    const categories = await this.categoryRepository.find({
      relations: { propertyDefinitions: true },
      order: { sortOrder: 'ASC', name: 'ASC' },
    });
    const byId = new Map(categories.map((category) => [category.id, category]));

    return categories.filter((category) => {
      const seen = new Set<string>();
      let current: EquipmentCategory | undefined = category;
      while (current && !seen.has(current.id)) {
        if (current.propertyDefinitions?.some((p) => p.isRequired)) {
          return false;
        }
        seen.add(current.id);
        current = current.parentId ? byId.get(current.parentId) : undefined;
      }
      return true;
    });
  }

  /** Turns a lost race on a unique constraint into the same error as the check. */
  private async save<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      const constraint = (error as { driverError?: { constraint?: string } })
        .driverError?.constraint;
      if (constraint === 'UQ_aprs_devices_userId_ssid') {
        throw new ConflictException('error.aprsDeviceExists');
      }
      if (constraint === 'UQ_aprs_devices_equipmentId') {
        throw new ConflictException('error.aprsEquipmentAlreadyPaired');
      }
      throw error;
    }
  }

  private stationCallSign(callSign: string, ssid: string): string {
    return ssid === '0' ? callSign : `${callSign}-${ssid}`;
  }

  private toEquipmentRef(equipment: Equipment): AprsEquipmentRef {
    return {
      id: equipment.id,
      label: equipment.label ?? null,
      categoryName: equipment.category.name,
    };
  }

  private toDevice(
    device: AprsDevice,
    operator: AprsOperator,
  ): AprsDeviceResponse {
    const { equipment } = device;
    // Equipment that changed hands since the pairing is not shown.
    const stillOwned =
      equipment?.ownerType === OwnerType.OPERATOR &&
      equipment.operatorId === operator.id;

    return {
      id: device.id,
      ssid: device.ssid,
      callSign: this.stationCallSign(operator.callSign, device.ssid),
      label: device.label,
      equipment: stillOwned ? this.toEquipmentRef(equipment) : null,
      lastHeardAt: device.lastHeardAt,
      lastGridSquare: device.lastGridSquare,
      lastSymbol:
        device.lastSymbolTable && device.lastSymbolCode
          ? { table: device.lastSymbolTable, code: device.lastSymbolCode }
          : null,
      lastDevice:
        device.lastDeviceClass ||
        device.lastDeviceVendor ||
        device.lastDeviceModel
          ? {
              class: device.lastDeviceClass,
              vendor: device.lastDeviceVendor,
              model: device.lastDeviceModel,
            }
          : null,
      createdAt: device.createdAt,
    };
  }
}
