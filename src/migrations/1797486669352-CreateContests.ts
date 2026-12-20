import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates the contest system: contests, contest_results (frozen standings per
 * period) and contest_awards (issued awards), with their three enum types.
 */
export class CreateContests1797486669352 implements MigrationInterface {
  name = 'CreateContests1797486669352';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DO $$ BEGIN
        CREATE TYPE "public"."contest_metric_enum" AS ENUM ('NET_PARTICIPATION', 'NET_CONTROL', 'CONFIRMED_QSO', 'UNIQUE_STATIONS');
      EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
    );
    await queryRunner.query(
      `DO $$ BEGIN
        CREATE TYPE "public"."contest_recurrence_enum" AS ENUM ('ONE_TIME', 'WEEKLY', 'MONTHLY', 'YEARLY');
      EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
    );
    await queryRunner.query(
      `DO $$ BEGIN
        CREATE TYPE "public"."contest_award_type_enum" AS ENUM ('RANK', 'THRESHOLD');
      EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "contests" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "createdAt" timestamp NOT NULL DEFAULT now(),
        "updatedAt" timestamp NOT NULL DEFAULT now(),
        "createdBy" varchar,
        "updatedBy" varchar[] NOT NULL DEFAULT '{}',
        "branchId" uuid NOT NULL,
        "name" varchar(150) NOT NULL,
        "description" text,
        "metric" "public"."contest_metric_enum" NOT NULL,
        "recurrence" "public"."contest_recurrence_enum" NOT NULL,
        "startsAt" timestamp NOT NULL,
        "endsAt" timestamp,
        "graceHours" int NOT NULL DEFAULT 72,
        "rankCount" int,
        "rankCertificateTemplateId" uuid,
        "thresholdValue" int,
        "thresholdCertificateTemplateId" uuid,
        "cancelledAt" timestamp,
        CONSTRAINT "FK_contests_branchId" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_contests_rankCertificateTemplateId" FOREIGN KEY ("rankCertificateTemplateId") REFERENCES "certificate_templates"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_contests_thresholdCertificateTemplateId" FOREIGN KEY ("thresholdCertificateTemplateId") REFERENCES "certificate_templates"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "contest_results" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "createdAt" timestamp NOT NULL DEFAULT now(),
        "updatedAt" timestamp NOT NULL DEFAULT now(),
        "createdBy" varchar,
        "updatedBy" varchar[] NOT NULL DEFAULT '{}',
        "contestId" uuid NOT NULL,
        "periodKey" varchar NOT NULL,
        "periodStart" timestamp NOT NULL,
        "periodEnd" timestamp NOT NULL,
        "finalizedAt" timestamp NOT NULL,
        "standings" jsonb NOT NULL,
        "breakdowns" jsonb NOT NULL DEFAULT '{}',
        CONSTRAINT "UQ_contest_results_contestId_periodKey" UNIQUE ("contestId", "periodKey"),
        CONSTRAINT "FK_contest_results_contestId" FOREIGN KEY ("contestId") REFERENCES "contests"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "contest_awards" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "createdAt" timestamp NOT NULL DEFAULT now(),
        "updatedAt" timestamp NOT NULL DEFAULT now(),
        "createdBy" varchar,
        "updatedBy" varchar[] NOT NULL DEFAULT '{}',
        "contestId" uuid NOT NULL,
        "periodKey" varchar NOT NULL,
        "operatorId" uuid NOT NULL,
        "callSign" varchar NOT NULL,
        "operatorName" varchar,
        "type" "public"."contest_award_type_enum" NOT NULL,
        "rank" int,
        "score" int NOT NULL,
        "certificateTemplateId" uuid,
        "serial" varchar NOT NULL,
        "issuedAt" timestamp NOT NULL,
        CONSTRAINT "UQ_contest_awards_serial" UNIQUE ("serial"),
        CONSTRAINT "UQ_contest_awards_contestId_periodKey_operatorId_type" UNIQUE ("contestId", "periodKey", "operatorId", "type"),
        CONSTRAINT "FK_contest_awards_contestId" FOREIGN KEY ("contestId") REFERENCES "contests"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_contest_awards_operatorId" FOREIGN KEY ("operatorId") REFERENCES "operators"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_contest_awards_certificateTemplateId" FOREIGN KEY ("certificateTemplateId") REFERENCES "certificate_templates"("id") ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_contest_awards_operatorId" ON "contest_awards" ("operatorId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "contest_awards"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "contest_results"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "contests"`);
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."contest_award_type_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."contest_recurrence_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."contest_metric_enum"`,
    );
  }
}
