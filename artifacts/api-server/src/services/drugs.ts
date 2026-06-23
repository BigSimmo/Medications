/**
 * Backward-compatible barrel that re-exports every public function from the
 * focused drug service sub-modules.
 *
 * Prefer importing directly from the sub-modules in new code:
 *   - drug-list-service     → getDrugList, getDrugCategories
 *   - drug-lookup-service   → getDrugByIdentifier
 *   - drug-mutation-service → createDrug, updateDrug, deleteDrugById
 */
export { getDrugList, getDrugCategories } from "./drug-list-service.js";
export { getDrugByIdentifier } from "./drug-lookup-service.js";
export { createDrug, updateDrug, deleteDrugById } from "./drug-mutation-service.js";
