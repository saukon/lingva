# Consumer SDK dependency remediation, 2026-12-30

Scope: pnpm SDK workspace, including development dependencies and reference applications. Rust and other ecosystem audits are tracked separately. This changes no public SDK/CLI release version, immutable artifact, or product API.

## Registry audit evidence

Baseline main commit `8c94ea00dbbadfac62fe2a2bb4395410fd4f9267`; lockfile SHA-256 `d5371ca522745624f5cb350b4c3bdf83135d976bf56d0f622e7fe674855a230e`. The independently installed historical checkout had identical lockfile bytes. Registry audit at comparison time reported:

| Scope                 |                                         Before | After |
| --------------------- | ---------------------------------------------: | ----: |
| Production            |  65 (2 critical, 19 high, 33 moderate, 11 low) |     0 |
| Full dependency graph | 132 (7 critical, 41 high, 65 moderate, 19 low) |     0 |

Both final audit commands are now mandatory CI workspace gates, exited 0 after a fresh frozen install and have no ignored advisory IDs or release-age exceptions. Audit results are time-specific, not a declaration that the software cannot have unknown vulnerabilities. The pnpm 12.10.0 frozen install preserved the lockfile hash `f46fff92346735849df6d4d3049dc0fd34fddfcd3cb79ab33563af6defbb87bc`. This security-only migration deliberately revalidates the manager's changed native distribution.

## Important changes

- Critical Vite development-server and pnpm package-manager fixes: Vite 8.1.7 and pnpm 12.10.0. CI pins and consumer tooling pins agree. Node 24.15 or later in the 24 line is required by the Angular and Nuxt tools.
- Scoped tar 8.2.2 + node-pre-gyp existing compatibility patch; node-forge 1.5.0; fixed semver, minimatch 11.0.30, selector parser, CSS selection and DOM stack, development server middleware, MCP/test tooling and HTML parsing dependencies. Published fixes are pinned centrally; broader major changes were validated through actual application builds and the existing installed-package compatibility tests.
- The old `html-minifier-terser` library had eight advisories without a patched version. The maintained official `html-minifier` fixes those advisories in versions through 5.6.4. The private `tooling/html-minifier-bridge` delegates existing CommonJS async minify callers to the pinned ESM implementation; it does not suppress findings, implement an unreviewed minifier, swallow errors or fall back to the old package. The Nuxt reference example's explicit build-time dependency also prevents automatic optional-peer resolution from restoring the original package. Two orphan lock metadata entries were removed after verifying no references remained; the new install and locked graph tests show the original package absent. The maintained minifier reports old deprecated options (`sortClassName`, script/style type attribute removal) as ignored; these optional output optimizations are not security controls. Tests verify comment preservation, minification, error propagation, actual webpack production plugin and generic minimizer calls. The original product HTML paths are built as regression tests.
- The security database has withdrawn [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) (braces, 2026-10-23 12:53:02 UTC, not practically exploitable) and [GHSA-gcqx-w48m-w2h4](https://github.com/advisories/GHSA-gcqx-w48m-w2h4) (deepmerge, 2026-11-16 18:55:38 UTC, does not describe a security vulnerability). Registry and GitHub were checked; both original ignores were removed. The existing deepmerge hardening patch and all CJS and UMD poisoning/compatibility tests are retained as defense-in-depth.

Maintained minifier advisory references: [noscript](https://github.com/advisories/GHSA-rhj3-8v7v-9x9v), [CPU denial of service](https://github.com/advisories/GHSA-8hjf-fpv2-qp3w), [URL rewriting](https://github.com/advisories/GHSA-64vc-xmc6-68xc), [script template XSS](https://github.com/advisories/GHSA-w94h-pxwq-2r67), [malformed markup](https://github.com/advisories/GHSA-8qm5-hj8f-2jcg), [template delimiters](https://github.com/advisories/GHSA-fqqw-8w82-9whr), [attribute escapes](https://github.com/advisories/GHSA-xj2w-hgmw-33h3), [fragment matching](https://github.com/advisories/GHSA-xwg2-h89f-j6f4). The highest required fixed successor version is 5.6.4.

## Reproduction

Use supported Node 24 and the pinned pnpm. If Corepack cannot launch the v12 native distribution, use the official package wrapper documented in the root README.

```sh
pnpm install --frozen-lockfile
pnpm audit --prod
pnpm audit
pnpm test:dependency-security
pnpm test:cli-release
pnpm build:packages
pnpm verify:packages
pnpm exec turbo run lint typecheck test --continue
pnpm --filter @lingva/docs build
pnpm --filter @lingva/example-nuxt-starter build
```

## Regression execution

Actual combined workspace results on Node 24.22.1: 70/70 Turbo lint, typecheck, test and prerequisite build tasks with forced execution (0 cache hits, concurrency 2); 358/358 Core tests; 36/36 dependency security tests; 40/40 CLI release tests; 11 public package builds and tarball checks; EN/RU Docusaurus and Nuxt production builds; Swift 5/5 local native XCTest. The initial fully parallel run had one unchanged 5 ms deadline test return local rather than request phase under load; the isolated suite and forced bounded rerun both passed without weakening deadline behavior. The preceding run using the machine's stale Node 24.5 failed Angular's existing supported-engine gate, hence the documented Node requirement.

After the Rust/Python patches were incorporated, the raw production/full pnpm audits were rechecked (0/0). Locked Rust tests: 76 unit and 60 integration passed. Release binary built and reported CLI 0.1.10, matching adapter versions. After adapting the updated quick-xml API, formatting, Clippy with warnings denied, Rustdoc with warnings denied, tests, release binary, and local crate package/verification all passed; no claim is made about an unrun cargo-llvm-cov coverage gate. Python SDK/CLI tests: 90/90 in an independent Python 3.14.3 environment. Base SDK wheel installed/imported on local Python 3.9.6 and the async HTTP guard rejected unsupported use before networking; the package resolver also refused the HTTP extra on Python 3.9 because no secure AnyIO version is compatible. Independently validated loopback behavior on Python 3.9.25 (synchronous fetch/API-key header) and Python 3.14.3 (synchronous and asynchronous fetch). The asynchronous HTTP extra requires Python 3.10+, while local and synchronous SDK features remain available on Python 3.9+. Non-JS registry and platform-scanner evidence is recorded separately from pnpm audit counts.

## Combined non-JavaScript dependency remediation

Verified independently against official OSV/RustSec/Maven registries, then integrated into this worktree and reran actual tests. Rust patched crates: quick-xml 0.41.0 (RUSTSEC-2026-0194/0195), rustix 1.1.6 (0486), rustls 0.23.46 (0346/0347/0348/0349), rustls-webpki 0.103.16 (0382), serde_json 1.0.157 (0649/0650/0659), tiny_http 0.12.2 (0729/0730), tokio 1.53.3 (0386), url 2.5.9 (0592), webpki-roots 1.0.10 (0381). Exact advisory IDs can be resolved at [RustSec](https://rustsec.org/advisories/). Python updates include [pytest advisory](https://osv.dev/vulnerability/PYSEC-2026-1845) and AnyIO affected versions ([CVE-2026-64847](https://osv.dev/vulnerability/GHSA-5p39-cfhj-2xmp), [CVE-2026-63374](https://osv.dev/vulnerability/GHSA-82r6-8w77-94w6)). Independently resolved an exact combined Cargo/Python graph with no actionable vulnerability. Two retained unmaintained notices, [chrono](https://rustsec.org/advisories/RUSTSEC-2026-0543.html) and [unsafe-libyaml](https://rustsec.org/advisories/RUSTSEC-2024-0449.html), have no patched releases and are not evidence of a specific exploitable vulnerability; migration requires dedicated API/semantic review.

Kotlin and serialization compiler plugin raised to stable 2.4.21 to address [GHSA-r937-wjx7-w2jp](https://osv.dev/vulnerability/GHSA-r937-wjx7-w2jp). The independent resolved Gradle runtime/test/buildscript graph (39 Maven coordinates) returned no advisories. Actual integrated Kotlin Gradle test: 5/5 on Temurin JDK 17.0.21.1 and Gradle 8.14.3. Gradle warns about the future Kotlin 2.5 compatibility floor; current Kotlin version was tested. Swift has no third-party SwiftPM dependencies. Flutter has no tracked package lock. The earlier successful exact-main and exact-dev CI jobs resolved the same 24-entry Pub graph, including 21 hosted versions; those exact hosted versions were independently queried against OSV with zero reported advisories. The new CI guard checks the actual resolved Pub graph against its generated lock on every Flutter preview run. The patched hosted Flutter execution and its full platform toolchain graph are not yet verified. The OS, JDK and framework installation security are outside this project's dependency graph; Python 3.9 interpreter itself is end-of-life, so local/synchronous compatibility does not promise that interpreter is secure.

## Preventive audit gate

Existing CI quality workflows now run the fail-closed `scripts/ci-nonjs-audit.py` against the exact Cargo lockfile, isolated Python SDK and CLI test environments, resolved Kotlin runtime/test and Gradle buildscript graphs, and the generated Flutter Pub graph/lock. The OSV request sends only public ecosystem/name/version coordinates and excludes local project packages; unknown/non-registry sources, unresolved Gradle entries, incomplete/paginated responses, and unavailable scans fail rather than report a clean result. The two specifically classified unmaintained Rust advisory IDs are printed as maintenance notices, not suppressed as vulnerabilities; any other advisory on the same crates fails normally.

Validated locally: six synthetic audit tests (including omission and unavailable-scan failures); actual Cargo 226 resolved versions (0 vulnerabilities, 2 maintenance notices); isolated Python graph 16 registry packages (0 vulnerabilities); Maven 39 resolved coordinates (0 vulnerabilities); workflow YAML formatting and CI routing five tests. The npm CI job now executes **both** production and full audits. These checks run with the existing dependency-sensitive CI jobs; they do not continuously scan an unchanged deployment or an untracked platform toolchain.
