import {
  Check,
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  Unique,
} from 'typeorm';
import { BaseEntity } from '../../shared/entities/base.entity';
import { Branch } from '../../branch/entities/branch.entity';
import { Equipment } from '../../inventory/entities/equipment.entity';
import { Operator } from '../../operator/entities/operator.entity';
import {
  CommunicationChannelType,
  DmrNetwork,
} from '../enums/communication-channel-type.enum';
import { RepeaterTalkgroup } from './repeater-talkgroup.entity';

/** A branch channel, or a personal station (`ownerOperatorId` set, no branch). */
@Entity('branch_communication_channels')
@Unique('UQ_branch_communication_channels_equipmentId', ['equipmentId'])
@Unique('UQ_branch_communication_channels_stationCallSign', ['stationCallSign'])
@Check(
  'CHK_branch_communication_channels_owner',
  `("branchId" IS NULL) <> ("ownerOperatorId" IS NULL)`,
)
@Check(
  'CHK_branch_communication_channels_station',
  `"ownerOperatorId" IS NULL OR ("equipmentId" IS NOT NULL AND "stationCallSign" IS NOT NULL)`,
)
export class BranchCommunicationChannel extends BaseEntity {
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @ManyToOne(() => Branch, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'branchId' })
  branch: Branch;

  @Column({ type: 'uuid', nullable: true })
  equipmentId: string | null;

  @ManyToOne(() => Equipment, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'equipmentId',
    foreignKeyConstraintName: 'FK_branch_communication_channels_equipmentId',
  })
  equipment?: Equipment;

  @Column({ type: 'uuid', nullable: true })
  ownerOperatorId: string | null;

  @ManyToOne(() => Operator, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'ownerOperatorId',
    foreignKeyConstraintName:
      'FK_branch_communication_channels_ownerOperatorId',
  })
  ownerOperator?: Operator;

  /** Full call sign of a personal station, SSID included. */
  @Column({ type: 'varchar', nullable: true })
  stationCallSign: string | null;

  @Column({ nullable: false, type: 'enum', enum: CommunicationChannelType })
  type: CommunicationChannelType;

  @Column({ nullable: true })
  repeaterMode: string;

  @Column({ nullable: true })
  brand: string;

  @Column({ nullable: true, type: 'text' })
  description: string;

  @Column({ default: true })
  isActive: boolean;

  @Column({ nullable: true })
  location: string;

  @Column({ nullable: true })
  district: string;

  /** Where the station physically is; may differ from the branch city. */
  @Column({ type: 'varchar', nullable: true })
  country: string | null;

  @Column({ type: 'varchar', nullable: true })
  city: string | null;

  @Column({ nullable: true, type: 'decimal', precision: 10, scale: 7 })
  latitude: number;

  @Column({ nullable: true, type: 'decimal', precision: 10, scale: 7 })
  longitude: number;

  @Column({ nullable: true, type: 'int' })
  altitude: number;

  @Column({ nullable: true })
  coverage: string;

  @Column({ nullable: true, type: 'decimal', precision: 10, scale: 4 })
  rxFrequency: number;

  @Column({ nullable: true, type: 'decimal', precision: 10, scale: 4 })
  txFrequency: number;

  @Column({ nullable: true })
  offset: string;

  @Column({ nullable: true, type: 'decimal', precision: 5, scale: 1 })
  txCtcssTone: number;

  @Column({ nullable: true, type: 'decimal', precision: 5, scale: 1 })
  rxCtcssTone: number;

  @Column({ nullable: true })
  txDcsCode: string;

  @Column({ nullable: true, length: 1 })
  txDcsPolarity: string;

  @Column({ nullable: true })
  rxDcsCode: string;

  @Column({ nullable: true, length: 1 })
  rxDcsPolarity: string;

  @Column({ nullable: true })
  echolinkNode: string;

  @Column({ nullable: true })
  echolinkName: string;

  @Column({ nullable: true, type: 'decimal', precision: 10, scale: 4 })
  aprsFrequency: number;

  @Column({ nullable: true, default: false })
  aprsIsIgate: boolean;

  @Column({ nullable: true, default: false })
  aprsIsDigipeater: boolean;

  @Column({ nullable: true })
  aprsIgateMode: string;

  @Column({ nullable: true })
  aprsDigipeaterType: string;

  @Column({ nullable: true })
  aprsPath: string;

  @Column({ nullable: true })
  aprsServer: string;

  @Column({ nullable: true })
  hfFrequencyRange: string;

  @Column({ nullable: true })
  hfMode: string;

  // DMR fields
  @Column({ nullable: true, type: 'smallint' })
  dmrColorCode: number;

  @Column({ nullable: true, type: 'enum', enum: DmrNetwork })
  dmrNetwork: DmrNetwork;

  @Column({ nullable: true, type: 'int' })
  dmrRepeaterId: number;

  @OneToMany(() => RepeaterTalkgroup, (tg) => tg.communicationChannel, {
    cascade: true,
  })
  talkgroups: RepeaterTalkgroup[];
}
