import { Column, Entity } from 'typeorm';
import { BaseEntity } from '../../shared/entities/base.entity';

/** Single row, created by the migration. */
@Entity('audit_log_settings')
export class AuditLogSetting extends BaseEntity {
  @Column({ type: 'integer', default: 180 })
  retentionDays: number;
}
