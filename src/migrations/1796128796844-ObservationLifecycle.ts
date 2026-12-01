import { MigrationInterface, QueryRunner } from 'typeorm';

export class ObservationLifecycle1796128796844 implements MigrationInterface {
  name = 'ObservationLifecycle1796128796844';

  /**
   * Record lifecycle: follow-ups point at the record they act on, needs carry
   * a resource kind, roots carry a structured province and district. Adds
   * nullable columns and enum values only; existing rows keep NULL.
   */
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."observation_type_enum" ADD VALUE IF NOT EXISTS 'ASSEMBLY_AREA_CLOSED'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."observation_type_enum" ADD VALUE IF NOT EXISTS 'MEDICAL_POINT_CLOSED'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."observation_type_enum" ADD VALUE IF NOT EXISTS 'SITUATION_RESOLVED'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."observation_type_enum" ADD VALUE IF NOT EXISTS 'DECEASED_TRANSFERRED'`,
    );

    await queryRunner.query(
      `ALTER TABLE "observations" ADD "followsObservationId" uuid NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "observations" ADD CONSTRAINT "FK_observations_followsObservationId" FOREIGN KEY ("followsObservationId") REFERENCES "observations"("id") ON DELETE SET NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_observations_followsObservationId" ON "observations" ("followsObservationId")`,
    );

    await queryRunner.query(
      `CREATE TYPE "public"."observation_resource_kind_enum" AS ENUM ('WATER', 'FOOD', 'SHELTER', 'MEDICAL_SUPPLIES', 'ENERGY', 'PERSONNEL', 'OTHER')`,
    );
    await queryRunner.query(
      `ALTER TABLE "observations" ADD "resourceKind" "public"."observation_resource_kind_enum" NULL`,
    );

    await queryRunner.query(
      `ALTER TABLE "observations" ADD "province" varchar NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "observations" ADD "district" varchar NULL`,
    );
  }

  /**
   * Drops the added columns, index, foreign key and resource kind type.
   * PostgreSQL cannot remove enum values, so the four added observation
   * types stay in `observation_type_enum`; they are harmless once unused.
   * Any data stored in the dropped columns is lost.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "observations" DROP COLUMN IF EXISTS "district"`,
    );
    await queryRunner.query(
      `ALTER TABLE "observations" DROP COLUMN IF EXISTS "province"`,
    );
    await queryRunner.query(
      `ALTER TABLE "observations" DROP COLUMN IF EXISTS "resourceKind"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."observation_resource_kind_enum"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_observations_followsObservationId"`,
    );
    await queryRunner.query(
      `ALTER TABLE "observations" DROP CONSTRAINT IF EXISTS "FK_observations_followsObservationId"`,
    );
    await queryRunner.query(
      `ALTER TABLE "observations" DROP COLUMN IF EXISTS "followsObservationId"`,
    );
  }
}
