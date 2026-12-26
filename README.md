# Lockfile Lens Local

**See what a package-lock changed, before you install anything.**

A dependency addition, source replacement, integrity change or unexpected lifecycle-script marker can be hidden in thousands of lines of lockfile churn. This lightweight review assistant turns two npm lockfile snapshots into a structured comparison. It is not a scanner or a security verdict.

![Actual Chromium screenshot of the synthetic demo](dashboard.png)

## Start in 30 seconds

Download and open [index.html](index.html) directly in a modern browser. It is fully self-contained; no server, accounts or extensions. Click **Load synthetic demo** to see a source/integrity change, dependency movement, a version update, and a new script marker. Or select two npm `package-lock.json` files. Filter the results, open details and export a JSON report. All processing happens locally.

The same core runs on Node.js 20+ (no npm install required):

```sh
node cli.mjs baseline.json candidate.json
node cli.mjs baseline.json candidate.json --fail-on-review
npm test
npm run build
```

The optional gate returns 2 when review signals exist, 1 for invalid/unreadable input, and 0 otherwise. Its exit code is a review policy hook, not a vulnerability assessment.

## What is compared?

| Review dimension | Implementation |
|---|---|
| Package identity | Exact installed path from the `packages` map (not just name); moved packages appear as removal plus addition. |
| Version | Major/minor/patch direction for recognizable SemVer; prerelease and build-only changes labeled separately. |
| Declaration | Root dependency, dev, optional and peer declaration presence and raw-spec *change*, without exposing raw range strings. |
| Source and integrity | Raw string equality; same-version changes, removed integrity, added/changed unusual sources, and unencrypted HTTP receive review signals. |
| Other metadata | Selected npm flags (including `hasInstallScript`) and dependency-map changes. |
| Graph context | One shortest static path from a root declaration through regular/optional dependencies, using nearest-ancestor installed-path lookup. |

The synthetic example includes six entries in each file: **one addition, one removal, four changed entries, and three entries containing review signals**. The domain `example.invalid`, versions, integrity strings and packages are fictional test data.

## Why this scope?

Npm's [lockfile format documentation](https://docs.npmjs.com/files/package-lock.json/) describes a concrete package tree and source/integrity metadata. Real npm CLI reports illustrate why examining changes can be valuable: [#9486](https://github.com/npm/cli/issues/9486) discusses Git dependency reference changes and lockfile updates; [#6301](https://github.com/npm/cli/issues/6301) reported lost source/integrity fields. These are historical/recent issue reports, not a claim that the bugs still exist in every npm release.

Existing options include [GitHub dependency review](https://docs.github.com/en/code-security/concepts/supply-chain-security/dependency-review), which combines dependency changes with known-vulnerability information, and [npm-diff](https://github.com/stixx/npm-diff), a lockfile diff formatter. Lens is a small companion specifically for offline, credential-redacted local diff triage and static path context. It complements—not replaces—npm audit, GitHub dependency review, signature/provenance checks, human code review and other tools. No claim of novelty or guaranteed popularity is made.

## Design

```text
baseline + candidate
         │
         ▼
  bounded JSON parser
         │
         ├─ root declarations
         ├─ exact installed-path metadata
         └─ static dependency path approximation
         │
         ▼
  deterministic change report
         │
         ├─ offline UI / filter / export
         └─ CLI JSON / optional gate
```

The pure JS core lives in `core.mjs`; `build.mjs` embeds the same code and synthetic snapshots in a single HTML file. No runtime third-party dependencies, registry lookups, package installation, lifecycle execution, network requests or persistent browser storage are part of the application. Browser CSP blocks external connections.

## Privacy and limitations

- Supports npm v2/v3 with a root `packages` entry. v1, yarn/pnpm and shrinkwrap semantics are outside support. Unknown fields (e.g. license) are not analyzed.
- Limits inputs to 8 MiB each, 20,000 package entries and 100,000 per-file package dependency declarations. Unusual path syntax is rejected rather than silently interpreted. Standard JSON parsing means repeated keys are last-wins, not explicitly detected.
- Graph is approximate: npm may choose alias, workspace, symlink, peer or optional/platform resolution differently. No install or registry metadata is used. Missing edges can reflect normal optional dependencies. Workspace folder names are masked; multiple redacted workspace paths can look identical.
- The report masks raw resolved URLs, integrity strings, dependency specifications and non-SemVer version strings. Package names, installed package paths, normal version strings and SemVer build metadata may still be sensitive. Inspect exports before sharing.
- No hashes are recomputed, no signatures/provenance or vulnerabilities checked. A flag is a heuristic prompt, not proof of compromise, and no flags do not mean a dependency is safe.
- Local graph input is untrusted data only; never execute/install it to use Lens.
- Browser verification covered Chromium desktop and mobile-width viewport, not a physical phone or other browser engines.

## Reproduce the checks

```sh
npm test
npm run build
# Optional QA-only dependency:
python -m pip install playwright
python -m playwright install chromium
python browser_test.py
# Or CHROMIUM_PATH=/path/to/chromium python browser_test.py
```

See [verification.md](verification.md) for actual local test results. The browser test exercises the built artifact independently of the Node tests and writes the screenshot.

**Portfolio attribution:** Renata Golisz · AI-assisted development (ChatGPT). The synthetic demonstration contains no employer or personal records. Version 0.1.0 is a local review prototype.
