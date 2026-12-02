-- Synthetic fixture only. It remains committed in the disposable database across migration commands.
DO $$
BEGIN

  INSERT INTO auth.users (id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
  VALUES
    ('a8150000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'upgrade-a@example.invalid',
      '2026-01-01T00:00:00Z', '{}', '{}'),
    ('a8150000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'upgrade-b@example.invalid',
      '2026-01-01T00:00:00Z', '{}', '{}');

  INSERT INTO public.authorized_users (email, user_id, role, status)
  VALUES
    ('upgrade-a@example.invalid', 'a8150000-0000-4000-8000-000000000001', 'member', 'accepted'),
    ('upgrade-b@example.invalid', 'a8150000-0000-4000-8000-000000000002', 'member', 'accepted');

  INSERT INTO public.user_profiles (user_id, name)
  VALUES
    ('a8150000-0000-4000-8000-000000000001', 'Upgrade Fixture A'),
    ('a8150000-0000-4000-8000-000000000002', 'Upgrade Fixture B')
  ON CONFLICT (user_id) DO UPDATE SET name = EXCLUDED.name;

  INSERT INTO public.jobs (id, dedupe_key, title, company, description, url, source)
  VALUES (-8150001, 'migration-upgrade-fixture', 'Synthetic Upgrade Vacancy', 'Fixture Company',
    'Synthetic vacancy fixture', 'https://example.invalid/upgrade-fixture', 'test');

  INSERT INTO public.user_job_statuses (user_id, job_id, status)
  VALUES
    ('a8150000-0000-4000-8000-000000000001', -8150001, 'applied'),
    ('a8150000-0000-4000-8000-000000000002', -8150001, 'interviewing');

END $$;
