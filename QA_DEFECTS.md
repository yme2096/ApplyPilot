# ApplyPilot QA Defects

Updated: 2026-12-11. This log includes defects discovered during the current startup QA work. Test-harness setup errors are not categorized as product defects.

| ID | Severity | Reproduction | Expected | Actual / root cause | Fix | Regression / retest |
|---|---|---|---|---|---|---|
| UI-MOB-001 | P2 | Open authenticated Applications workspace at a 390 px mobile viewport; inspect collapsed navigation | Icon rail contains icons only; no clipped or overlapping labels | “Explore” appeared next to the icon. The nav item text itself was hidden, but the nested `.navcount` label retained its own font size and escaped the collapsed rail | Added a mobile media rule to hide `.sidebar .navitem .navcount` at widths up to 680 px | Added mobile assertion in `frontend/e2e/workflows.spec.ts`; targeted authenticated Applications Playwright run passed 1/1; full frontend suite 49/49; rebuilt main web image and verified HTTP 200; post-fix mobile screenshot captured |

## Test harness issues (not product defects)

- The first direct web probe used port 3000, while Compose publishes web at `127.0.0.1:5174`; the first request was refused. The correct configured endpoint returned HTTP 200.
- A document-worker `docker compose exec ... unittest` attempt targeted tests not baked into the running image. Running the worker source read-only in an isolated, network-disabled helper passed all four tests.
- The first isolated restore attempt used an unprivileged archive helper and failed on write permissions in the new restore volume. The harness was corrected to use a root-owned temporary archive helper against the restore volume only. The original volume remained mounted read-only and unchanged. The complete restore then passed.

No unresolved P0/P1 product defects were identified within the executed test scope. Untested high-impact requirements remain acceptance gaps, not proven defects; see `QA_TEST_MATRIX.md` and `QA_FINAL_REPORT.md`.
