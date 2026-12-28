import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { AprsDevice } from './aprs-device.entity';

/** Append-only. */
@Entity('aprs_positions')
@Index('IDX_aprs_positions_deviceId_receivedAt', ['deviceId', 'receivedAt'])
@Index('IDX_aprs_positions_receivedAt', ['receivedAt'])
@Index('IDX_aprs_positions_gridSquare_rf', ['gridSquare'], {
  where: '"viaRf"',
})
export class AprsPosition {
  @PrimaryGeneratedColumn('identity', { type: 'bigint' })
  id: string;

  @Column({ type: 'uuid' })
  deviceId: string;

  @ManyToOne(() => AprsDevice, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'deviceId' })
  device: AprsDevice;

  @Column({ type: 'varchar', length: 9 })
  callSign: string;

  @Column({ type: 'timestamptz', precision: 3, default: () => 'now()' })
  receivedAt: Date;

  @Column({ type: 'double precision' })
  latitude: number;

  @Column({ type: 'double precision' })
  longitude: number;

  @Column({ type: 'smallint', default: 0 })
  ambiguity: number;

  @Column({ type: 'double precision', nullable: true })
  courseDeg: number | null;

  @Column({ type: 'double precision', nullable: true })
  speedKmh: number | null;

  @Column({ type: 'double precision', nullable: true })
  altitudeM: number | null;

  @Column({ type: 'varchar', length: 6 })
  gridSquare: string;

  @Column({ type: 'varchar', length: 1, nullable: true })
  symbolTable: string | null;

  @Column({ type: 'varchar', length: 1, nullable: true })
  symbolCode: string | null;

  @Column({ type: 'text', nullable: true })
  comment: string | null;

  @Column({ type: 'varchar', length: 9, nullable: true })
  tocall: string | null;

  @Column({ type: 'varchar', nullable: true })
  deviceClass: string | null;

  @Column({ type: 'varchar', nullable: true })
  deviceVendor: string | null;

  @Column({ type: 'varchar', nullable: true })
  deviceModel: string | null;

  @Column({ type: 'boolean' })
  viaRf: boolean;

  @Column({ type: 'varchar', length: 3, nullable: true })
  qConstruct: string | null;

  @Column({ type: 'varchar', length: 9, nullable: true })
  gatingIgate: string | null;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  usedDigipeaters: string[];

  @Column({ type: 'boolean' })
  isDirect: boolean;

  @Column({ type: 'text' })
  raw: string;
}
