# Contributing

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Setup

You need Windows or macOS, Node.js 24, npm and [omp](https://omp.sh/docs/install).

```sh
npm ci
npm start
```

Set `ARKRIDE_DATA` to a temporary folder while you work, so that your saved sessions are not touched.

```sh
# macOS
ARKRIDE_DATA=$(mktemp -d) npm start
```

```powershell
# Windows
$env:ARKRIDE_DATA = "$env:TEMP\arkride-dev"; npm start
```

## Scripts

| Command               | What it does                                                            |
| --------------------- | ----------------------------------------------------------------------- |
| `npm run verify`      | Format check, lint, type check and tests. Run it before a pull request. |
| `npm run format`      | Format with Prettier                                                    |
| `npm run lint`        | Lint with oxlint                                                        |
| `npm run check`       | Type check                                                              |
| `npm test`            | Tests                                                                   |
| `npm run build`       | Build into `dist/`                                                      |
| `npm run dist`        | Installers for your own machine, which a running Arkride can update to  |
| `npm run dist:public` | Installers to give away, without your local folders                     |

## Compare the Windows and macOS interface

On each platform, set `ARKRIDE_DATA` to a temporary folder as above. Use the same revision on both machines and run:

```sh
npm run build
npm run ui:capture
```

Each capture writes six screenshots and a JSON report to `ui-results/`. Set `ARKRIDE_UI_OUTPUT` to change the capture folder. CI also saves these files in the `ui-windows-latest` and `ui-macos-latest` artifacts.

Put `win32.json` and `darwin.json` together in `ui-results/` and run `npm run ui:compare`, or use `npm run ui:compare -- <directory>` for another folder. The comparison checks layout and styles, not pixels. Review the matching PNGs side by side for visual differences.

## Layout

| Folder          | Contents                                                               |
| --------------- | ---------------------------------------------------------------------- |
| `src/main`      | Electron main process: omp sessions, workers, accounts, browser bridge |
| `src/renderer`  | React interface                                                        |
| `src/shared`    | Types, commands and limits used on both sides                          |
| `src/extension` | Chrome and Edge side panel                                             |
| `test`          | Tests                                                                  |
| `scripts`       | Build stamp, packaging and interface checks                            |

## Issues

- Search the existing issues first.
- Report one problem per issue, and use the forms.
- A good bug report says what happened, what you expected and the steps to reproduce it, with your Arkride version, operating system and omp version.
- Report security problems as described in [SECURITY.md](SECURITY.md), not in an issue.
- Do not paste secrets or session transcripts.
- The `bug` label means something does not work as described. The `enhancement` label means a change or addition.
- A maintainer may close an issue that cannot be reproduced, after asking for details.

## Names

One sentence names a change everywhere: the commit, the pull request title and the branch.

- Commits and pull request titles: a short sentence saying what changes. Start with a verb such as Add, Fix or Remove, use sentence case, no prefix such as `feat:` and no period at the end. Keep it within 72 characters. Example: `Keep the composer text when switching sessions`.
- Branches: the same words in lowercase joined by hyphens, shortened if long. Put the issue number first when there is one. Example: `123-keep-composer-text`.
- Releases: the commit is `Release 0.2.0`, the branch `release-0.2.0` and the tag `v0.2.0`.
- Dependabot names its own branches and commits; leave them.

## Pull requests

- Fork the repository and branch from `main`, naming the branch as above.
- Link the issue, such as `Closes #123`.
- A maintainer sets the label that sorts your change in the release notes.
- Keep them small: one fix or one feature. Discuss a large change in an issue first.
- Add tests for behavior you change. Tests use temporary folders and invented data, and wait for events, not for time.
- Say why in the description, how you tested it, and add screenshots for interface changes.
- AI-assisted work is welcome. You are responsible for it and must review it first. Agents follow [AGENTS.md](AGENTS.md).
- By contributing, you agree that your work is released under the [MIT License](LICENSE).

## Review

A maintainer reviews every pull request. CI must pass. Expect questions about scope, failure cases and tests; answer them or push a change.

## Dependency updates

Maintainers review Dependabot pull requests and security alerts weekly. Dependabot checks npm, GitHub Actions and Docker base images. Check separately for updates to tools downloaded by scripts, including omp and Gitleaks. Review upstream changes, lockfile changes and new install scripts. Keep Actions pinned to full commit hashes.

If a vulnerability is actively exploited or rated high or critical, assign a maintainer immediately. Do not wait for the weekly review. Check exposure, patch and release promptly, or mitigate and record who will revisit it and when. Keep sensitive details private as described in [SECURITY.md](SECURITY.md).

Before merging, run `npm ci`, `npm audit --audit-level=high`, `npm run verify` and `npm run build`. Include development dependencies: they contain Electron and libraries shipped with Arkride. Exercise the affected feature, rebuild the image for Docker changes and check the affected workflow for Actions changes. Record the results in the pull request.

## If you committed a secret

1. **Revoke or rotate it first.** A pushed secret must be treated as public, even if you remove it right away.
2. Then remove it from your branch and its history.
3. Tell a maintainer privately, as described in [SECURITY.md](SECURITY.md). Do not post it in an issue or pull request.

## Releasing

For maintainers.

1. Run `npm version <x> --no-git-tag-version` and merge the change to `main`.
2. Tag that commit `v<version>`, matching `package.json`, and push the tag.
3. The release workflow checks the tag, runs `npm run verify`, builds the Windows and macOS installers and publishes a release with them, `SHA256SUMS` and generated notes. Nothing tests the installers first, so try the change in your own build before you tag.

The release notes are the changelog, so there is no CHANGELOG file.

### Trusted distribution

**Current releases do not meet this policy.** Windows builds are unsigned. macOS builds use an ad hoc signature, not a Developer ID, and are not notarized. The [release workflow](.github/workflows/release.yml) computes `SHA256SUMS` from the installers downloaded from the same run. This unsigned list can detect corruption, but it cannot prove who built the files. The workflow does not enforce the checks below.

For trusted distribution, the release maintainer must verify the reviewed tag, commit and build run. Sign and timestamp the Windows setup and portable executables with the approved Authenticode certificate. On macOS, use Developer ID Application signing and the hardened runtime. Notarize and staple the app before archiving it, and sign, notarize and staple each disk image.

Generate `SHA256SUMS` from the final files after signing and stapling. Publish a detached signature (`SHA256SUMS.asc`) from the release maintainer alongside it, and record the tag, commit and build run in the release notes. Confirm the signing key fingerprint, Windows publisher and Apple Team ID independently of the download.

Verify the manifest with `gpg --verify SHA256SUMS.asc SHA256SUMS`. Compare each file's SHA-256 with its exact filename in the verified manifest. Check both Windows executables in PowerShell, replacing `VERSION` with the release number:

```powershell
Get-FileHash .\Arkride-*-VERSION.exe -Algorithm SHA256
Get-AuthenticodeSignature .\Arkride-*-VERSION.exe | Format-List Path,Status,SignerCertificate,TimeStamperCertificate
```

Require `Valid`, the expected publisher and a timestamp. On macOS, check each architecture. Run the app checks on both the mounted and unzipped app, substituting the actual paths:

```sh
shasum -a 256 Arkride-VERSION-ARCH.dmg Arkride-VERSION-ARCH.zip
codesign --verify --verbose=2 Arkride-VERSION-ARCH.dmg
codesign -dv --verbose=4 Arkride-VERSION-ARCH.dmg
xcrun stapler validate Arkride-VERSION-ARCH.dmg
codesign --verify --deep --strict --verbose=2 Arkride.app
codesign -dv --verbose=4 Arkride.app
xcrun stapler validate Arkride.app
spctl --assess --type execute --verbose=4 Arkride.app
```

**Stop if any signature, identity, notarization or checksum is missing, invalid or unexpected.** Do not distribute or install those files as trusted builds.
