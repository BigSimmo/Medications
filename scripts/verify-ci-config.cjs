const VERIFY_CI_STAMP_SCHEMA_VERSION = 1;
const VERIFY_CI_STEP_VERSION = "medications-verify-ci-2026-05-28.2";
const VERIFY_CI_STAMP_RELATIVE_PATH = ".local/verify-ci-stamp.json";
const VERIFY_CI_STAMP_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const VERIFY_CI_STEPS = [
  "setup:root-lock",
  "check:env",
  "check:verification-worktree",
  "check:identity",
  "check:server-owner",
  "check:cross-project-refs",
  "lint",
  "test",
];

module.exports = {
  VERIFY_CI_STAMP_MAX_AGE_MS,
  VERIFY_CI_STAMP_RELATIVE_PATH,
  VERIFY_CI_STAMP_SCHEMA_VERSION,
  VERIFY_CI_STEP_VERSION,
  VERIFY_CI_STEPS,
};
