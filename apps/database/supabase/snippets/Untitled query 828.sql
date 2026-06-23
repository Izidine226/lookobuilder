select count(*) as series_count from public.series;
select count(*) as scenes_count from public.scenes;
select id, title, owner_id, created_at
from public.series
order by created_at desc
limit 20;