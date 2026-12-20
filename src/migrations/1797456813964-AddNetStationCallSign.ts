import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the station call sign to nets and net plans.
 * New nets and plans store either a branch call sign's text or a manual call
 * sign, so logbook and contest code can read one column. Existing plans are
 * backfilled from their branch call sign (or the branch default); nets are not
 * backfilled (legacy nets have no contests).
 */
export class AddNetStationCallSign1797456813964 implements MigrationInterface {
  name = 'AddNetStationCallSign1797456813964';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "nets" ADD "callSign" varchar NULL`);
    await queryRunner.query(
      `ALTER TABLE "net_schedulers" ADD "callSign" varchar NULL`,
    );
    await queryRunner.query(
      `UPDATE "net_schedulers" s
         SET "callSign" = COALESCE(
           (SELECT bcs."callSign" FROM "branch_call_signs" bcs
             WHERE bcs.id = s."branchCallSignId"),
           (SELECT b."callSign" FROM "branch_call_signs" b
             WHERE b."branchId" = s."branchId" AND b."isDefault" = true
             LIMIT 1)
         )`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "nets" DROP COLUMN IF EXISTS "callSign"`,
    );
    await queryRunner.query(
      `ALTER TABLE "net_schedulers" DROP COLUMN IF EXISTS "callSign"`,
    );
  }
}
