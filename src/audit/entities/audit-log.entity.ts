import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { type EffectiveRole } from '../../auth/enums/role.enum';
import { User } from '../../user/entities/user.entity';

/** One recorded action. Rows are never updated; only retention removes them. */
@Entity('audit_logs')
@Index('IDX_audit_logs_createdAt_id', ['createdAt', 'id'])
@Index('IDX_audit_logs_actorUserId_createdAt', ['actorUserId', 'createdAt'])
@Index('IDX_audit_logs_action_createdAt', ['action', 'createdAt'])
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @CreateDateColumn({ type: 'timestamptz', precision: 3 })
  createdAt: Date;

  /** Null only after the user is deleted; the snapshot columns stay. */
  @Column({ type: 'uuid', nullable: true })
  actorUserId: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'actorUserId',
    foreignKeyConstraintName: 'FK_audit_logs_actorUserId',
  })
  actor?: User | null;

  @Column({ type: 'varchar', nullable: true })
  actorCallSign: string | null;

  @Column({ type: 'varchar', nullable: true })
  actorName: string | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  actorRole: EffectiveRole | null;

  @Column({ type: 'varchar' })
  action: string;

  @Column({ type: 'varchar', length: 8 })
  method: string;

  /** The route pattern, never the filled-in URL. */
  @Column({ type: 'varchar' })
  route: string;

  @Column({ type: 'jsonb', default: {} })
  target: Record<string, unknown>;

  @Column({ type: 'integer' })
  statusCode: number;

  @Column({ type: 'boolean' })
  success: boolean;

  @Column({ type: 'varchar', nullable: true })
  ip: string | null;

  @Column({ type: 'varchar', length: 512, nullable: true })
  userAgent: string | null;
}
