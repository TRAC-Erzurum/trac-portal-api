import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { CallSignRequest } from '../entities/call-sign-request.entity';
import { OperatorCallSign } from '../../operator/entities/operator-call-sign.entity';
import { Operator } from '../../operator/entities/operator.entity';

/** SQL for the reference day of a net (D2), in Europe/Istanbul. */
const NET_REF_DATE = `((COALESCE(n."startedAt" AT TIME ZONE 'UTC', n."scheduledAt", n."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Istanbul')::date)`;

export interface TransferRange {
  /** `YYYY-MM-DD`, inclusive. */
  from: string;
  /** `YYYY-MM-DD`, inclusive; null means open-ended. */
  to: string | null;
}

/**
 * Writes that change which operator owns a call sign's records. Every method
 * runs inside the caller's transaction (`EntityManager`), so nothing here
 * commits on its own.
 */
@Injectable()
export class CallSignTransferService {
  /**
   * Serializes concurrent approvals and conflict checks for the call signs
   * involved, in sorted order to avoid deadlocks.
   */
  async lockCallSigns(
    manager: EntityManager,
    callSigns: string[],
  ): Promise<void> {
    const sorted = [...new Set(callSigns)].sort();
    for (const callSign of sorted) {
      await manager.query(
        `SELECT pg_advisory_xact_lock(hashtext('call_sign:' || $1))`,
        [callSign],
      );
    }
  }

  /**
   * D14 renewal approval steps, then D13 and D15 for the new call sign's
   * unlinked operator over `[newValidFrom, open]`.
   */
  async approveRenewal(
    manager: EntityManager,
    request: CallSignRequest,
    personOperator: Operator,
  ): Promise<void> {
    const personId = personOperator.id;
    const newCallSign = request.callSign;
    const oldValidTo = request.validTo;
    const newValidFrom = request.validFrom;

    await manager.query(
      `UPDATE "operator_call_signs" SET "validTo" = $2 WHERE "operatorId" = $1 AND "validTo" IS NULL`,
      [personId, oldValidTo],
    );
    await manager.insert(OperatorCallSign, {
      operatorId: personId,
      callSign: newCallSign,
      validFrom: newValidFrom,
      validTo: null,
    });
    await manager.update(Operator, { id: personId }, { callSign: newCallSign });
    await manager.query(
      `UPDATE "nets" SET "operatorCallSign" = $2 WHERE "operatorId" = $1 AND "endedAt" IS NULL`,
      [personId, newCallSign],
    );

    const unlinked = await this.findUnlinked(manager, newCallSign);
    if (unlinked) {
      await this.transferRecords(
        manager,
        unlinked,
        personOperator,
        { from: newValidFrom, to: null },
        true,
      );
    }
  }

  /**
   * Historical approval: insert the period (D14). When the current period has
   * no start, it starts on the historical `validTo`. Then D13 and D15 over the
   * range, attendees and nets only.
   */
  async approveHistorical(
    manager: EntityManager,
    request: CallSignRequest,
    personOperator: Operator,
  ): Promise<void> {
    const personId = personOperator.id;
    const validFrom = request.validFrom;
    const validTo = request.validTo;

    await manager.insert(OperatorCallSign, {
      operatorId: personId,
      callSign: request.callSign,
      validFrom,
      validTo,
    });
    await manager.query(
      `UPDATE "operator_call_signs" SET "validFrom" = $2 WHERE "operatorId" = $1 AND "validTo" IS NULL AND "validFrom" IS NULL`,
      [personId, validTo],
    );

    const unlinked = await this.findUnlinked(manager, request.callSign);
    if (unlinked) {
      await this.transferRecords(
        manager,
        unlinked,
        personOperator,
        { from: validFrom, to: validTo },
        false,
      );
    }
  }

  /**
   * D13: moves an unlinked operator's records in range to the person. Only an
   * open range also moves schedulers, equipment and memberships. Records already
   * on another operator are never moved. The unlinked operator is deleted when
   * nothing references it any more.
   */
  async transferRecords(
    manager: EntityManager,
    unlinked: Operator,
    person: Operator,
    range: TransferRange,
    openRange: boolean,
  ): Promise<void> {
    const params = [unlinked.id, person.id, range.from, range.to];
    const inRange = `${NET_REF_DATE} >= $3::date AND ($4::date IS NULL OR ${NET_REF_DATE} <= $4::date)`;

    await manager.query(
      `UPDATE "attendees" a SET "operatorId" = $2 FROM "nets" n
       WHERE a."netId" = n."id" AND a."operatorId" = $1 AND ${inRange}`,
      params,
    );
    await manager.query(
      `UPDATE "nets" n SET "operatorId" = $2 WHERE n."operatorId" = $1 AND ${inRange}`,
      params,
    );

    if (openRange) {
      await manager.query(
        `UPDATE "net_schedulers" SET "operatorId" = $2 WHERE "operatorId" = $1`,
        [unlinked.id, person.id],
      );
      await manager.query(
        `UPDATE "equipment" SET "operatorId" = $2 WHERE "operatorId" = $1`,
        [unlinked.id, person.id],
      );
      await manager.query(
        `DELETE FROM "operator_branch_memberships" WHERE "operatorId" = $1
           AND "branchId" IN (SELECT "branchId" FROM "operator_branch_memberships" WHERE "operatorId" = $2)`,
        [unlinked.id, person.id],
      );
      await manager.query(
        `UPDATE "operator_branch_memberships" SET "operatorId" = $2 WHERE "operatorId" = $1`,
        [unlinked.id, person.id],
      );
    }

    const [{ count }] = await manager.query(
      `SELECT (
         (SELECT COUNT(*) FROM "attendees" WHERE "operatorId" = $1) +
         (SELECT COUNT(*) FROM "nets" WHERE "operatorId" = $1) +
         (SELECT COUNT(*) FROM "net_schedulers" WHERE "operatorId" = $1) +
         (SELECT COUNT(*) FROM "equipment" WHERE "operatorId" = $1) +
         (SELECT COUNT(*) FROM "operator_branch_memberships" WHERE "operatorId" = $1)
       )::int AS count`,
      [unlinked.id],
    );
    if (count === 0) {
      // The DMR ID moves only when the unlinked operator is gone in this
      // transfer: otherwise its remaining records may belong to another holder.
      await this.moveDmrId(manager, unlinked, person);
      await manager.delete(Operator, { id: unlinked.id });
    }
  }

  /**
   * D15: DMR ID belongs to the person. The unlinked operator's ID moves only
   * when the person has none. `dmrId` is unique, so it is cleared first.
   */
  private async moveDmrId(
    manager: EntityManager,
    unlinked: Operator,
    person: Operator,
  ): Promise<void> {
    const fresh = await manager.findOne(Operator, {
      where: { id: person.id },
      select: { id: true, dmrId: true },
    });
    const freshUnlinked = await manager.findOne(Operator, {
      where: { id: unlinked.id },
      select: { id: true, dmrId: true },
    });
    if (freshUnlinked?.dmrId && !fresh?.dmrId) {
      const dmrId = freshUnlinked.dmrId;
      await manager.update(Operator, { id: unlinked.id }, { dmrId: null });
      await manager.update(Operator, { id: person.id }, { dmrId });
    }
  }

  async findUnlinked(
    manager: EntityManager,
    callSign: string,
  ): Promise<Operator | null> {
    return manager
      .createQueryBuilder(Operator, 'o')
      .where('o.callSign = :callSign', { callSign })
      .andWhere('o.userId IS NULL')
      .getOne();
  }
}
