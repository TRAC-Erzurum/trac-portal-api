import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates the operator logbook (logbook_entries) with its source/status enums
 * and matching indexes. QSOs are later blind-matched (CONFIRMED) or linked to
 * a çevrim attendee row (NET_VERIFIED) by the logbook module.
 */
export class CreateLogbookEntries1797486042542 implements MigrationInterface {
  name = 'CreateLogbookEntries1797486042542';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DO $$ BEGIN
        CREATE TYPE "public"."logbook_entry_source_enum" AS ENUM ('MANUAL', 'ADIF');
      EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
    );
    await queryRunner.query(
      `DO $$ BEGIN
        CREATE TYPE "public"."logbook_entry_status_enum" AS ENUM ('UNCONFIRMED', 'CONFIRMED', 'NET_VERIFIED');
      EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "logbook_entries" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "createdAt" timestamp NOT NULL DEFAULT now(),
        "updatedAt" timestamp NOT NULL DEFAULT now(),
        "createdBy" varchar,
        "updatedBy" varchar[] NOT NULL DEFAULT '{}',
        "operatorId" uuid NOT NULL,
        "stationCallSign" varchar NOT NULL,
        "stationPlain" varchar NOT NULL,
        "counterpartCallSign" varchar NOT NULL,
        "counterpartPlain" varchar NOT NULL,
        "qsoAt" timestamp NOT NULL,
        "band" varchar NOT NULL,
        "mode" varchar NOT NULL,
        "rawMode" varchar NOT NULL,
        "submode" varchar,
        "frequencyMhz" numeric(10,6),
        "rstSent" varchar(10),
        "rstRcvd" varchar(10),
        "comment" varchar(500),
        "source" "public"."logbook_entry_source_enum" NOT NULL,
        "status" "public"."logbook_entry_status_enum" NOT NULL DEFAULT 'UNCONFIRMED',
        "matchedEntryId" uuid,
        "attendeeId" uuid,
        "confirmedAt" timestamp,
        CONSTRAINT "FK_logbook_entries_operatorId" FOREIGN KEY ("operatorId") REFERENCES "operators"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_logbook_entries_matchedEntryId" FOREIGN KEY ("matchedEntryId") REFERENCES "logbook_entries"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_logbook_entries_attendeeId" FOREIGN KEY ("attendeeId") REFERENCES "attendees"("id") ON DELETE SET NULL,
        CONSTRAINT "UQ_logbook_entries_attendeeId" UNIQUE ("attendeeId")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_logbook_entries_match" ON "logbook_entries" ("counterpartPlain", "band", "mode", "qsoAt")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_logbook_entries_stationPlain" ON "logbook_entries" ("stationPlain")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_logbook_entries_counterpartPlain" ON "logbook_entries" ("counterpartPlain")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_logbook_entries_qsoAt" ON "logbook_entries" ("qsoAt")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_logbook_entries_status" ON "logbook_entries" ("status")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "logbook_entries"`);
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."logbook_entry_status_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."logbook_entry_source_enum"`,
    );
  }
}
