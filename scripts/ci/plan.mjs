import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Matches update-core's release tag pattern (vX.Y.Z or vX.Y.Z-beta.N), anchored to a tag ref.
const releaseTagPattern = /^refs\/tags\/v(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})(?:-beta\.(0|[1-9][0-9]{0,8}))?$/;

export function checkReleaseVersions({ root = fileURLToPath(new URL('../../', import.meta.url)), ref = '' } = {}) {
  const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  const version = read('package.json').version;
  for (const directory of ['.', 'electron', 'server', 'web', 'phonegap']) {
    const pkg = read(`${directory}/package.json`);
    const lock = read(`${directory}/package-lock.json`);
    if (pkg.version !== version || lock.version !== version || lock.packages?.['']?.version !== version) throw new Error(`Release version mismatch in ${directory}: synchronize package.json and package-lock.json to ${version}`);
  }
  // Cordova uses a numeric app version; the beta suffix selects the update channel.
  const tag = releaseTagPattern.exec(ref);
  if (tag && `${tag[1]}.${tag[2]}.${tag[3]}` !== version) throw new Error(`Release tag ${ref} does not match package version ${version}`);
  return version;
}

export function buildPlan({ event, ref, requested = false, requestedDesktop = false }) {
  const manual = event === 'workflow_dispatch' && (requested === true || requested === 'true');
  if (manual && ref !== 'refs/heads/main') throw new Error('Signed Android builds require main. Select main in Run workflow.');
  const manualDesktop = event === 'workflow_dispatch' && (requestedDesktop === true || requestedDesktop === 'true');
  if (manualDesktop && ref !== 'refs/heads/main') throw new Error('Desktop release builds require main. Select main in Run workflow.');
  const releaseTag = event === 'push' && releaseTagPattern.test(ref || '');
  const signedAndroid = (ref === 'refs/heads/main' && (event === 'push' || manual)) || releaseTag;
  const desktopRelease = releaseTag || manualDesktop;
  return {
    signedAndroid,
    desktopRelease,
    releaseTag,
    reason: releaseTag
      ? `Release tag ${ref} pushed; building signed Android and release-profile desktop artifacts for a draft GitHub release.`
      : manualDesktop
        ? `Desktop release artifacts requested on main.${signedAndroid ? ' Android signing is also requested and retains release-signing approval.' : ''} No GitHub release will be created automatically.`
        : signedAndroid
        ? 'Android release requested on main; release-signing approval is required when configured.'
        : 'Validation builds only. Android signing runs on pushes to main, on version tags, or on manual requests on main.',
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  checkReleaseVersions({ ref: process.env.GITHUB_REF });
  const plan = buildPlan({ event: process.env.GITHUB_EVENT_NAME, ref: process.env.GITHUB_REF, requested: process.env.ANDROID_RELEASE_REQUESTED, requestedDesktop: process.env.DESKTOP_RELEASE_REQUESTED });
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `android-release=${plan.signedAndroid}\ndesktop-release=${plan.desktopRelease}\nrelease-tag=${plan.releaseTag}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Build policy\n\n${plan.reason}\n\nValidation: web, desktop, Android debug and iOS Simulator. Signed Android output: APK and AAB.${plan.desktopRelease ? ' Release-profile desktop artifacts are also produced.' : ''}${plan.releaseTag ? ' A draft GitHub release is also produced.' : ''}\n`);
  console.log(plan.reason);
}
