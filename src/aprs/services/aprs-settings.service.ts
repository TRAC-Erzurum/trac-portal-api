import { BadRequestException, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AprsSettingsResponse } from '../dto/aprs-responses';
import { UpdateAprsSettingsDto } from '../dto/update-aprs-settings.dto';
import { AprsSetting } from '../entities/aprs-setting.entity';
import { APRS_CONFIG_CHANGED } from '../events/aprs.events';
import { AprsConnectionService } from './aprs-connection.service';

@Injectable()
export class AprsSettingsService {
  constructor(
    @InjectRepository(AprsSetting)
    private readonly settingRepository: Repository<AprsSetting>,
    private readonly connectionService: AprsConnectionService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async isConfigured(): Promise<boolean> {
    const setting = await this.getRow();
    return !!setting.loginCallSign;
  }

  async get(): Promise<AprsSettingsResponse> {
    return this.toResponse(await this.getRow());
  }

  async update(
    dto: UpdateAprsSettingsDto,
    email: string,
  ): Promise<AprsSettingsResponse> {
    if (!dto.loginCallSign && dto.loginSsid) {
      throw new BadRequestException('error.invalidData');
    }
    const setting = await this.getRow();
    setting.loginCallSign = dto.loginCallSign;
    setting.loginSsid = dto.loginCallSign ? (dto.loginSsid ?? '0') : null;
    setting.updatedBy = [...(setting.updatedBy ?? []), email];
    const saved = await this.settingRepository.save(setting);
    this.eventEmitter.emit(APRS_CONFIG_CHANGED);
    return this.toResponse(saved);
  }

  private async getRow(): Promise<AprsSetting> {
    const [setting] = await this.settingRepository.find({
      order: { createdAt: 'ASC' },
      take: 1,
    });
    return setting;
  }

  private toResponse(setting: AprsSetting): AprsSettingsResponse {
    return {
      loginCallSign: setting.loginCallSign,
      loginSsid: setting.loginSsid,
      configured: !!setting.loginCallSign,
      connections: this.connectionService.getConnections(),
    };
  }
}
