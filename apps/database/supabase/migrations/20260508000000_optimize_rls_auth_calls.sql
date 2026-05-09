-- Migration: Wrap auth.uid()/auth.role() in (select ...) inside every public.*
-- RLS policy that still calls them per-row. Postgres can then evaluate the
-- auth function once per query (initPlan) instead of once per row.
-- Also normalises the content_blog_posts policies (previous attempt
-- accidentally double-wrapped them).
-- Created: 2026-05-07 20:00:00 UTC

-- ============================================================
-- private_items
-- ============================================================
DROP POLICY IF EXISTS insert_auth_policy ON public.private_items;
CREATE POLICY insert_auth_policy ON public.private_items
  FOR INSERT WITH CHECK ((select auth.uid()) IS NOT NULL);

DROP POLICY IF EXISTS update_own_policy ON public.private_items;
CREATE POLICY update_own_policy ON public.private_items
  FOR UPDATE
  USING ((select auth.uid()) = owner_id)
  WITH CHECK ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS delete_own_policy ON public.private_items;
CREATE POLICY delete_own_policy ON public.private_items
  FOR DELETE USING ((select auth.uid()) = owner_id);

-- ============================================================
-- Storyboards: series, locations, characters, props, scenes, shots,
-- shot_characters, shot_props, shot_variants
-- ============================================================
DO $$
DECLARE
  t text;
  full_tables text[] := ARRAY[
    'series','locations','characters','props','scenes','shots','shot_variants'
  ];
  m2m_tables text[] := ARRAY['shot_characters','shot_props'];
BEGIN
  FOREACH t IN ARRAY full_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I_select ON public.%I', t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I_insert ON public.%I', t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I_update ON public.%I', t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I_delete ON public.%I', t, t);

    EXECUTE format(
      'CREATE POLICY %I_select ON public.%I FOR SELECT USING ((select auth.uid()) = owner_id)',
      t, t);
    EXECUTE format(
      'CREATE POLICY %I_insert ON public.%I FOR INSERT WITH CHECK ((select auth.uid()) IS NOT NULL)',
      t, t);
    EXECUTE format(
      'CREATE POLICY %I_update ON public.%I FOR UPDATE USING ((select auth.uid()) = owner_id) WITH CHECK ((select auth.uid()) = owner_id)',
      t, t);
    EXECUTE format(
      'CREATE POLICY %I_delete ON public.%I FOR DELETE USING ((select auth.uid()) = owner_id)',
      t, t);
  END LOOP;

  FOREACH t IN ARRAY m2m_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I_select ON public.%I', t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I_insert ON public.%I', t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I_delete ON public.%I', t, t);

    EXECUTE format(
      'CREATE POLICY %I_select ON public.%I FOR SELECT USING ((select auth.uid()) = owner_id)',
      t, t);
    EXECUTE format(
      'CREATE POLICY %I_insert ON public.%I FOR INSERT WITH CHECK ((select auth.uid()) IS NOT NULL)',
      t, t);
    EXECUTE format(
      'CREATE POLICY %I_delete ON public.%I FOR DELETE USING ((select auth.uid()) = owner_id)',
      t, t);
  END LOOP;
END $$;

-- ============================================================
-- episodes (same shape as the storyboard tables)
-- ============================================================
DROP POLICY IF EXISTS episodes_select ON public.episodes;
DROP POLICY IF EXISTS episodes_insert ON public.episodes;
DROP POLICY IF EXISTS episodes_update ON public.episodes;
DROP POLICY IF EXISTS episodes_delete ON public.episodes;

CREATE POLICY episodes_select ON public.episodes
  FOR SELECT USING ((select auth.uid()) = owner_id);
CREATE POLICY episodes_insert ON public.episodes
  FOR INSERT WITH CHECK ((select auth.uid()) IS NOT NULL);
CREATE POLICY episodes_update ON public.episodes
  FOR UPDATE
  USING ((select auth.uid()) = owner_id)
  WITH CHECK ((select auth.uid()) = owner_id);
CREATE POLICY episodes_delete ON public.episodes
  FOR DELETE USING ((select auth.uid()) = owner_id);

-- ============================================================
-- prompt_builder: prompt_assets, prompt_characters, prompt_scenes
-- ============================================================
DO $$
DECLARE
  t text;
  prompt_tables text[] := ARRAY['prompt_assets','prompt_characters','prompt_scenes'];
BEGIN
  FOREACH t IN ARRAY prompt_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I_select ON public.%I', t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I_insert ON public.%I', t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I_update ON public.%I', t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I_delete ON public.%I', t, t);

    EXECUTE format(
      'CREATE POLICY %I_select ON public.%I FOR SELECT USING ((select auth.uid()) = owner_id)',
      t, t);
    EXECUTE format(
      'CREATE POLICY %I_insert ON public.%I FOR INSERT WITH CHECK ((select auth.uid()) IS NOT NULL)',
      t, t);
    EXECUTE format(
      'CREATE POLICY %I_update ON public.%I FOR UPDATE USING ((select auth.uid()) = owner_id) WITH CHECK ((select auth.uid()) = owner_id)',
      t, t);
    EXECUTE format(
      'CREATE POLICY %I_delete ON public.%I FOR DELETE USING ((select auth.uid()) = owner_id)',
      t, t);
  END LOOP;
END $$;

-- ============================================================
-- content_blog_posts (re-issue cleanly to undo prior double-wrap)
-- ============================================================
DROP POLICY IF EXISTS content_blog_posts_select_policy ON public.content_blog_posts;
DROP POLICY IF EXISTS content_blog_posts_insert_policy ON public.content_blog_posts;
DROP POLICY IF EXISTS content_blog_posts_update_policy ON public.content_blog_posts;
DROP POLICY IF EXISTS content_blog_posts_delete_policy ON public.content_blog_posts;

CREATE POLICY content_blog_posts_select_policy
  ON public.content_blog_posts
  FOR SELECT
  USING (
    is_published
    OR (select auth.uid()) = author_id
    OR (select auth.role()) = 'service_role'
  );

CREATE POLICY content_blog_posts_insert_policy
  ON public.content_blog_posts
  FOR INSERT
  WITH CHECK (
    (select auth.uid()) = author_id
    OR (select auth.role()) = 'service_role'
  );

CREATE POLICY content_blog_posts_update_policy
  ON public.content_blog_posts
  FOR UPDATE
  USING (
    (select auth.uid()) = author_id
    OR (select auth.role()) = 'service_role'
  )
  WITH CHECK (
    (select auth.uid()) = author_id
    OR (select auth.role()) = 'service_role'
  );

CREATE POLICY content_blog_posts_delete_policy
  ON public.content_blog_posts
  FOR DELETE
  USING (
    (select auth.uid()) = author_id
    OR (select auth.role()) = 'service_role'
  );

-- ============================================================
-- content_blog_post_comments (re-issue cleanly)
-- ============================================================
DROP POLICY IF EXISTS content_blog_post_comments_insert_policy ON public.content_blog_post_comments;
DROP POLICY IF EXISTS content_blog_post_comments_update_policy ON public.content_blog_post_comments;
DROP POLICY IF EXISTS content_blog_post_comments_delete_policy ON public.content_blog_post_comments;

CREATE POLICY content_blog_post_comments_insert_policy
  ON public.content_blog_post_comments
  FOR INSERT
  WITH CHECK ((select auth.uid()) = author_id);

CREATE POLICY content_blog_post_comments_update_policy
  ON public.content_blog_post_comments
  FOR UPDATE
  USING ((select auth.uid()) = author_id)
  WITH CHECK ((select auth.uid()) = author_id);

CREATE POLICY content_blog_post_comments_delete_policy
  ON public.content_blog_post_comments
  FOR DELETE
  USING ((select auth.uid()) = author_id);
