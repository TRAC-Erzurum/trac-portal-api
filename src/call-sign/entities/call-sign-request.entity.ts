import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../shared/entities/base.entity';
import { User } from '../../user/entities/user.entity';
import { Operator } from '../../operator/entities/operator.entity';
import {
  CallSignRequestStatus,
  CallSignRequestType,
} from '../enums/call-sign-request.enum';

/**
 * A request to change or add a call sign period. `validFrom` / `validTo` are
 * calendar days. For a renewal, `validFrom` is the new call sign's start and
 * `validTo` is the old call sign's end.
 */
@Entity('call_sign_requests')
export class CallSignRequest extends BaseEntity {
  @Column({ type: 'enum', enum: CallSignRequestType })
  type: CallSignRequestType;

  @Column({
    type: 'enum',
    enum: CallSignRequestStatus,
    default: CallSignRequestStatus.PENDING,
  })
  status: CallSignRequestStatus;

  @Index('IDX_call_sign_requests_userId')
  @Column({ type: 'uuid', nullable: false })
  userId: string;

  @Column({ type: 'uuid', nullable: true })
  operatorId: string | null;

  @Column({ nullable: false })
  callSign: string;

  @Column({ type: 'date', nullable: true })
  validFrom: string | null;

  @Column({ type: 'date', nullable: true })
  validTo: string | null;

  @Column({ nullable: true })
  processedBy: string | null;

  @Column({ type: 'timestamp', nullable: true })
  processedAt: Date | null;

  @Column({ type: 'varchar', nullable: true })
  rejectionReason: string | null;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @ManyToOne(() => Operator, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'operatorId' })
  operator: Operator | null;
}
