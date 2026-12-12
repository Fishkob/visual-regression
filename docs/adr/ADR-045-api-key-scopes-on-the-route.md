# ADR 045: API-Key Scopes Are Declared on the Route

## Status

Accepted — 2026-10-26; partially supersedes ADR-035.
Amended 2026-11-08: the 2FA routes named among the session-only set were removed
(ADR-074); the rule is unchanged.
Amended 2026-12-12: the allowlist is route metadata, not a path list; `groups`
was removed (ADR-084).

## Context

`AuthenticationGuard` derived an API key's required scope from the request path:
`*/upload` needed `upload`, anything containing `/approval` or `/baseline-restore`
needed `approve`, reads needed `read`, and **every other write fell through to
`admin`**. The table lived in a private method, so two consequences were invisible:

- Renaming or renesting a route silently changed who could call it. Moving an
  admin endpoint under `.../approvals/...` would have downgraded it to `approve`.
- A new write inherited `admin` whether or not that was meant, and nothing could
  notice a route that never made the decision.

The table had also drifted from ADR-035, which says approval paths require
`approve`: `POST .../pdf-approval` contains `-approval`, not `/approval`, so a
PDF approval was **not** callable with an `approve`-scoped key.

## Decision

Every non-public route an API key can reach declares its API-key capability with
`@Scope(...)` (`common/http/api-key-scope.decorator.ts`); the value is a list,
satisfied by any one of the declared scopes. `@Public` routes need none — the
guard never reaches them. A route that declares nothing is **not callable by an
API key at all** (`403`), so the fail-closed answer is visible in a test instead
of a silent `admin` grant. Admin-scoped keys keep bypassing the requirement, and
the project allowlist stays a rule of its own (see below).

Session-only routes declare no `@Scope` at all: the guard rejects the api key
before it ever reads the metadata, so a declaration there would describe a check
that never runs (`common/http/session-only.decorator.ts`). That is why the
annotated set is smaller than the route count — the auth account routes (own
sessions, change-password), key management, users, webhooks, audit, share-link
administration, comments and assignments are session-only and carry no scope.

The scoped routes reproduce the old table exactly, verified route by route and
key-scope combination against the previous implementation, with two deliberate
repairs:

- `POST .../pdf-approval` now requires `approve`, matching ADR-035 and the image
  approval it sits beside (it required `admin` only because the old substring
  matched `-approval` but not `/approval`).
- `POST .../runs/:runKey/approve-all` now requires `approve` too. Approving one
  comparison, every comparison of a test (`.../approvals/all`) and every pending
  comparison of a run are the same authority at three scopes; leaving the widest
  one at `admin` made an approve-scoped CI key unable to finish a run it could
  approve test by test.

The allowlist is now enforced from route metadata instead of a path list: a route
declares whether it names a project, and an allowlisted key is refused on every
route that does not (ADR-061, ADR-082). The cross-project inbox is the canonical
example.

## Alternatives considered

- **Keep the path table and add exceptions.** Rejected: the table is the defect —
  it makes the decision invisible at the route and forces every future endpoint
  to be re-read against a private method.
- **A route-level default per controller.** Rejected: controllers are mixed
  (`runs` reads are `read`, its two writes are `admin`), so a class default would
  have to be overridden anyway.

## Consequences

- A route that forgets `@Scope` fails closed with
  `This endpoint is not available to API keys` instead of quietly accepting the
  widest key. Only the guard unit test pins that rule; nothing walks every
  controller's metadata, so a forgotten decorator is caught only by that route's
  own coverage. A metadata scan over all routes is the missing follow-up.
- Adding a route now requires an explicit decision, at the route, next to
  `@Roles`.
- The guard no longer guesses: `requiredApiKeyScope(request)` and its path
  substrings are gone.
- Swagger surfaces the metadata only as the existing security scheme; the
  per-route scope is not part of the generated client.
