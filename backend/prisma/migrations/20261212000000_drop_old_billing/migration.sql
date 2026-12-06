-- DropForeignKey
ALTER TABLE "contracts" DROP CONSTRAINT "contracts_relationship_id_fkey";

-- DropForeignKey
ALTER TABLE "contracts" DROP CONSTRAINT "contracts_designated_guardian_id_fkey";

-- DropForeignKey
ALTER TABLE "contracts" DROP CONSTRAINT "contracts_caregiver_user_id_fkey";

-- DropForeignKey
ALTER TABLE "contract_versions" DROP CONSTRAINT "contract_versions_contract_id_fkey";

-- DropForeignKey
ALTER TABLE "billing_rules" DROP CONSTRAINT "billing_rules_contract_version_id_fkey";

-- DropForeignKey
ALTER TABLE "rate_calendar_dates" DROP CONSTRAINT "rate_calendar_dates_contract_version_id_fkey";

-- DropForeignKey
ALTER TABLE "rate_calendar_dates" DROP CONSTRAINT "rate_calendar_dates_confirmed_by_fkey";

-- DropForeignKey
ALTER TABLE "monthly_settlements" DROP CONSTRAINT "monthly_settlements_contract_id_fkey";

-- DropForeignKey
ALTER TABLE "monthly_settlements" DROP CONSTRAINT "monthly_settlements_published_by_fkey";

-- DropForeignKey
ALTER TABLE "settlement_lines" DROP CONSTRAINT "settlement_lines_settlement_id_fkey";

-- DropForeignKey
ALTER TABLE "settlement_lines" DROP CONSTRAINT "settlement_lines_contract_version_id_fkey";

-- DropForeignKey
ALTER TABLE "settlement_line_sources" DROP CONSTRAINT "settlement_line_sources_line_id_fkey";

-- DropForeignKey
ALTER TABLE "settlement_line_sources" DROP CONSTRAINT "settlement_line_sources_event_revision_id_fkey";

-- DropForeignKey
ALTER TABLE "disputes" DROP CONSTRAINT "disputes_settlement_id_fkey";

-- DropForeignKey
ALTER TABLE "disputes" DROP CONSTRAINT "disputes_created_by_fkey";

-- DropForeignKey
ALTER TABLE "disputes" DROP CONSTRAINT "disputes_resolved_by_fkey";

-- DropTable
DROP TABLE "contracts";

-- DropTable
DROP TABLE "contract_versions";

-- DropTable
DROP TABLE "billing_rules";

-- DropTable
DROP TABLE "rate_calendar_dates";

-- DropTable
DROP TABLE "monthly_settlements";

-- DropTable
DROP TABLE "settlement_lines";

-- DropTable
DROP TABLE "settlement_line_sources";

-- DropTable
DROP TABLE "disputes";

