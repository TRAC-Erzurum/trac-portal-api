import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * An operator without a linked account is never verified, so new rows start
 * unverified. Only the column default changes; existing rows are not touched.
 */
export class DefaultOperatorCallSignUnverified1798200000000 implements MigrationInterface {
  name = 'DefaultOperatorCallSignUnverified1798200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "operators" ALTER COLUMN "callSignVerified" SET DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "operators" ALTER COLUMN "callSignVerified" SET DEFAULT true`,
    );
  }
}
