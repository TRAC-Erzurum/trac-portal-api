import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../shared/entities/base.entity';
import { Operator } from './operator.entity';

/**
 * One period during which an operator held a call sign. `validFrom` / `validTo`
 * are calendar days (`YYYY-MM-DD`); null means open at that end.
 * The current call sign has a period with `validTo` null.
 */
@Entity('operator_call_signs')
export class OperatorCallSign extends BaseEntity {
  @Index('IDX_operator_call_signs_operatorId')
  @Column({ type: 'uuid', nullable: false })
  operatorId: string;

  @Index('IDX_operator_call_signs_callSign')
  @Column({ nullable: false })
  callSign: string;

  @Column({ type: 'date', nullable: true })
  validFrom: string | null;

  @Column({ type: 'date', nullable: true })
  validTo: string | null;

  @ManyToOne(() => Operator, (operator) => operator.callSigns, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'operatorId' })
  operator: Operator;
}
