import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Contest and logbook times were created as `timestamp` (no time zone), so the
 * Node process time zone leaked into stored values. Existing values were written
 * by UTC containers, hence they are interpreted as UTC.
 */
export class ContestLogbookTimestamptz1797791767121 implements MigrationInterface {
  name = 'ContestLogbookTimestamptz1797791767121';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "contests"
        ALTER COLUMN "startsAt" TYPE timestamptz USING "startsAt" AT TIME ZONE 'UTC',
        ALTER COLUMN "endsAt" TYPE timestamptz USING "endsAt" AT TIME ZONE 'UTC',
        ALTER COLUMN "cancelledAt" TYPE timestamptz USING "cancelledAt" AT TIME ZONE 'UTC';
    `);
    await queryRunner.query(`
      ALTER TABLE "contest_results"
        ALTER COLUMN "periodStart" TYPE timestamptz USING "periodStart" AT TIME ZONE 'UTC',
        ALTER COLUMN "periodEnd" TYPE timestamptz USING "periodEnd" AT TIME ZONE 'UTC',
        ALTER COLUMN "finalizedAt" TYPE timestamptz USING "finalizedAt" AT TIME ZONE 'UTC';
    `);
    await queryRunner.query(`
      ALTER TABLE "contest_awards"
        ALTER COLUMN "issuedAt" TYPE timestamptz USING "issuedAt" AT TIME ZONE 'UTC';
    `);
    await queryRunner.query(`
      ALTER TABLE "logbook_entries"
        ALTER COLUMN "qsoAt" TYPE timestamptz USING "qsoAt" AT TIME ZONE 'UTC',
        ALTER COLUMN "confirmedAt" TYPE timestamptz USING "confirmedAt" AT TIME ZONE 'UTC';
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "contests"
        ALTER COLUMN "startsAt" TYPE timestamp USING "startsAt" AT TIME ZONE 'UTC',
        ALTER COLUMN "endsAt" TYPE timestamp USING "endsAt" AT TIME ZONE 'UTC',
        ALTER COLUMN "cancelledAt" TYPE timestamp USING "cancelledAt" AT TIME ZONE 'UTC';
    `);
    await queryRunner.query(`
      ALTER TABLE "contest_results"
        ALTER COLUMN "periodStart" TYPE timestamp USING "periodStart" AT TIME ZONE 'UTC',
        ALTER COLUMN "periodEnd" TYPE timestamp USING "periodEnd" AT TIME ZONE 'UTC',
        ALTER COLUMN "finalizedAt" TYPE timestamp USING "finalizedAt" AT TIME ZONE 'UTC';
    `);
    await queryRunner.query(`
      ALTER TABLE "contest_awards"
        ALTER COLUMN "issuedAt" TYPE timestamp USING "issuedAt" AT TIME ZONE 'UTC';
    `);
    await queryRunner.query(`
      ALTER TABLE "logbook_entries"
        ALTER COLUMN "qsoAt" TYPE timestamp USING "qsoAt" AT TIME ZONE 'UTC',
        ALTER COLUMN "confirmedAt" TYPE timestamp USING "confirmedAt" AT TIME ZONE 'UTC';
    `);
  }
}
