# Repository agent instructions

## Verification

- Batch regular code changes and run `npm run quick` once per milestone.
  For UI changes, try the affected interaction once in Vite. Recheck only
  failures or changes made since the last check. Skip checks for prose edits.
- Do not maintain or run the test suite for routine iterations. Reserve
  `npm run check` (all tests and production build) for final PR verification
  or explicit requests. Do not repeat its individual steps.

Commit verified work frequently:

- Make a focused milestone commit after each independently useful fix, feature,
  or refactor.
- Do not wait until a long session ends to commit several unrelated changes.
- Keep commits buildable, reviewable, and safe to revert.
- Do not commit partial or failing work solely to create a checkpoint.
- Never amend, squash, force-push, or include unrelated user changes without
  explicit approval.
