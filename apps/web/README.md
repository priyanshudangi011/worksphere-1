# WorkSphere web app

This Next.js App Router workspace provides the WorkSphere dashboard preview.

From the monorepo root:

```powershell
npm run dev --workspace=@worksphere/web
```

The dashboard is served at `http://localhost:3000`. Sign-in and registration use the API's HttpOnly session cookie, and first-time users can create an organization during onboarding. Dashboard panels still contain sample metrics and are not yet live API-backed. See the root [README](../../README.md) for environment setup and workspace commands.
