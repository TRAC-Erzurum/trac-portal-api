import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Call sign history as periods (`operator_call_signs`). Every linked operator
 * gets one open period for its current call sign. Call sign uniqueness moves
 * from one global constraint to two partial indexes, so a linked and an unlinked
 * operator may share a call sign.
 *
 * `down()` restores the global unique constraint, which fails when a linked and
 * an unlinked operator already share a call sign.
 */
export class AddOperatorCallSignPeriods1797236149928 implements MigrationInterface {
  name = 'AddOperatorCallSignPeriods1797236149928';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "operator_call_signs" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "createdAt" timestamp NOT NULL DEFAULT now(),
        "updatedAt" timestamp NOT NULL DEFAULT now(),
        "createdBy" varchar,
        "updatedBy" varchar[] NOT NULL DEFAULT '{}',
        "operatorId" uuid NOT NULL,
        "callSign" varchar NOT NULL,
        "validFrom" date,
        "validTo" date,
        CONSTRAINT "FK_operator_call_signs_operatorId" FOREIGN KEY ("operatorId") REFERENCES "operators"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_operator_call_signs_operatorId" ON "operator_call_signs" ("operatorId")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_operator_call_signs_callSign" ON "operator_call_signs" ("callSign")`,
    );

    await queryRunner.query(
      `ALTER TABLE "operators" ADD COLUMN IF NOT EXISTS "callSignVerified" boolean NOT NULL DEFAULT true`,
    );

    await queryRunner.query(`
      INSERT INTO "operator_call_signs" ("operatorId", "callSign", "validFrom", "validTo")
      SELECT o."id", o."callSign", NULL, NULL
      FROM "operators" o
      WHERE o."userId" IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM "operator_call_signs" c WHERE c."operatorId" = o."id"
        )
    `);

    await queryRunner.query(
      `ALTER TABLE "operators" DROP CONSTRAINT IF EXISTS "UQ_19f8f585141e822cc49c90273ee"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_operators_callSign_linked" ON "operators" ("callSign") WHERE "userId" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_operators_callSign_unlinked" ON "operators" ("callSign") WHERE "userId" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_operators_callSign_unlinked"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_operators_callSign_linked"`,
    );
    await queryRunner.query(
      `ALTER TABLE "operators" ADD CONSTRAINT "UQ_19f8f585141e822cc49c90273ee" UNIQUE ("callSign")`,
    );
    await queryRunner.query(
      `ALTER TABLE "operators" DROP COLUMN IF EXISTS "callSignVerified"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_operator_call_signs_callSign"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_operator_call_signs_operatorId"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "operator_call_signs"`);
  }
}
