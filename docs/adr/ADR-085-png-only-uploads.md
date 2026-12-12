# ADR 085: Uploads Are PNG-Only

## Status

Accepted — 2026-12-12. Supersedes the JPEG/WebP intake half of
[ADR-032](./ADR-032-image-formats.md); the per-test image size policy
(`FAIL`/`PAD`/`CROP`/`RESIZE`) and the `sharp` dependency behind it stand.

Enforced by: `FileValidationPipe` (the MIME gate), `UploadIntake`'s
`assertKindMatchesMime`, and the tests
`backend/test/unit/common/filters/file-validation.pipe.spec.ts` and
`backend/test/e2e/visualTest/image-formats.e2e-spec.ts`.

## Context

ADR-032 accepted JPEG and WebP at the edge and normalized them to PNG before
hashing and storing. That solved the immediate problem — teams capturing lossy
formats could upload — but it made the capture format non-canonical:

- JPEG is lossy and not deterministic across encodes. Quality, chroma
  subsampling (4:2:0 vs 4:4:4) and the encoder version change the decoded
  pixels. Converting to PNG preserves those pixels exactly; it does not undo
  the compression.
- A recompressed capture of an unchanged UI therefore compares as a different
  capture: the normalized PNG differs, the content hash differs, and the diff
  can exceed the threshold even though nothing moved. That is review noise the
  platform cannot distinguish from a real change.
- The stored PNG is usually much larger than the source JPEG (a 150 KB JPEG can
  become 1–2 MB), and the storage quota charges the stored bytes. The intake
  also pays a full-size decode and re-encode on every upload.
- The hash is over the stored bytes, not the decoded pixels: a JPEG and a PNG of
  the same pixels never dedupe, and two PNGs that differ only in compression do
  not either. That is acceptable for a byte-identity fast path, but it means the
  normalization step did not buy the dedupe it appears to.

The capture tools the platform targets produce PNG natively: Playwright's
`screenshot()` returns PNG, browsers capture PNG, and the official client
(`@fishkob/vrt`) sends PNG. The PDF side is unaffected: PDFs are their own
`testKind` and are compared by the sidecar.

## Decision

Image uploads accept **PNG only**.

- `FileValidationPipe` allows `image/png` and `application/pdf`; an
  `image/jpeg` or `image/webp` part is rejected with `400` before the buffer
  reaches the intake, naming the allowed types.
- `UploadIntake.assertKindMatchesMime` accepts `image/png` for the image kind;
  the normalization branch and `ImageNormalizer` are removed.
- `sharp` stays. The comparison engine uses it for the size policy
  (`PAD`/`CROP`/`RESIZE`); the upload pipe and the engine still enforce
  `MAX_IMAGE_PIXELS`.
- Stored artifacts are unchanged: every baseline and diff is already a PNG
  object, so existing tests and baselines need no migration.
- The docs and the GitHub Action say PNG; the client SDK keeps uploading
  `image/png` for page captures and buffers.

## Alternatives considered

- **Keep JPEG/WebP intake (ADR-032).** Rejected: a lossy capture format makes
  recompression look like a visual change, grows stored evidence, and adds a
  decode/encode step for a format the supported capture tools do not produce.
- **Accept PNG only but keep `ImageNormalizer` for future formats.** Rejected:
  dead code with a native decode path, and an unused branch is where a future
  format gets added without a decision.
- **Convert JPEG to PNG on the client.** Rejected for the same reason as
  ADR-032: the API is the trust boundary, and a CI client should not need an
  image library.
- **Hash decoded pixels instead of the stored bytes.** Rejected for now: it
  would dedupe re-encodings, but it forces a full decode of every PNG upload
  where the PNG fast path currently reads only the header. If recompression
  ever becomes a supported workflow, that is the mechanism to revisit.

## Consequences

- A pipeline that uploaded JPEG/WebP starts failing with `400 Invalid mime
type`. The fix is on the capture side: emit PNG.
- Playwright, browsers and `@fishkob/vrt` already capture PNG, so the supported
  path does not change. PDF uploads are unaffected.
- The stored evidence is the captured PNG byte-for-byte; there is no
  normalization step and no lossy-converted artifact.
- No new storage format, no EXIF-orientation caveat: nothing re-encodes the
  capture.
- `ImageNormalizer` and its unit spec are gone; `sharp` remains for the size
  policy, so the native-binary platform matrix does not shrink.
