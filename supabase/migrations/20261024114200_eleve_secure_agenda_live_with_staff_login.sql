CREATE OR REPLACE FUNCTION public.get_public_meeting_agenda(_code text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 SELECT jsonb_build_object(
  'title',a.title,'meeting_date',a.meeting_date,'meeting_time',a.meeting_time,
  'location',a.location,
  'items',coalesce(
   (SELECT jsonb_agg(jsonb_build_object('id',i.id,'content',i.content,'done',i.done)
      ORDER BY i.position,i.created_at)
    FROM public.meeting_agenda_items i WHERE i.agenda_id=a.id
   ),'[]'::jsonb)
 )
 FROM public.meeting_agendas a
 WHERE public.has_page_access('institutional',false)
   AND char_length(coalesce(_code,'')) BETWEEN 8 AND 40
   AND a.share_code=_code LIMIT 1;
$$;
CREATE OR REPLACE FUNCTION public.toggle_public_meeting_agenda_item(_code text,_item_id uuid,_done boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 IF NOT public.has_page_access('institutional',true)
    OR char_length(coalesce(_code,'')) NOT BETWEEN 8 AND 40 THEN RETURN false; END IF;
 UPDATE public.meeting_agenda_items i
 SET done=coalesce(_done,false)
 FROM public.meeting_agendas a
 WHERE i.id=_item_id AND a.id=i.agenda_id AND a.share_code=_code;
 RETURN FOUND;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.get_public_meeting_agenda(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.get_public_meeting_agenda(text) FROM PUBLIC,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.toggle_public_meeting_agenda_item(text,uuid,boolean)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.toggle_public_meeting_agenda_item(text,uuid,boolean) FROM PUBLIC,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.get_public_meeting_agenda(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_public_meeting_agenda(text) TO authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.toggle_public_meeting_agenda_item(text,uuid,boolean)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.toggle_public_meeting_agenda_item(text,uuid,boolean) TO authenticated'; END IF; END $g$;
