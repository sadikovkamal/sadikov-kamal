-- One hash over the content of every table, computed inside the database,
-- so the daily backup can tell "nothing changed" without downloading it
-- all (a full dump counts against Neon's monthly transfer quota).
-- Used by .github/workflows/db-backup.yml.
--
-- Left out: rows that change on every login or request and that nobody
-- would restore (sessions, login attempts, rate limits).
SELECT md5(string_agg(name || ':' || hash, ',' ORDER BY name))
FROM (
  SELECT
    format('%I.%I', schemaname, tablename) AS name,
    (xpath('/row/h/text()', query_to_xml(
      format('SELECT md5(coalesce(string_agg(r, '''' ORDER BY r), '''')) AS h FROM (SELECT md5(t::text) AS r FROM %I.%I t) x',
             schemaname, tablename),
      false, true, '')))[1]::text AS hash
  FROM pg_tables
  WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
    AND tablename NOT IN ('sessions', 'login_attempts', 'rate_limits')
) tables;
