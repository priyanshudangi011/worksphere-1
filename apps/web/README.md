# WorkSphere web app

This Next.js App Router workspace provides the WorkSphere dashboard.

From the monorepo root:

```powershell
npm run dev --workspace=@worksphere/web
```

The dashboard is served at `http://localhost:3000`. Sign-in and registration use the API's HttpOnly session cookie, and first-time users can create an organization during onboarding. Project, task, milestone, invitation, team, workflow, notification, audit, analytics, and platform queue data is loaded from the API; supported changes are persisted through API requests. Organization owners can remove non-owner members, which also removes their project/team access and unassigns their tasks. Team members can review their assigned tasks by due date for the selected project. See the root [README](../../README.md) for environment setup and workspace commands.
