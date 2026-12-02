BEGIN;
SET LOCAL statement_timeout = '30s';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.jobs
    WHERE id = -8150001 AND dedupe_key = 'migration-upgrade-fixture'
      AND title = 'Synthetic Upgrade Vacancy' AND url = 'https://example.invalid/upgrade-fixture'
  ) THEN
    RAISE EXCEPTION 'Upgrade fixture vacancy is missing or changed';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM (VALUES
      ('a8150000-0000-4000-8000-000000000001'::uuid, 'upgrade-a@example.invalid', 'Upgrade Fixture A', 'applied'),
      ('a8150000-0000-4000-8000-000000000002'::uuid, 'upgrade-b@example.invalid', 'Upgrade Fixture B', 'interviewing')
    ) AS expected(user_id, email, name, job_status)
    WHERE NOT EXISTS (
      SELECT 1
      FROM auth.users AS identity
      JOIN public.authorized_users AS member ON member.user_id = identity.id AND member.email = expected.email
      JOIN public.user_profiles AS profile ON profile.user_id = identity.id
      JOIN public.user_job_statuses AS tracking ON tracking.user_id = identity.id AND tracking.job_id = -8150001
      WHERE identity.id = expected.user_id AND identity.email = expected.email AND member.status = 'accepted'
        AND member.role = 'member' AND profile.name = expected.name AND tracking.status::text = expected.job_status
    )
  ) OR (SELECT count(*) FROM public.user_job_statuses WHERE job_id = -8150001) <> 2 THEN
    RAISE EXCEPTION 'Upgrade fixture identities, ownership, or tracking statuses changed';
  END IF;
END $$;

ROLLBACK;
