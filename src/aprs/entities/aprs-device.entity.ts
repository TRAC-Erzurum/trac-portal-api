import { Column, Entity, JoinColumn, ManyToOne, Unique } from 'typeorm';
import { Equipment } from '../../inventory/entities/equipment.entity';
import { BaseEntity } from '../../shared/entities/base.entity';
import { AprsConsent } from './aprs-consent.entity';

@Entity('aprs_devices')
@Unique('UQ_aprs_devices_userId_ssid', ['userId', 'ssid'])
@Unique('UQ_aprs_devices_equipmentId', ['equipmentId'])
export class AprsDevice extends BaseEntity {
  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => AprsConsent, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId', referencedColumnName: 'userId' })
  consent: AprsConsent;

  /** `0` is the bare call sign. */
  @Column({ type: 'varchar', length: 2 })
  ssid: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  label: string | null;

  @Column({ type: 'uuid', nullable: true })
  equipmentId: string | null;

  @ManyToOne(() => Equipment, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'equipmentId' })
  equipment: Equipment | null;

  @Column({ type: 'timestamptz', precision: 3, nullable: true })
  lastHeardAt: Date | null;

  @Column({ type: 'varchar', length: 6, nullable: true })
  lastGridSquare: string | null;

  @Column({ type: 'varchar', length: 1, nullable: true })
  lastSymbolTable: string | null;

  @Column({ type: 'varchar', length: 1, nullable: true })
  lastSymbolCode: string | null;

  @Column({ type: 'varchar', nullable: true })
  lastDeviceClass: string | null;

  @Column({ type: 'varchar', nullable: true })
  lastDeviceVendor: string | null;

  @Column({ type: 'varchar', nullable: true })
  lastDeviceModel: string | null;
}
