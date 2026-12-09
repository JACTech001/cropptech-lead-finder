# Private authentication setup

The application uses Neon Auth email/password authentication and a separate application permission table. Public sign-up is disabled. Authentication and workspace access must both succeed before private APIs are available.

## One-time owner setup

1. Confirm Vercel has the existing Neon integration variables in both Preview and Production: `DATABASE_URL` and `NEON_AUTH_BASE_URL`. Do not copy secret values into source control.
2. In Neon Console, open the project's Auth → Users and create the first account using the owner's chosen email address. Use the console's supported invite/password setup flow.
3. In Auth → Users, mark that account as an Auth administrator.
4. Open the SQL Editor for the same branch/database and run `scripts/bootstrap-owner.sql` after replacing `OWNER_EMAIL_HERE` with that exact account email.
5. Verify the query returns exactly one row with app role `owner`, both workspace permissions set to `manage`, and active = true.
6. Sign in through `/auth.html`. Confirm the dashboard and Manage users control are available.

Do not create a second owner casually. The Owner role is the highest application permission.

## Adding other people

Public sign-up remains disabled. Create/invite each identity through Neon Console → Auth → Users using the supported account provisioning flow. Once the account exists, an Owner or Administrator can open **Manage users**, assign an application role, and set Business Lead Finder and Career Workspace permissions independently.

The application roles are Owner, Administrator, Lead Researcher, Career Manager and Viewer. Only the Owner can assign Owner or Administrator roles. Inactive users are denied access on the next server request.

## Environment variables

- `NEON_AUTH_BASE_URL`: Neon Auth base URL for the same Neon branch used by the app.
- `DATABASE_URL`: pooled PostgreSQL connection string for that same branch/database.

Never expose these values to browser JavaScript or commit them to Git.

## Important implementation boundary

The current repository still has legacy JSON-backed prospect storage and the long-running local Node server. This authentication work protects the existing local-server API and stores career data by authenticated user, but it does not yet complete the Neon prospect-data migration or the Vercel serverless conversion. Do not treat the current branch as production-ready until those tasks and end-to-end auth tests are completed.
