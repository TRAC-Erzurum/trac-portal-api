import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * DMR gateway packets were stored as heard over RF. Same rule as `derivePath`:
 * a BrandMeister destination or a `DMR` path entry. `raw` is untouched.
 */
export class ExcludeDmrFromRf1798550000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "aprs_positions"
      SET "viaRf" = false, "gatingIgate" = NULL, "usedDigipeaters" = '{}', "isDirect" = false
      WHERE ("viaRf" OR "gatingIgate" IS NOT NULL OR "usedDigipeaters" <> '{}')
        AND ("tocall" LIKE 'APBM%' OR split_part("raw", ':', 1) ~ ',DMR\\*?(,|$)')
    `);
  }

  /** The wrong values are not restored. */
  public async down(): Promise<void> {}
}
