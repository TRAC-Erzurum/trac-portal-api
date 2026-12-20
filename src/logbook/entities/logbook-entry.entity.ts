import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm';
import { BaseEntity } from '../../shared/entities/base.entity';
import { Operator } from '../../operator/entities/operator.entity';
import { Attendee } from '../../net/entities/attendee.entity';
import { LogbookEntrySource } from '../enums/logbook-entry-source.enum';
import { LogbookEntryStatus } from '../enums/logbook-entry-status.enum';

/**
 * One operator-side record of a QSO. A contest counts only verified QSOs:
 * either NET_VERIFIED (linked to a çevrim attendee row) or CONFIRMED (blind
 * match with the counterpart's independent entry).
 */
@Entity('logbook_entries')
@Unique('UQ_logbook_entries_attendeeId', ['attendeeId'])
@Index('IDX_logbook_entries_match', [
  'counterpartPlain',
  'band',
  'mode',
  'qsoAt',
])
export class LogbookEntry extends BaseEntity {
  @Column({ type: 'uuid', nullable: false })
  operatorId: string;

  /** As logged (may contain /P). Its plain form must equal the owner's call sign. */
  @Column({ type: 'varchar', nullable: false })
  stationCallSign: string;

  @Index('IDX_logbook_entries_stationPlain')
  @Column({ type: 'varchar', nullable: false })
  stationPlain: string;

  @Column({ type: 'varchar', nullable: false })
  counterpartCallSign: string;

  @Index('IDX_logbook_entries_counterpartPlain')
  @Column({ type: 'varchar', nullable: false })
  counterpartPlain: string;

  /** UTC, minute precision. */
  @Index('IDX_logbook_entries_qsoAt')
  @Column({ type: 'timestamptz', nullable: false })
  qsoAt: Date;

  /** ADIF band value, lower-case (2m, 70cm, ...). */
  @Column({ type: 'varchar', nullable: false })
  band: string;

  /** Mode group, upper-case (SSB, DIGITALVOICE, ...). */
  @Column({ type: 'varchar', nullable: false })
  mode: string;

  /** Mode exactly as entered or imported. */
  @Column({ type: 'varchar', nullable: false })
  rawMode: string;

  @Column({ type: 'varchar', nullable: true })
  submode: string | null;

  @Column({ type: 'numeric', precision: 10, scale: 6, nullable: true })
  frequencyMhz: number | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  rstSent: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  rstRcvd: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  comment: string | null;

  @Column({ type: 'enum', enum: LogbookEntrySource, nullable: false })
  source: LogbookEntrySource;

  @Index('IDX_logbook_entries_status')
  @Column({
    type: 'enum',
    enum: LogbookEntryStatus,
    nullable: false,
    default: LogbookEntryStatus.UNCONFIRMED,
  })
  status: LogbookEntryStatus;

  @Column({ type: 'uuid', nullable: true })
  matchedEntryId: string | null;

  @ManyToOne(() => LogbookEntry, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'matchedEntryId',
    foreignKeyConstraintName: 'FK_logbook_entries_matchedEntryId',
  })
  matchedEntry: LogbookEntry | null;

  @Column({ type: 'uuid', nullable: true })
  attendeeId: string | null;

  @ManyToOne(() => Attendee, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'attendeeId',
    foreignKeyConstraintName: 'FK_logbook_entries_attendeeId',
  })
  attendee: Attendee | null;

  @Column({ type: 'timestamptz', nullable: true })
  confirmedAt: Date | null;

  @ManyToOne(() => Operator, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'operatorId',
    foreignKeyConstraintName: 'FK_logbook_entries_operatorId',
  })
  operator: Operator;
}
