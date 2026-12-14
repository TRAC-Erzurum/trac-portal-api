import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * One location model: operator coordinates, a channel's own country and city,
 * a country for branches and observations (`observations.province` and
 * `district` already exist, from ObservationLifecycle). Also repairs the "Turkey" country values the
 * UI stored for English-locale users.
 */
export class LocationFields1797233826390 implements MigrationInterface {
  name = 'LocationFields1797233826390';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "operators" ADD "latitude" double precision NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "operators" ADD "longitude" double precision NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "branch_communication_channels" ADD "country" varchar NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "branch_communication_channels" ADD "city" varchar NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "branches" ADD "country" varchar NULL`,
    );
    await queryRunner.query(
      `UPDATE "branches" SET "country" = 'Türkiye' WHERE "city" IS NOT NULL AND "country" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "observations" ADD "country" varchar NULL`,
    );
    for (const table of ['operators', 'attendees']) {
      await queryRunner.query(
        `UPDATE "${table}" SET "country" = 'Türkiye' WHERE LOWER(TRIM("country")) IN ('turkey', 'turkiye', 'türkiye') AND "country" <> 'Türkiye'`,
      );
    }
  }

  /** The country clean-up of operators and attendees is not reverted. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "observations" DROP COLUMN IF EXISTS "country"`,
    );
    await queryRunner.query(
      `ALTER TABLE "branches" DROP COLUMN IF EXISTS "country"`,
    );
    await queryRunner.query(
      `ALTER TABLE "branch_communication_channels" DROP COLUMN IF EXISTS "city"`,
    );
    await queryRunner.query(
      `ALTER TABLE "branch_communication_channels" DROP COLUMN IF EXISTS "country"`,
    );
    await queryRunner.query(
      `ALTER TABLE "operators" DROP COLUMN IF EXISTS "longitude"`,
    );
    await queryRunner.query(
      `ALTER TABLE "operators" DROP COLUMN IF EXISTS "latitude"`,
    );
  }
}
