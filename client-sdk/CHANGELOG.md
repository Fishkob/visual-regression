# Changelog

## [7.0.2](https://github.com/Fishkob/visual-regression/compare/vrt-client-v7.0.1...vrt-client-v7.0.2) (2026-12-18)


### Miscellaneous Chores

* **release:** prepare 7.0.2 ([#149](https://github.com/Fishkob/visual-regression/issues/149)) ([0631e5e](https://github.com/Fishkob/visual-regression/commit/0631e5edb6f4fcb36644b46aeda2e07f04b24706))

## [7.0.1](https://github.com/Fishkob/visual-regression/compare/vrt-client-v7.0.0...vrt-client-v7.0.1) (2026-12-12)


### Bug Fixes

* **deps:** clear the dependency-scan gate ([a71550e](https://github.com/Fishkob/visual-regression/commit/a71550e7ab237e3694cb5c70ef5c7c2118ff10fc))

## [7.0.0](https://github.com/Fishkob/visual-regression/compare/vrt-client-v6.0.1...vrt-client-v7.0.0) (2026-12-12)


### ⚠ BREAKING CHANGES

* **upload:** accept PNG images only

### Features

* **upload:** accept PNG images only ([a636ba6](https://github.com/Fishkob/visual-regression/commit/a636ba666a40d1d34b082a8d13a6d9b819a21d96))

## [6.0.1](https://github.com/Fishkob/visual-regression/compare/vrt-client-v5.0.0...vrt-client-v6.0.1) (2026-12-11)


### Miscellaneous Chores

* **release:** prepare 6.0.1 ([52b9539](https://github.com/Fishkob/visual-regression/commit/52b953930b03ded82be2a3e87a46143d8725d8ec))

## [5.0.0](https://github.com/Fishkob/visual-regression/compare/vrt-client-v4.0.0...vrt-client-v5.0.0) (2026-11-24)


### ⚠ BREAKING CHANGES

* **projects:** `Project.teamId` is `NOT NULL`, so `POST /projects` needs an owning team (an ADMIN that names none answers 400, a member without a team 409). `PATCH /projects/:projectName/team` no longer accepts `teamId: null` — publishing is `PATCH /projects/:projectName/visibility`. An upload no longer creates a missing project; it answers 404, so a pipeline needs the project to exist. `ProjectGroup`/`Project.groupId` and `GET/POST /groups`, `PATCH/DELETE /groups/:id` and `PATCH /projects/bulk/group` are removed, together with `groupId` on `GET /projects/pending`, `GET /review/pending` and the bulk payload: export the group names before upgrading if you want to keep them.

### Features

* **projects:** require an owning team and drop groups ([cbc6e9e](https://github.com/Fishkob/visual-regression/commit/cbc6e9e24f53b7813b45ae1c0e099dae6c5d0736))
* **teams:** scope project access by team membership ([#109](https://github.com/Fishkob/visual-regression/issues/109)) ([137c54a](https://github.com/Fishkob/visual-regression/commit/137c54ad68e2916064c3aab3f30b22ccb1d5a443))

## [4.0.0](https://github.com/Fishkob/visual-regression/compare/vrt-client-v3.1.0...vrt-client-v4.0.0) (2026-11-13)


### ⚠ BREAKING CHANGES

* **client-sdk:** @fishkob/vrt/playwright no longer exports the reporter. Replace `testInfo.attach("screenshot", ...)` and the reporter config with `createVrt({...})` and `await vrt.capture(testInfo, page)`; `uploadOnFailureOnly` becomes the afterEach pattern documented in docs/ci-integration.md.

### Features

* **client-sdk:** capture explicitly instead of through attachments ([#89](https://github.com/Fishkob/visual-regression/issues/89)) ([bf273e9](https://github.com/Fishkob/visual-regression/commit/bf273e9cc78fcc1fc2f260f4885099476970bd0b))

## [3.1.0](https://github.com/Fishkob/visual-regression/compare/vrt-client-v3.0.0...vrt-client-v3.1.0) (2026-11-13)


### Features

* **review:** page the comment thread by cursor ([#72](https://github.com/Fishkob/visual-regression/issues/72)) ([9b8fe4d](https://github.com/Fishkob/visual-regression/commit/9b8fe4d6a29765b1d7af396b769f441cc14e897b))
* **webhooks:** notify when a comparison job fails for good ([#68](https://github.com/Fishkob/visual-regression/issues/68)) ([5e2547c](https://github.com/Fishkob/visual-regression/commit/5e2547c74d2c046025c07a66ed64088f71691ca3))

## [3.0.0](https://github.com/Fishkob/visual-regression/compare/vrt-client-v2.0.0...vrt-client-v3.0.0) (2026-11-09)


### ⚠ BREAKING CHANGES

* **users:** `POST /users` and `POST /users/:id/reset-password` no longer return `temporaryPassword`. The regenerated SDK, the admin dialog that now shows the link, and the e2e suites move with them. ADR-075 supersedes the account-lifecycle bullets of ADR-031.

### Features

* **users:** issue one-time invite links instead of temporary passwords ([#60](https://github.com/Fishkob/visual-regression/issues/60)) ([f3e5976](https://github.com/Fishkob/visual-regression/commit/f3e5976732b3d93e3e9161e3b1fb9e0ec8a76460))

## [2.0.0](https://github.com/Fishkob/visual-regression/compare/vrt-client-v1.0.0...vrt-client-v2.0.0) (2026-11-08)


### ⚠ BREAKING CHANGES

* **auth:** remove TOTP two-factor authentication ([#53](https://github.com/Fishkob/visual-regression/issues/53))

### Features

* **auth:** remove TOTP two-factor authentication ([#53](https://github.com/Fishkob/visual-regression/issues/53)) ([4b291ed](https://github.com/Fishkob/visual-regression/commit/4b291ed6b3188a1c8dec3a6d7ec5eea23c56be2e))

## [1.0.0](https://github.com/Fishkob/visual-regression/releases/tag/vrt-client-v1.0.0) (2026-11-07)


### Miscellaneous Chores

* start the independent client line at 1.0.0; no functional change since 3.5.0 ([ADR-070](../docs/adr/ADR-070-release-baseline-reset.md))
