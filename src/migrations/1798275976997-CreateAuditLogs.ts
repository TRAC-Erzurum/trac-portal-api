import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAuditLogs1798275976997 implements MigrationInterface {
  name = 'CreateAuditLogs1798275976997';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "audit_logs" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
        "actorUserId" uuid,
        "actorCallSign" varchar,
        "actorName" varchar,
        "actorRole" varchar(32),
        "action" varchar NOT NULL,
        "method" varchar(8) NOT NULL,
        "route" varchar NOT NULL,
        "target" jsonb NOT NULL DEFAULT '{}',
        "statusCode" integer NOT NULL,
        "success" boolean NOT NULL,
        "ip" varchar,
        "userAgent" varchar(512),
        CONSTRAINT "FK_audit_logs_actorUserId" FOREIGN KEY ("actorUserId")
          REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_audit_logs_createdAt_id" ON "audit_logs" ("createdAt", "id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_audit_logs_actorUserId_createdAt" ON "audit_logs" ("actorUserId", "createdAt")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_audit_logs_action_createdAt" ON "audit_logs" ("action", "createdAt")`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "audit_log_settings" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "createdAt" timestamp NOT NULL DEFAULT now(),
        "updatedAt" timestamp NOT NULL DEFAULT now(),
        "createdBy" varchar,
        "updatedBy" varchar[] NOT NULL DEFAULT '{}',
        "retentionDays" integer NOT NULL DEFAULT 180
      )
    `);
    await queryRunner.query(`
      INSERT INTO "audit_log_settings" ("retentionDays")
      SELECT 180 WHERE NOT EXISTS (SELECT 1 FROM "audit_log_settings")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "audit_log_settings"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "audit_logs"`);
  }
}
