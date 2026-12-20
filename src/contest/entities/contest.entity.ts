import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../shared/entities/base.entity';
import { Branch } from '../../branch/entities/branch.entity';
import { CertificateTemplate } from '../../certificate-template/entities/certificate-template.entity';
import { ContestMetric } from '../enums/contest-metric.enum';
import { ContestRecurrence } from '../enums/contest-recurrence.enum';

@Entity('contests')
export class Contest extends BaseEntity {
  @Column({ type: 'uuid', nullable: false })
  branchId: string;

  @Column({ type: 'varchar', length: 150, nullable: false })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'enum', enum: ContestMetric, nullable: false })
  metric: ContestMetric;

  @Column({ type: 'enum', enum: ContestRecurrence, nullable: false })
  recurrence: ContestRecurrence;

  /** UTC. One-time: start. Recurring: start of the first period. */
  @Column({ type: 'timestamptz', nullable: false })
  startsAt: Date;

  /** One-time: required end. Recurring: optional; no period starts at/after it. */
  @Column({ type: 'timestamptz', nullable: true })
  endsAt: Date | null;

  @Column({ type: 'int', nullable: false, default: 72 })
  graceHours: number;

  @Column({ type: 'int', nullable: true })
  rankCount: number | null;

  @Column({ type: 'uuid', nullable: true })
  rankCertificateTemplateId: string | null;

  @Column({ type: 'int', nullable: true })
  thresholdValue: number | null;

  @Column({ type: 'uuid', nullable: true })
  thresholdCertificateTemplateId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  @ManyToOne(() => Branch, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'branchId',
    foreignKeyConstraintName: 'FK_contests_branchId',
  })
  branch: Branch;

  @ManyToOne(() => CertificateTemplate, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({
    name: 'rankCertificateTemplateId',
    foreignKeyConstraintName: 'FK_contests_rankCertificateTemplateId',
  })
  rankCertificateTemplate: CertificateTemplate | null;

  @ManyToOne(() => CertificateTemplate, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({
    name: 'thresholdCertificateTemplateId',
    foreignKeyConstraintName: 'FK_contests_thresholdCertificateTemplateId',
  })
  thresholdCertificateTemplate: CertificateTemplate | null;
}
