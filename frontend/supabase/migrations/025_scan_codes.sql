begin;
-- Preserve the audited 021 write path and its grants. Tag only explicit scan
-- validation errors, not errors propagated by triggers or nested functions.
do $migration$
declare
  definition text := pg_get_functiondef('public.record_scan(text,text,text,text,uuid,integer,integer,text,text)'::regprocedure);
begin
  if position('AT401' in definition)>0 then return; end if;
  if position('raise exception ''Future capture time'';' in definition)=0 then
    raise exception 'Expected migration 021. Check the installed record_scan definition.';
  end if;
  definition := replace(definition, 'raise exception ''Future capture time'';',
    'raise exception ''Future capture time'' using errcode = ''AT501'';');
  definition := regexp_replace(definition, $rx$(raise exception '[^']+');$rx$, $replacement$\1 using errcode = 'AT401';$replacement$, 'g');
  execute definition;
end $migration$;
commit;
