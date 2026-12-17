-- Zizu does not work on Sundays (day 0). Later changes are made in the admin.
UPDATE settings
SET value = (
  SELECT jsonb_agg(CASE WHEN (h->>'day')::int = 0 THEN h || '{"closed": true}'::jsonb ELSE h END ORDER BY ord)
  FROM jsonb_array_elements(value) WITH ORDINALITY AS t(h, ord)
)
WHERE key = 'hours' AND jsonb_typeof(value) = 'array';
