import { Column, Entity, JoinColumn, ManyToOne, Unique } from 'typeorm';
import { BaseEntity } from '../../shared/entities/base.entity';
import { User } from '../../user/entities/user.entity';

/** Deleting the row removes the user's devices and their positions. */
@Entity('aprs_consents')
@Unique('UQ_aprs_consents_userId', ['userId'])
export class AprsConsent extends BaseEntity {
  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'timestamptz', precision: 3 })
  acceptedAt: Date;
}
