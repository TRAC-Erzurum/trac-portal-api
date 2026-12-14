import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Call sign requests: renewals and historical call signs submitted by users,
 * and registration verifications created by the system (D10, D12).
 */
export class CreateCallSignRequests1797236405007 implements MigrationInterface {
  name = 'CreateCallSignRequests1797236405007';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DO $$ BEGIN
        CREATE TYPE "public"."call_sign_request_type_enum" AS ENUM ('renewal', 'historical', 'registration');
      EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
    );
    await queryRunner.query(
      `DO $$ BEGIN
        CREATE TYPE "public"."call_sign_request_status_enum" AS ENUM ('pending', 'approved', 'rejected', 'cancelled');
      EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "call_sign_requests" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "createdAt" timestamp NOT NULL DEFAULT now(),
        "updatedAt" timestamp NOT NULL DEFAULT now(),
        "createdBy" varchar,
        "updatedBy" varchar[] NOT NULL DEFAULT '{}',
        "type" "public"."call_sign_request_type_enum" NOT NULL,
        "status" "public"."call_sign_request_status_enum" NOT NULL DEFAULT 'pending',
        "userId" uuid NOT NULL,
        "operatorId" uuid,
        "callSign" varchar NOT NULL,
        "validFrom" date,
        "validTo" date,
        "processedBy" varchar,
        "processedAt" timestamp,
        "rejectionReason" varchar,
        CONSTRAINT "FK_call_sign_requests_userId" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_call_sign_requests_operatorId" FOREIGN KEY ("operatorId") REFERENCES "operators"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_call_sign_requests_userId" ON "call_sign_requests" ("userId")`,
    );
    // At most one pending request per user: concurrent submits cannot both succeed.
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_call_sign_requests_userId_pending" ON "call_sign_requests" ("userId") WHERE "status" = 'pending'`,
    );

    // Covers linked operators created after the periods migration ran and
    // before this one: each gets an open period for its current call sign.
    await queryRunner.query(`
      INSERT INTO "operator_call_signs" ("operatorId", "callSign", "validFrom", "validTo")
      SELECT o."id", o."callSign", NULL, NULL
      FROM "operators" o
      WHERE o."userId" IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM "operator_call_signs" c WHERE c."operatorId" = o."id"
        )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_call_sign_requests_userId_pending"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_call_sign_requests_userId"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "call_sign_requests"`);
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."call_sign_request_status_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."call_sign_request_type_enum"`,
    );
  }
}
