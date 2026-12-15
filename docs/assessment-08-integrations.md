# Assessment 08 — Third-party integrations

The WorkSphere Assessment Handbook v1.0 requires an email provider, object storage, and a calendar or webhook integration. WorkSphere exports iCalendar files. It has no inbound provider webhook consumer and no paid subscription plans, so webhook signature verification, inbound event deduplication, and payment sandbox tests are outside the implemented integration paths.

## Invitation email

Configure `RESEND_API_KEY`, `EMAIL_FROM`, and `WEB_ORIGIN` in a private, disposable setup. Use an authorized Resend test key, a permitted sender, and a provider test address. Keep provider debug logging disabled. Do not commit the key or send real user information in a test.

The organization owner creates or resends an invitation. The database transaction commits before the provider call. Each email attempt has a 2.5-second timeout. Transport failures, HTTP 5xx, and Resend's concurrent-idempotency response permit one retry after a short delay. The retries share a key derived from the invitation token. An explicit resend rotates the token and uses a new key. Resend retains the key for 24 hours. [Resend idempotency documentation](https://resend.com/changelog/idempotency-keys)

`emailDelivery: "sent"` means Resend accepted the message. Check the provider's test activity to establish delivery. If delivery is unavailable, the saved invitation and authorized copy-link workflow remain available. An owner can resend after the existing 60-second cooldown. There is no background email replay after a process exit.

## Private attachment storage

Use a disposable private bucket and scoped object permissions. Set `STORAGE_DRIVER=s3`, `AWS_REGION`, `S3_BUCKET`, and an isolated `S3_PREFIX`. Use the AWS SDK credential chain or scoped sandbox environment credentials. Set `AWS_ENDPOINT_URL_S3` to the approved HTTPS S3-compatible endpoint if needed. For Cloudflare R2, use region `auto`, keep public access disabled, and verify remaining free quota before a live test. [R2 S3 setup](https://developers.cloudflare.com/r2/get-started/s3/) · [R2 pricing](https://developers.cloudflare.com/r2/pricing/)

The SDK allows up to three attempts per operation. Each request has an abort deadline, and downloads share that deadline across headers and body. A conditional write prevents replacement. Repeating the same bytes succeeds, while a different payload for the same key returns a conflict. Attachment access through the application retains the existing tenant and resource checks.

For a live verification, upload a synthetic attachment, download and compare its bytes, reject unauthorized application access, retry the upload, remove the synthetic attachment, and verify the object is gone. Record results without account data, signed URLs, or credentials.

## Calendar

In the Team Member dashboard, export the calendar for assigned tasks with due dates. Import the file into an iCalendar-compatible client and verify the title, UTC event time, and stable event identifier. A previously recorded local import used the independent Python `icalendar` parser. [Verification report](assessment-verification.md)

## Local verification

```powershell
npm.cmd run lint --workspace=@worksphere/api
npm.cmd exec --workspace=@worksphere/api -- tsc -p tsconfig.json --noEmit
npm.cmd run test --workspace=@worksphere/api
npm.cmd run test --workspace=@worksphere/web -- task-calendar
npm.cmd run build --workspace=@worksphere/api
node scripts/verify-local-provider-contracts.mjs
```

The provider contract script sends synthetic requests through the actual SDK clients to a loopback HTTP fixture. It tests idempotency headers, bounded email failure, S3 transient retry, conditional writes, stalled-download recovery, and deletion.

On December 15, 2026, API lint, TypeScript, build, and the loopback contract script passed. The API suite passed 129 tests with 19 opt-in database and queue tests skipped. All three calendar unit tests passed. Live Resend delivery and private-bucket acceptance remain blocked because authorized sandbox access was unavailable.
