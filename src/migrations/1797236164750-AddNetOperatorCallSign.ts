import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Stores the net manager's call sign as it was on the net's date, so screens,
 * certificates and reports keep the historical call sign after a renewal.
 * Existing nets are backfilled from their operator's current call sign.
 */
export class AddNetOperatorCallSign1797236164750 implements MigrationInterface {
  name = 'AddNetOperatorCallSign1797236164750';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "nets" ADD "operatorCallSign" varchar NULL`,
    );
    await queryRunner.query(
      `UPDATE "nets" n SET "operatorCallSign" = o."callSign" FROM "operators" o WHERE o.id = n."operatorId"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "nets" DROP COLUMN IF EXISTS "operatorCallSign"`,
    );
  }
}
