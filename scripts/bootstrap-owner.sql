-- Run only after the first owner account has been created in Neon Auth.
-- Replace the email below with the exact email address used for that account.
-- In Neon Console -> Auth -> Users, first mark that account as an Auth administrator.
INSERT INTO public.app_user_access (user_id, role, lead_access, career_access, active)
SELECT id::text, 'owner', 'manage', 'manage', true
FROM neon_auth."user"
WHERE lower(email) = lower('OWNER_EMAIL_HERE')
ON CONFLICT (user_id) DO UPDATE
SET role = 'owner',
    lead_access = 'manage',
    career_access = 'manage',
    active = true,
    updated_at = now();

-- Verify exactly one matching application owner:
SELECT u.id, u.email, u.role AS neon_auth_role,
       a.role AS app_role, a.lead_access, a.career_access, a.active
FROM neon_auth."user" u
JOIN public.app_user_access a ON a.user_id = u.id::text
WHERE lower(u.email) = lower('OWNER_EMAIL_HERE');
