-- Migration: Wrap auth.uid()/auth.role() in (select ...) inside blog RLS policies
-- so Postgres evaluates them once per query instead of once per row.
-- Created: 2026-05-07 19:00:00 UTC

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
