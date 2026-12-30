-- Enable Row Level Security on all application tables.
-- Direct Supabase API access (anon/authenticated) is denied by default.
-- The Edge Function connects as the database owner and is not affected.

DO $$
DECLARE
  table_name text;
BEGIN
  FOR table_name IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename <> 'schema_migrations'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS "no_direct_access" ON public.%I', table_name);
    EXECUTE format(
      'CREATE POLICY "no_direct_access" ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
      table_name
    );
  END LOOP;
END $$;
