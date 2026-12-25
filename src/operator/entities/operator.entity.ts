import {
  Entity,
  Column,
  OneToOne,
  JoinColumn,
  OneToMany,
  Index,
} from 'typeorm';
import { User } from '../../user/entities/user.entity';
import { Net } from '../../net/entities/net.entity';
import { Attendee } from '../../net/entities/attendee.entity';
import { OperatorBranchMembership } from '../../branch/entities/operator-branch-membership.entity';
import { BaseEntity } from '../../shared/entities/base.entity';
import { OperatorCallSign } from './operator-call-sign.entity';

/**
 * A call sign is unique among linked operators and, separately, among unlinked
 * ones. A linked and an unlinked operator may share a call sign (see D2/D3).
 */
@Entity('operators')
@Index('UQ_operators_callSign_linked', ['callSign'], {
  unique: true,
  where: '"userId" IS NOT NULL',
})
@Index('UQ_operators_callSign_unlinked', ['callSign'], {
  unique: true,
  where: '"userId" IS NULL',
})
export class Operator extends BaseEntity {
  @Column({ nullable: false })
  callSign: string;

  /** False until a registration request for the call sign is approved (D12). */
  @Column({ default: false })
  callSignVerified: boolean;

  @Column({ nullable: true })
  prefix: string;

  @Column({ nullable: true })
  suffix: string;

  @Column({ nullable: true })
  country: string;

  @Column({ nullable: true })
  city: string;

  @Column({ nullable: true })
  district: string;

  @Column({ nullable: true })
  gridSquare: string;

  /** Personal data: never selected unless asked for (owner or super_admin). */
  @Column({ type: 'double precision', nullable: true, select: false })
  latitude: number | null;

  @Column({ type: 'double precision', nullable: true, select: false })
  longitude: number | null;

  @Column({ nullable: true })
  fullName: string;

  @Column({ nullable: true, type: 'int', unique: true })
  dmrId: number;

  @OneToOne(() => User, { eager: true })
  @JoinColumn()
  user: User;

  @OneToMany(() => Net, (net) => net.operator)
  nets: Net[];

  @OneToMany(() => Attendee, (attendee) => attendee.operator)
  attendees: Attendee[];

  @OneToMany(() => OperatorBranchMembership, (m) => m.operator)
  branchMemberships: OperatorBranchMembership[];

  @OneToMany(() => OperatorCallSign, (c) => c.operator)
  callSigns: OperatorCallSign[];
}
