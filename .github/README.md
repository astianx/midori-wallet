# Build and signing process

The `Midori builds` workflow validates every push and pull request. It can also be started from **Actions → Midori builds → Run workflow**.

| Trigger | Validation artifacts | Signed Android release | Draft GitHub release |
| --- | --- | --- | --- |
| Push to a branch other than `main` | Web, desktop, Android debug, iOS Simulator | Skipped, with a reason in the `plan` summary | Skipped |
| Pull request | Same validation artifacts | Skipped | Skipped |
| Push to `main` | Same validation artifacts | APK and AAB, after Android debug succeeds and environment protection permits it | Skipped |
| Manual run, `android_release` unchecked | Same validation artifacts | Skipped | Skipped |
| Manual run on `main`, `android_release` checked | Same validation artifacts | APK and AAB | Skipped |
| Manual run on `main`, `desktop_release` checked | Same validation artifacts plus release-profile desktop installers | Only if `android_release` is also checked | Skipped |
| Manual signing request on another branch | Policy error: select `main` | Rejected | Skipped |
| Push a tag `vX.Y.Z` or `vX.Y.Z-beta.N` | Same validation artifacts | APK and AAB | Release-profile desktop (Linux/macOS/Windows) built, Ed25519 update manifest signed, draft release published |

Release tags work from any ref the tag points to (normally a commit already on `main`); `scripts/ci/plan.mjs` treats them independently from the `main`-push policy above.

Signing uses the existing `release-signing` GitHub environment. Its required reviewers and deployment branch restrictions are repository settings; naming an environment in YAML does not configure those rules. Allow the `main` branch and `v*` tags, retaining the existing approval rules. Signing is not available to pull requests. Validation never receives the Android keystore.

To request a signed build manually:

```sh
gh workflow run ci.yml --ref main -f android_release=true
```

The workflow and manual input must first be present on the default branch. Re-running an old workflow execution uses its original revision and cannot pick up a workflow correction from a later commit.

To rebuild Windows, Linux and macOS installers without creating or replacing a
GitHub release, run `gh workflow run ci.yml --ref main -f desktop_release=true`.
Download the `midori-desktop-release-<os>-<sha>` artifacts, not the debug desktop
artifacts. Manual desktop release builds require `main` and do not implicitly
authorize Android signing or publication. For a same-version rebuild, add
distinctly named release assets and identify their source commit; do not replace
the published tag, original binaries or signed updater manifest.

## Shared preparation

Both native Android jobs use `.github/actions/setup-android`: JDK 17, Android SDK 36, Build Tools 36.0.0, and Gradle 8.14.2. Every build uses `.github/actions/setup-build`, Node from `.nvmrc`, the committed npm lockfiles, and an empty user npm configuration. Install scripts are disabled; Electron's binary installation is explicit.

Generate and validate dependency lockfiles with the CI toolchain: Node 22.22.2 and its bundled npm 10.9.7. Run `npm ci --ignore-scripts --no-audit --no-fund` in `packages/wallet-core` from an empty `node_modules` directory before committing dependency changes. A development installation can hide missing optional peer dependencies; `npm ci` checks the complete lockfile even when those peers are not used at runtime.

New pushes cancel obsolete validation runs on feature branches. A running workflow on `main` is not automatically cancelled by a newer push, so signing and cleanup can finish.

## Signing checks

Configure these secrets for the signing job:

- `ANDROID_KEYSTORE_BASE64`: the existing PKCS12 keystore, encoded as base64.
- `ANDROID_KEYSTORE_PASSWORD`: its password.
- `ANDROID_KEY_ALIAS`: the existing release key alias.
- `ANDROID_KEY_PASSWORD`: that key's password.

The preflight validates the secrets and alias before compilation. The build requires signing configuration instead of silently producing an unsigned APK. APK verification uses `apksigner`; AAB verification uses `jarsigner -verify -strict` against the same keystore and alias. The APK certificate must match the configured keystore. Temporary keystore and Cordova signing files are removed even after a failed step.

## Artifacts and diagnosis

Each uploaded artifact contains `manifest.json`: target, profile, version, commit, workflow run and attempt, completeness, file sizes and SHA-256 hashes. The Android release manifest also records the verified signing certificate. APK/AAB hashes must still match their signature-verification result when collected.

macOS builds use `macos-15-intel` to avoid the unavailable ARM runner pool. Desktop packaging sets `MIDORI_DESKTOP_ARCH=arm64` explicitly, preserving the Apple Silicon ZIP and DMG target regardless of the build host. iOS validation produces a simulator bundle on the Intel host. Runner labels: [GitHub reference](https://docs.github.com/en/actions/reference/runners/github-hosted-runners); target architecture: [Electron Forge CLI](https://www.electronforge.io/cli).

macOS produces ZIP and DMG. DMGs use APFS, are verified with `hdiutil verify`, and retry only `Resource busy`, at most three attempts. Invalid partial images are removed. If DMG creation still fails, the job remains failed and its completed ZIP is preserved with an incomplete manifest. A partial artifact set is not a successful release.

Linux produces ZIP and DEB; Windows produces its Squirrel installer and update files. `MIDORI_DESKTOP_FORMAT=zip` supports local ZIP-only Linux builds. iOS Simulator apps remain inside a tarball to preserve executable permissions. None of these jobs deploys the website; only a pushed release tag publishes a (draft) GitHub release, described below.

## Cutting a release

Pushing a tag matching `vX.Y.Z` (stable channel) or `vX.Y.Z-beta.N` (beta channel) runs `desktop-release` (the same desktop job, with `MIDORI_BUILD_PROFILE=release`, so installers are branded "Midori Wallet" instead of "Midori Wallet Beta") and `android-release`, then the `release` job:

Keep the root, `electron`, `server`, `web`, and `phonegap` package versions and lockfile root versions synchronized (currently `1.0.7`). `plan` checks them on every run and rejects a tag whose numeric version differs. Beta tags use the same numeric app version (for example, `v1.0.7-beta.1` builds app version `1.0.7`), because Cordova requires a numeric version; the tag and signed manifest identify the beta channel.

Keep `android-versionCode` in `phonegap/config.xml.template` within the numeric app version's range: `(major * 10000 + minor * 100 + patch) * 10 + revision`, where `revision` is 0–9. The final digit permits an Android store rebuild without changing the visible `versionName`. The current `1.0.7` rebuild uses `100071` (revision 1), following the original `100070` and `1.0.6`'s `100060`. The historical-range test and the explicit current-build regression protect both requirements; update the current-build fixture deliberately when preparing another release. Before selecting a code, confirm it is greater than every code uploaded to Google Play, including all testing tracks. Do not remove the override: Cordova's default `10007` is lower than the already-distributed APK. Verify both `versionName` and `versionCode` in the built APK before publishing.

For an Android-only rebuild with the same visible version, use the signed APK/AAB artifacts from the `main` push (or a manual signing run), not a replacement of the published GitHub release or its tag. Google Play upgrades by `versionCode`; the semver-based GitHub updater does not treat another `1.0.7` binary as a newer release. Use the AAB for Google Play and the APK for direct installation.

Before the next release, update those five packages together, commit the result, and let the PR checks pass:

```sh
for package in . electron server web phonegap; do
  npm --prefix "$package" version 1.2.3 --no-git-tag-version --ignore-scripts
done
```

```sh
git tag v1.2.3   # or v1.2.3-beta.1 for the beta channel
git push origin v1.2.3
```

The `release` job (`release-signing` environment — same required reviewers as Android signing):

1. Downloads the `android-release` and three `desktop-release` artifacts.
2. Runs `scripts/ci/release.mjs` to pick exactly one installer per platform/arch (APK for `android`, the Squirrel `...-Setup.exe` for `win32`, the `.dmg` for `darwin`/`arm64`, the `.deb` for `linux`/`x64`) and the full list of files to upload. It fails if an installer is missing or duplicated, or two uploads have the same basename. Desktop collection replaces spaces with hyphens in installer/ZIP filenames so GitHub download URLs satisfy the client's verification rules. Squirrel `.nupkg` names and `RELEASES` contents remain unchanged.
3. Runs `scripts/sign-update-manifest.mjs` to build and Ed25519-sign `midori-updates-<channel>.json`, using the `UPDATE_SIGNING_PRIVATE_KEY` secret (PKCS8 PEM, `release-signing` environment). The matching public key is the `MIDORI_UPDATE_PUBLIC_KEY` repository variable. Before uploading, the script checks that the keys match and verifies the signed manifest using the same code as the client.
4. Publishes (or updates, with `--clobber`) a **draft** GitHub release named after the tag, uploading every installer plus the signed manifest and its `.sig`.

Drafts are intentional: `createGitHubUpdates` filters `!item.draft`, so clients never see the release until someone reviews the draft on GitHub and publishes it. Beta tags create drafts marked as prereleases, which the beta updater requires. A rerun can replace assets on an existing draft, but refuses to modify an already-published release; create a new version instead.

Desktop packages are **not code-signed or notarized**: the Ed25519 manifest authenticates downloads, but is not Windows Authenticode or Apple Developer signing. Android APK/AAB files are signed with the configured keystore.

Run `npm run test:build` and `actionlint .github/workflows/ci.yml` when changing this process. Native toolchains still require validation on their corresponding operating systems.

## Dependency security

Build-tool security updates use locked versions: ESLint `10.16.0`, Sentry Electron `8.5.0`, and Cordova iOS `8.2.0`. The iOS update uses upstream Xcode support without its legacy vulnerable `uuid` dependency.

Cordova 13 still requests `minimatch` 10 through its npm tooling. `phonegap/package.json` overrides only that major to the patched `11.0.10` for GHSA-g3hv-75wg-m249. Its named `minimatch`/`Minimatch` API and Node requirement are compatible with this project's pinned Node 22.22.2; Cordova project preparation and native CI builds must continue passing. Remove this override when the Cordova dependency chain requests a patched version itself. Do not downgrade Cordova or use `npm audit fix --force` to hide the finding.

**Unresolved upstream:** GHSA-848j-6mx2-7j84 affects every published `elliptic` version through 6.6.1. It remains a transitive development dependency of `vite-plugin-node-polyfills` → `node-stdlib-browser` → `crypto-browserify`; there is no patched version to select. The wallet enables only buffer/events/process/stream/util polyfills, and the `midori-crypto-polyfill-policy` build hook fails if rendered `elliptic` or `crypto-browserify` code enters any web/desktop/mobile client bundle. This containment is not a dependency fix: keep the audit finding open until upstream removes or replaces the vulnerable package. Do not substitute an unreviewed cryptographic implementation just to make the audit green.
