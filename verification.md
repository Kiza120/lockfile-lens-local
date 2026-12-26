# Verification — v0.1.0

Local checks executed on 26 December 2026 on Linux, Node 24.24.0, Python 3.12.16 and Chromium 158.0.8127.0 (Playwright). This records completed checks, not a penetration test or a certification.

## Automated core

```text
npm test
tests 19
pass 19
fail 0
cancelled 0
skipped 0
todo 0
```

Coverage includes the exact synthetic result oracle, identity/key reordering, v2/v3 parsing, scope-only/range changes, raw-secret redaction, same-version source and integrity changes, source categories, missing integrity and lifecycle flags, nested/scoped dependency lookup, cycles, unresolved edges, root identity, relocation, release direction, workspace path masking, malformed structures, input bounds, BOM and CLI exit behavior. Final additional regression verifies that a workspace directory containing the substring "node_modules" is not misclassified.

## Browser artifact

```text
npm run build
Chromium 158.0.8127.0
PASS 1366×1080 — demo, filters, details, JSON download, reset,
local import, malformed input, privacy/no HTTP requests,
no horizontal overflow.
PASS 390×844 — demo, filters, details, JSON download, reset,
local import, malformed input, privacy/no HTTP requests,
no horizontal overflow.
```

Browser tests assert all four KPI counts, six matching entries, exactly three flagged rows, search narrowing, reason text, downloadable JSON contents, stale-result removal after malformed input, and successful re-comparison. No external HTTP(S) or WebSocket request, page error or horizontal overflow was observed in either viewport. Screenshot captured from the actual built page and visually reviewed. The initial QA harness used an expression that was blocked by the application's CSP; the harness was changed to a text-locator assertion (CSP was not weakened). Both browser checks then passed, and were rerun after the workspace regression fix.

## Scope of verification

Node tests and actual browser interaction checks independently exercise the shared core and packaged UI. Browser tests were run using viewport emulation, not real native devices or Firefox/WebKit. CI configuration is provided but remote CI was not executed in this private preparation workspace. No vulnerability/advisory checking, live dependency fetching or execution is attempted. This release candidate is suitable for local demonstration and review within its documented limitations, not a production security gate that guarantees safety.
