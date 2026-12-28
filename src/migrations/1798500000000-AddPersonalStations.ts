import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPersonalStations1798500000000 implements MigrationInterface {
  name = 'AddPersonalStations1798500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "branch_communication_channels"
        ALTER COLUMN "branchId" DROP NOT NULL,
        ADD "equipmentId" uuid,
        ADD "ownerOperatorId" uuid,
        ADD "stationCallSign" varchar,
        ADD CONSTRAINT "UQ_branch_communication_channels_equipmentId"
          UNIQUE ("equipmentId"),
        ADD CONSTRAINT "UQ_branch_communication_channels_stationCallSign"
          UNIQUE ("stationCallSign"),
        ADD CONSTRAINT "FK_branch_communication_channels_equipmentId"
          FOREIGN KEY ("equipmentId") REFERENCES "equipment"("id")
          ON DELETE CASCADE,
        ADD CONSTRAINT "FK_branch_communication_channels_ownerOperatorId"
          FOREIGN KEY ("ownerOperatorId") REFERENCES "operators"("id")
          ON DELETE CASCADE,
        ADD CONSTRAINT "CHK_branch_communication_channels_owner"
          CHECK (("branchId" IS NULL) <> ("ownerOperatorId" IS NULL)),
        ADD CONSTRAINT "CHK_branch_communication_channels_station"
          CHECK ("ownerOperatorId" IS NULL
            OR ("equipmentId" IS NOT NULL AND "stationCallSign" IS NOT NULL))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Personal stations have no branch, so they cannot survive the old schema.
    await queryRunner.query(`
      DELETE FROM "branch_communication_channels"
      WHERE "ownerOperatorId" IS NOT NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "branch_communication_channels"
        DROP CONSTRAINT "CHK_branch_communication_channels_station",
        DROP CONSTRAINT "CHK_branch_communication_channels_owner",
        DROP CONSTRAINT "FK_branch_communication_channels_ownerOperatorId",
        DROP CONSTRAINT "FK_branch_communication_channels_equipmentId",
        DROP CONSTRAINT "UQ_branch_communication_channels_stationCallSign",
        DROP CONSTRAINT "UQ_branch_communication_channels_equipmentId",
        DROP COLUMN "stationCallSign",
        DROP COLUMN "ownerOperatorId",
        DROP COLUMN "equipmentId",
        ALTER COLUMN "branchId" SET NOT NULL
    `);
  }
}
