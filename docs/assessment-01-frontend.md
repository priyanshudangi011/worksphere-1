# Assessment 01 — Frontend architecture

Source: WorkSphere Learner Project Scope & Assessment Handbook v1.0, sections 4–6, Assessment 01.

## Run the assessment

Use the [local setup](../README.md) to run the stack on disposable data. For Playwright, use the staging Compose overlay under a dedicated Compose project name and apply the existing migrations to that project's database. Seed the synthetic Platform Admin with [the test fixture](../apps/web/e2e/platform-admin.fixture.sql). Keep the test runner on loopback and use a fresh database separate from the public demo.

```powershell
npm.cmd run lint --workspace=@worksphere/web
npm.cmd exec --workspace=@worksphere/web -- tsc --noEmit
npm.cmd run test --workspace=@worksphere/web
npm.cmd run build --workspace=@worksphere/web
$env:WORKSPHERE_E2E_WEB_URL = 'http://localhost:53100' # Set this to the disposable stack's actual port.
$env:WORKSPHERE_TEST_USE_CHROME = '1' # Optional when installed Chrome is preferred.
npm.cmd run test:e2e --workspace=@worksphere/web -- --reporter=list,html
```

## Design and verification

| Handbook requirement | Implementation and verification |
|---|---|
| Responsive Next.js App Router and deliberate component boundaries | [Root layout](../apps/web/src/app/layout.tsx) and the [server dashboard route](../apps/web/src/app/dashboard/%5Brole%5D/page.tsx) own layout, route validation, and the Suspense boundary. The [client shell](../apps/web/src/components/DashboardShell.tsx) handles session-dependent UI, browser interactions, and live updates. |
| Role-specific protected layouts | The shared shell and [role guard](../apps/web/src/components/RoleGuard.tsx) select the appropriate dashboard for Platform Admin, Organization Owner, Project Manager, Team Member, and Auditor. Express enforces access and tenant scope. [Browser journeys](../apps/web/e2e/assessment-journeys.e2e.ts) cover role navigation, responsive widths, workspace switching, and authorized workflows. |
| Reusable forms, validation, and safe failures | [FormField](../apps/web/src/components/FormField.tsx) associates labels and errors with inputs. [Auth schema tests](../apps/web/src/lib/auth-form.test.ts) exercise valid and invalid values. The [native submission test](../apps/web/e2e/login-fallback.e2e.ts) verifies that sign-in credentials stay out of the URL before JavaScript attaches the form handler. |
| Accessible navigation and feedback | [Sidebar tests](../apps/web/src/components/RoleSidebar.test.tsx) and browser journeys exercise keyboard navigation and focus restoration. The role guard shows session progress and errors. Dashboard tests cover empty and failure states alongside successful workflows. |
| Backend-enforced business behavior and safe, demonstrable data | The browser journeys drive the live local API and PostgreSQL with synthetic accounts and exercise membership changes, invitations, task assignments, and tenant switching. Component fixtures are test-only. |

## Verified results — December 15, 2026

- Frontend ESLint, TypeScript, and the optimized Next.js build passed.
- Vitest passed 37 tests in 12 files. Playwright passed 16 journeys, including the native submission regression, on a dedicated Docker project with disposable PostgreSQL and Redis.
- Playwright captured the Owner dashboard at desktop, tablet, and mobile widths and representative dashboard screenshots for the other four roles.
- The existing [public synthetic demo](https://cosmetics-dad-excusable.ngrok-free.dev/login) passed Chrome sign-in and dashboard smoke checks for all five roles. Anonymous dashboard navigation redirected to sign-in. Missing and invalid API credentials were rejected. The native form change was verified separately in the new local build.

## Learner review

Demonstrate the five role layouts, switch organizations as the Owner, show the Auditor's read-only view, and navigate the mobile sidebar by keyboard. Explain the App Router server/client boundary, schema validation, and why Express enforces permissions independently of the frontend guard. Be ready to make a small requested change during review.
