import { MigrationInterface, QueryRunner } from 'typeorm';

export class ObservationConfidenceSettings1796128750824 implements MigrationInterface {
  name = 'ObservationConfidenceSettings1796128750824';

  /**
   * Replaces the scoring weights and the conflict rule with the confidence
   * label settings. Only the disaster_settings config row is rewritten; the
   * top-level keys are replaced, the others (duplicateRadiusMeters, ranking)
   * are kept.
   */
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "disaster_settings"
      SET "config" = ("config" - 'conflict') || '{
        "scoringWeights": {
          "create": { "ADMIN": 4, "FIELD_OFFICER": 4, "USER": 2 },
          "support": { "ADMIN": 3, "FIELD_OFFICER": 3, "USER": 1 },
          "contradict": { "ADMIN": -3, "FIELD_OFFICER": -3, "USER": -1 }
        },
        "confidence": {
          "halfLifeHours": 12,
          "priorFor": 1,
          "priorAgainst": 1,
          "minEvidence": 4,
          "likelyThreshold": 0.75,
          "misleadingThreshold": 0.40
        }
      }'::jsonb
    `);
  }

  /**
   * Restores the values written before this migration and removes the
   * confidence key.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "disaster_settings"
      SET "config" = ("config" - 'confidence') || '{
        "scoringWeights": {
          "create": { "ADMIN": 5, "FIELD_OFFICER": 4, "USER": 2 },
          "support": { "ADMIN": 3, "FIELD_OFFICER": 3, "USER": 1 },
          "contradict": { "ADMIN": -2, "FIELD_OFFICER": -2, "USER": -1 }
        },
        "conflict": { "minContradicts": 3, "ratioThreshold": 0.4 }
      }'::jsonb
    `);
  }
}
