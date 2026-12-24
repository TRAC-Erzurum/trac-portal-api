import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Operator } from '../../operator/entities/operator.entity';
import { OperatorCallSign } from '../../operator/entities/operator-call-sign.entity';
import { toIstanbulDate } from '../../operator/utils/call-sign-period.util';
import { extractPlainCallSign } from '../../shared/utils/call-sign.util';
import {
  derivePlace,
  pickCounterpart,
  Place,
} from '../utils/qso-location.util';

export interface QsoLocation extends Place {
  gridSquare: string | null;
}

/**
 * D150: where the counterpart of a QSO is. Coordinates of other operators are
 * never selected (`select: false` on the entity) or returned.
 */
@Injectable()
export class QsoLocationService {
  constructor(
    @InjectRepository(Operator)
    private readonly operatorRepository: Repository<Operator>,
    @InjectRepository(OperatorCallSign)
    private readonly callSignRepository: Repository<OperatorCallSign>,
  ) {}

  /** One location per QSO, in the order given. */
  async resolve(
    qsos: { callSign: string; at: Date }[],
  ): Promise<QsoLocation[]> {
    const plains = qsos.map((q) => extractPlainCallSign(q.callSign));
    const unique = [...new Set(plains.filter(Boolean))];
    if (unique.length === 0) {
      return qsos.map(() => this.toLocation(null));
    }

    const [operators, periods] = await Promise.all([
      this.operatorRepository.find({ where: { callSign: In(unique) } }),
      this.callSignRepository.find({
        where: { callSign: In(unique) },
        relations: { operator: { user: true } },
      }),
    ]);

    return qsos.map((qso, i) =>
      this.toLocation(
        pickCounterpart(
          operators.filter((o) => o.callSign === plains[i]),
          periods.filter((p) => p.callSign === plains[i]),
          toIstanbulDate(qso.at),
        ),
      ),
    );
  }

  private toLocation(operator: Operator | null): QsoLocation {
    return {
      ...derivePlace(operator?.country, operator?.city),
      gridSquare: operator?.gridSquare || null,
    };
  }
}
