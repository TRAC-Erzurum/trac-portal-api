import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Data migration: operators without a linked account were created as verified
 * by the old column default. Unverifies those rows only.
 */
export class UnverifyOperatorsWithoutAccount1798200100000 implements MigrationInterface {
  name = 'UnverifyOperatorsWithoutAccount1798200100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "operators" SET "callSignVerified" = false WHERE "userId" IS NULL AND "callSignVerified" = true`,
    );
  }

  public async down(): Promise<void> {
    // Irreversible: the previous values are not recorded, and restoring `true`
    // on every unlinked operator would also verify rows that were never verified.
  }
}
