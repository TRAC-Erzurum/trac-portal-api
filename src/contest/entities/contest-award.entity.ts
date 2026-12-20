import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm';
import { BaseEntity } from '../../shared/entities/base.entity';
import { Contest } from './contest.entity';
import { Operator } from '../../operator/entities/operator.entity';
import { CertificateTemplate } from '../../certificate-template/entities/certificate-template.entity';
import { ContestAwardType } from '../enums/contest-award-type.enum';

@Entity('contest_awards')
@Unique('UQ_contest_awards_contestId_periodKey_operatorId_type', [
  'contestId',
  'periodKey',
  'operatorId',
  'type',
])
@Unique('UQ_contest_awards_serial', ['serial'])
@Index('IDX_contest_awards_operatorId', ['operatorId'])
export class ContestAward extends BaseEntity {
  @Column({ type: 'uuid', nullable: false })
  contestId: string;

  @Column({ type: 'varchar', nullable: false })
  periodKey: string;

  @Column({ type: 'uuid', nullable: false })
  operatorId: string;

  /** Snapshot at issue time. */
  @Column({ type: 'varchar', nullable: false })
  callSign: string;

  /** Snapshot at issue time. */
  @Column({ type: 'varchar', nullable: true })
  operatorName: string | null;

  @Column({ type: 'enum', enum: ContestAwardType, nullable: false })
  type: ContestAwardType;

  @Column({ type: 'int', nullable: true })
  rank: number | null;

  @Column({ type: 'int', nullable: false })
  score: number;

  @Column({ type: 'uuid', nullable: true })
  certificateTemplateId: string | null;

  @Column({ type: 'varchar', nullable: false })
  serial: string;

  @Column({ type: 'timestamptz', nullable: false })
  issuedAt: Date;

  @ManyToOne(() => Contest, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'contestId',
    foreignKeyConstraintName: 'FK_contest_awards_contestId',
  })
  contest: Contest;

  @ManyToOne(() => Operator, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'operatorId',
    foreignKeyConstraintName: 'FK_contest_awards_operatorId',
  })
  operator: Operator;

  @ManyToOne(() => CertificateTemplate, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'certificateTemplateId',
    foreignKeyConstraintName: 'FK_contest_awards_certificateTemplateId',
  })
  certificateTemplate: CertificateTemplate | null;
}
