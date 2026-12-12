# CI Integration

Visual Regression is built to run from a pipeline: upload a capture, wait for the comparison, and fail the job when the change needs a human review.

## 1. Authenticate

Create an API key once and store it as a secret (for example `VRT_API_KEY`):

- In the dashboard: **API keys** (`/api-keys`) → create.
- From a bootstrap shell, using `ADMIN_API_KEY`:

```bash
curl -X POST http://localhost:3000/api/v1/admin/api-keys \
  -H "x-admin-key: $ADMIN_API_KEY" \
  -H 'content-type: application/json' \
  -d '{"name":"ci-pipeline"}'
```

The response contains `rawKey`, shown exactly once. Send it as `x-api-key` on every product request. Pass `scopes` (for example `["upload","read"]`, or `["upload","read","approve","admin"]` for scripting) and `projectNames` to narrow the key; the default is `upload` only.

A single-file upload needs `upload`. A `runKey` upload also needs `read` for the status poll and `admin` for `POST .../finish`.

### Key lifecycle

Create one key per pipeline, so a leak is revoked without touching the others.
Listing, creating, rotating, revoking and deleting keys all require a **browser
session** — an API key cannot manage keys, so a leaked CI key cannot escalate into
permanent access:

```bash
# Both require a browser session — an API key cannot manage keys.
POST /api/v1/api-keys/:id/rotate   {"graceMinutes": 60}
POST /api/v1/api-keys/:id/revoke   {"reason": "rotated in CI"}
```

Rotation keeps the scopes and the project allowlist and returns the new `rawKey`
once. `graceMinutes` (default 0) keeps the previous key working for that long, so a
pipeline can be switched without a failed build; omitting `expiresInDays` inherits
the predecessor's remaining lifetime. Revocation is immediate and records the
reason in the audit trail. The dashboard shows owner, scopes, project badge, last
use and expiry per key and offers the same lifecycle from the row: **Rotate**
(with the grace window), **Revoke** (with an optional reason) and **Delete** (the
hard removal). A retiring key can be revoked early but not rotated again; a
revoked or expired key only offers delete.

## 2. Upload and wait

Project and test names use letters, digits, `-` and `_`. The **project has to
exist** before a capture reaches it: every project has an owning team
([ADR-083](../docs/adr/ADR-083-project-always-has-a-team.md)), and a pipeline that
holds an upload key cannot name one. Create it once in the UI (or with an
`admin`-scoped key: `POST /projects` with a `teamId`); an unknown project answers
`404`, which is what keeps a typo in a CI script from minting a project nobody
owns. The first upload then creates the branch and the test.

```bash
# 1) Upload the capture.
curl -X POST \
  "https://vrt.example.com/api/v1/projects/checkout/tests/login/upload?testKind=image" \
  -H "x-api-key: $VRT_API_KEY" \
  -F "file=@artifacts/login.png" \
  -F "viewport=1920x1080" \
  -F "browser=Chromium" \
  -F "environment=staging" \
  -F "branch=$BRANCH"
```

The upload returns one of three statuses:

| Status              | Meaning                                                       | CI outcome        |
| ------------------- | ------------------------------------------------------------- | ----------------- |
| `identical`         | The capture matches the baseline.                             | pass              |
| `baseline_created`  | This was the first capture of the variant.                    | pass              |
| `comparison_queued` | A comparison job was enqueued; the response includes `jobId`. | wait, then decide |

```json
{
  "status": "comparison_queued",
  "jobId": "cm...",
  "branch": "feature/x",
  "...": "..."
}
```

The upload also accepts the optional form fields `runKey`, `commitSha`, `commitMessage` and `ciUrl` to group the capture into a CI run; see [Runs and gates](#3-runs-and-gates). Without `runKey` the request behaves exactly as shown here.

```bash
# 2) Wait for the job (wait is capped at 30s per request; repeat until terminal).
curl --get \
  "https://vrt.example.com/api/v1/projects/checkout/tests/login/jobs/$JOB_ID" \
  -H "x-api-key: $VRT_API_KEY" \
  --data-urlencode "branch=feature/x" \
  --data-urlencode "wait=30"
```

```json
{
  "id": "cm...",
  "status": "COMPLETED",
  "testId": "cm...",
  "error": null,
  "createdAt": "2026-10-28T10:00:00.000Z",
  "completedAt": "2026-10-28T10:00:02.000Z",
  "comparison": {
    "id": "cm...",
    "status": "PENDING_APPROVAL",
    "mismatchPixelCount": 157,
    "mismatchPageCount": null,
    "pageCount": null
  }
}
```

`comparison` is `null` when the job produced no reviewable comparison (for example an unchanged capture, or the comparison was already retired). A `PENDING_APPROVAL` comparison means the pipeline should fail and link the reviewer to the dashboard:

```
https://vrt.example.com/projects/checkout/tests/login?branch=feature%2Fx
```

Job states: `PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`. `COMPLETED` with `comparison.status === "APPROVED"` is also a pass.

## 3. Runs and gates

The upload accepts four optional form fields that put the capture into a run:
`runKey`, `commitSha`, `commitMessage` and `ciUrl`. A run is unique per project
and branch, carries the commit a pipeline tested into the dashboard, and groups
the captures of that pipeline. It groups and gates work; it does not isolate
candidates — latest-wins still applies per variant, so two jobs that upload the
same variant supersede each other.

Finish the run with `POST /api/v1/projects/{project}/runs/{runKey}/finish`; it
returns the same gate as `GET /api/v1/projects/{project}/runs/{runKey}/status`
(both take `branch`). Finish is idempotent, and a later upload into a finished run
reopens it: new content means the run was not done.

| State     | Meaning                                              | Your job             |
| --------- | ---------------------------------------------------- | -------------------- |
| `passed`  | No failed jobs, nothing pending, run finished.       | pass                 |
| `failed`  | At least one job failed (`status.failedJobs`).       | fail                 |
| `pending` | Comparisons await review, or jobs are still running. | fail (or warn)       |
| `open`    | Not finished and no pending work when you read it.   | fail: finish the run |

So the last step of a pipeline is a single finish call that gates on the response
(`$CI_BRANCH` and `$CI_RUN_ID` are the values your pipeline exports; parsing needs
`jq`):

```bash
VRT=https://vrt.example.com
API=$VRT/api/v1/projects/checkout

state=$(curl -sS -X POST "$API/runs/$CI_RUN_ID/finish?branch=$CI_BRANCH" \
  -H "x-api-key: $VRT_API_KEY" | jq -r .status.state)
if [ "$state" != "passed" ]; then
  echo "run $state: $VRT/projects/checkout/runs/$CI_RUN_ID" >&2
  exit 1
fi
```

`status.mutedPending` is the subset of pending comparisons that belongs to muted
or quarantined tests. Those do not hold the gate, so a run can be `passed` with
them listed. A queued job that has not reached a terminal state does not change
the answer: the run status decides.

The run's JUnit, HTML and CSV reports come from
`GET /api/v1/projects/{project}/runs/{runKey}/report/{format}`; the formats are
described in [Reports and trends](#5-reports-and-trends).

## 4. Playwright captures (SDK)

The TypeScript client uploads what a test captures — a page, a buffer or a PDF —
with one call. There is no reporter and no attachment, so nothing is inferred
from Playwright's artifact list and the bytes never pass through `test-results/`.

The client is published to npm as `@fishkob/vrt` and versions independently of the platform. It speaks `/api/v1`; a 7.x client targets the PNG-only server and still works for PNG/PDF against a 6.x server. For an installation without registry access, pack the package where the registry is reachable and carry the tarball over — npm is the artifact store, the release page carries the notes ([ADR-073](adr/ADR-073-release-assets-and-immutable-releases.md)).

```bash
npm i @fishkob/vrt@7

# offline mirror: pack where the registry is reachable, install where it is not
npm pack @fishkob/vrt@7            # produces fishkob-vrt-<version>.tgz
npm i ./fishkob-vrt-<version>.tgz
```

```ts
// tests/vrt.ts
import { createVrt } from "@fishkob/vrt/playwright";

export const vrt = createVrt({
  apiUrl: "https://vrt.example.com/api/v1",
  apiKey: process.env.VRT_API_KEY!,
  project: "checkout",
  runKey: process.env.CI_RUN_ID,
  branch: process.env.CI_BRANCH || "main",
  environment: "ci",
});
```

```ts
// checkout.spec.ts
import { test } from "@playwright/test";
import { vrt } from "./vrt";

test("cart summary", async ({ page }, testInfo) => {
  await page.goto("/cart");
  await vrt.capture(testInfo, page);
});
```

- `capture(testInfo, page)` screenshots the page (`fullPage: true` unless `{ fullPage: false }`) and uploads it immediately into `<project>`, under the title path reduced to `[A-Za-z0-9_-]`, at most 100 characters: `checkout.spec.ts / cart summary` becomes `checkout-spec-ts-cart-summary`. An over-long name keeps a stable hash of the full title path, so two tests that share a prefix stay two tests.
- Bytes work as well: `vrt.capture(testInfo, await page.pdf(), { kind: "pdf" })` for a PDF, or a buffer you produced yourself. A PDF buffer is recognised by its `%PDF-` header when `kind` is omitted.
- The first capture of a variant creates the branch and the baseline; the project must already exist (an unknown project answers `404`). Later captures are compared against it. `viewport`, `browser` and `environment` are the Variant and are matched verbatim, case included.
- A failed upload never fails the test run: `capture` resolves to a `CaptureUploadResult` (`ok: false`, `error`) and `onUpload` receives it. A page that cannot be screenshotted throws — that is a test bug, not an upload failure.
- The remaining client options (`commitSha`/`commitMessage`/`ciUrl`, `configPath`, `maxAttempts`, `onUpload`, `onConfigError`) are on `VrtClientOptions` in the published types.
- See [client-sdk/README.md](../client-sdk/README.md) for the full API and how the tarball is built.

### Element captures (selector)

A page screenshot is the default. For one element, take the locator's screenshot
and hand those bytes to the client; the locator is a CSS selector, `getByRole`
or `getByTestId`, as usual:

```ts
test("cart summary", async ({ page }, testInfo) => {
  await page.goto("/cart");

  const summary = page.locator("#cart-summary");
  await vrt.capture(testInfo, await summary.screenshot());
});
```

The upload is the element's box, not the page around it: `fullPage` and the
page's size do not apply, and the variant, retry, run and threshold rules above
are unchanged. The box is also the screenshot's size, so a change that resizes
the element is a dimension mismatch and follows the test's size policy
([Notes and limits](#6-notes-and-limits)) — a container that grows with its
content turns every content change into a size change.

The test name is the identity, not the selector: one test owns one screenshot
per variant, so two elements in one test collide (latest wins). Name the tests
after the elements instead:

```ts
for (const section of ["summary", "totals", "shipping"]) {
  test(`cart ${section}`, async ({ page }, testInfo) => {
    await page.goto("/cart");
    await vrt.capture(
      testInfo,
      await page.locator(`#cart-${section}`).screenshot(),
    );
  });
}
```

Playwright waits for the element (attached, visible, stable) but not for the data
inside it: settle async content first, or the empty box becomes a valid baseline
and the next capture fails the comparison for the wrong reason. A job that
uploads through the [GitHub Action](#7-the-github-action) instead of the SDK
writes the element to a file with
`screenshot({ path: "artifacts/cart-summary.png" })` and passes that path as
`file:`.

### Upload failures only

Call the client from an `afterEach` and skip the tests that ended as expected:

```ts
test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  await vrt.capture(testInfo, page);
});
```

The hook runs per attempt. A suite that does not want a flaky first attempt in
the inbox checks `testInfo.retry` as well.

### Turning uploads off

The `capture` call is the switch: leave it out for a test, or make the client
conditional so a pipeline without the secret sends nothing while the tests keep
calling `vrt?.capture(testInfo, page)`:

```ts
const apiKey = process.env.VRT_API_KEY;

export const vrt = apiKey
  ? createVrt({
      apiUrl: "https://vrt.example.com/api/v1",
      apiKey,
      project: "checkout",
    })
  : undefined;
```

There is no per-test ignore list and no server-side upload filter: the API stores
whatever a key is allowed to send. The key is therefore the server-side control —
`scopes` (an `upload` key cannot read or approve) and `projectNames` (the projects
it may touch) ([permissions](permissions.md)).

### Config-as-code thresholds (`.vrt.json`)

A repository can carry its visual tolerances next to the tests. The client
reads `.vrt.json` from the working directory (override with `configPath`) and
sends the matching value as the upload's `pixelDiffThreshold`:

```json
{
  "thresholds": {
    "checkout.spec.ts / cart summary": 12,
    "login works": 4
  }
}
```

- Keys are the client's canonical name (`<title path joined with " / ">`), the
  reduced name the dashboard shows, the bare test title, or the last path
  segment.
- The server applies the value when the upload creates the baseline. On an
  existing baseline it can only **tighten** (lower) the threshold — a raise is
  ignored, because raising a threshold auto-accepts pending comparisons and is
  an ADMIN action ([ADR-057](adr/ADR-057-config-as-code-thresholds.md)).
- Any HTTP caller can use the same field: send `pixelDiffThreshold=<pixels>` in
  the upload multipart body. Thresholds are image-only; a PDF upload ignores
  them.
- The file is optional; a missing file means "no thresholds". An unreadable or
  invalid file is reported through `onConfigError`, and uploads proceed without
  thresholds.
- A project-wide default (not per test) is set by an ADMIN in **Project
  settings → Pixel threshold**; it applies to variants that have no threshold of
  their own and takes effect for comparisons that run after saving.

## 5. Reports and trends

Run reports are read-only, project/branch-scoped and use the same authentication as the rest of the API:

```bash
curl -H "x-api-key: $VRT_API_KEY" \
  "https://vrt.example.com/api/v1/projects/checkout/runs/$RUN_KEY/report/junit?branch=main"
```

| Format  | Content                                                                                                                                                                                                               |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `junit` | One `<testcase>` per test/variant uploaded in the run. A pending review or a failed job is a `<failure>` whose text links to the dashboard test page, so a standard CI viewer shows the gate exactly as the API does. |
| `html`  | Self-contained report (counts, pending/failed/approved rows, dashboard links). It links to tests rather than embedding thumbnails — presigned screenshot URLs expire.                                                 |
| `csv`   | Stable rows (project, run, branch, test, kind, variant, outcome, mismatch, detail) for spreadsheets/BI; the endpoint is not paginated, so repeated exports of an unchanged run are identical.                         |

The run detail page has the same three downloads. `GET /api/v1/projects/{project}/trends?days=30` returns:

- `daily[]` — changed / unchanged / within-threshold comparison counts per day.
- `pendingReview` — count plus average/max age of comparisons awaiting review, in seconds.
- `approvalLatency` — count plus average time from comparison completion to approval, in seconds (matched through the durable outcome history).
- `flakeRate` — tests with both changed and clean outcomes in the window vs. all tests.

The dashboard shows these on the project's Trends page. The underlying `ComparisonOutcomeEvent` rows are written after each comparison completes (outside the comparison transaction) and survive test/branch deletion, so trends do not depend on comparisons that approval deletes.

## 6. Notes and limits

- **Formats:** image uploads accept **PNG only**. JPEG and WebP are rejected with `400` — capture losslessly (Playwright and browser screenshots are PNG by default) so a recompressed capture cannot drift from its baseline. A dimension mismatch follows the test's size policy (`FAIL` default, `PAD`, `CROP`, `RESIZE`); PDFs are the other kind.
- **Variant:** `viewport`, `browser` and `environment` are the baseline's identity and are matched verbatim, case included. Keep them identical across runs: a changed value is a new variant, whose first upload creates a baseline and passes without comparing.
- **Branch:** omit `branch` to use the project default; a new branch inherits the target branch's baseline. Pass the branch that produced the capture. Approving on a branch never touches the target — what to do after the merge is in [branches.md](branches.md).
- **Wait cap:** the API accepts `wait` up to 30 seconds per request. Loop for longer budgets.
- **Idempotency:** uploads are content-addressed per test/variant; an identical capture short-circuits as `identical`. A retried job-status request is safe.
- **Runs:** `runKey` groups uploads and adds commit metadata. Finish the run explicitly (idempotent) and gate on the run status. Runs do not isolate candidates — latest-wins still applies per variant. See [Runs and gates](#3-runs-and-gates).
- **Threshold:** an image diff at or below the baseline's `pixelDiffThreshold` is auto-accepted — the candidate is discarded, the baseline is kept, and the job completes with `comparison: null`. A threshold of 0, the default, keeps every non-zero diff reviewable. The threshold is per variant and image-only; PDF comparisons always need review.
- **Webhooks:** project endpoints can subscribe to `review.requested`, `comparison.approved`, `review.assigned`, `review.comment` and `job.failed` — the last one fires when a comparison dies in the worker, which the CI job already sees as a failed run (dashboard → project → **Webhooks**; `ADMIN` session only). Deliveries are signed with `X-VRT-Timestamp` + `X-VRT-Signature: sha256=<hmac(secret, timestamp.body)>`, retried with backoff, and identified by `X-VRT-Delivery-Id` (at-least-once). The payload carries a dashboard link, not a presigned storage URL. Pipelines can still use the wait endpoint. See [Webhooks](webhooks.md) for payloads, signature verification, the admin API and troubleshooting.
- **Rate limit:** uploads are capped per API key (`UPLOAD_RATE_LIMIT_PER_MINUTE`, default 240). The status endpoint is not upload-rate-limited.

## 7. The GitHub Action

The repository root is a composite action, so a GitHub workflow needs no SDK, no
script and no `curl`:

```yaml
- uses: Fishkob/visual-regression@<commit-sha> # pin a SHA, not a branch
  with:
    api-url: https://vrt.example.com
    api-key: ${{ secrets.VRT_API_KEY }}
    project: shop
    test: checkout
    file: artifacts/checkout.png
    viewport: 1920x1080
    browser: Chromium
    environment: staging
    run-key: ${{ github.run_id }}-${{ github.run_attempt }}
    commit: ${{ github.sha }}
    finish-run: "true"
```

The inputs, the manifest mode (`manifest:` with one run for many captures) and the
outputs are documented in [`action.yml`](../action.yml).

**Pin the commit SHA.** The action runs `bash` inside your job with your API key
in its environment; a branch or tag reference means the code that runs can change
without a change on your side. The SHA is the same one the release was built from
(the image label `org.opencontainers.image.revision` names it), so a pinned action
and a pinned image describe the same commit.
