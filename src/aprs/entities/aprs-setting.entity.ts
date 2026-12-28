import { Column, Entity } from 'typeorm';
import { BaseEntity } from '../../shared/entities/base.entity';

/** Single row, created by the migration. */
@Entity('aprs_settings')
export class AprsSetting extends BaseEntity {
  @Column({ type: 'varchar', length: 6, nullable: true })
  loginCallSign: string | null;

  @Column({ type: 'varchar', length: 2, nullable: true })
  loginSsid: string | null;
}
