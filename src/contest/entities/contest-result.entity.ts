import { Column, Entity, JoinColumn, ManyToOne, Unique } from 'typeorm';
import { BaseEntity } from '../../shared/entities/base.entity';
import { Contest } from './contest.entity';

export interface ContestStandingRow {
  operatorId: string;
  callSign: string;
  operatorName: string;
  score: number;
  rank: number;
}

@Entity('contest_results')
@Unique('UQ_contest_results_contestId_periodKey', ['contestId', 'periodKey'])
export class ContestResult extends BaseEntity {
  @Column({ type: 'uuid', nullable: false })
  contestId: string;

  @Column({ type: 'varchar', nullable: false })
  periodKey: string;

  @Column({ type: 'timestamptz', nullable: false })
  periodStart: Date;

  @Column({ type: 'timestamptz', nullable: false })
  periodEnd: Date;

  @Column({ type: 'timestamptz', nullable: false })
  finalizedAt: Date;

  @Column({ type: 'jsonb', nullable: false })
  standings: ContestStandingRow[];

  /** Frozen per-operator breakdown (counted and ignored items) at finalization. */
  @Column({ type: 'jsonb', nullable: false, default: () => "'{}'" })
  breakdowns: Record<string, unknown[]>;

  @ManyToOne(() => Contest, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'contestId',
    foreignKeyConstraintName: 'FK_contest_results_contestId',
  })
  contest: Contest;
}
