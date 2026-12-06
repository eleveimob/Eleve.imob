-- Gravações das reuniões: áudio contínuo salvo em partes, trechos transcritos pela IA e análise estruturada da pauta.
CREATE TABLE IF NOT EXISTS public.meeting_recordings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agenda_id uuid NOT NULL REFERENCES public.meeting_agendas(id) ON DELETE CASCADE,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  status text NOT NULL DEFAULT 'recording' CHECK (status IN ('recording', 'processing', 'ready', 'failed')),
  mime_type text,
  duration_seconds integer NOT NULL DEFAULT 0,
  speakers jsonb NOT NULL DEFAULT '{}'::jsonb,
  live_text text NOT NULL DEFAULT '',
  analysis jsonb,
  analysis_error text,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.meeting_recording_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recording_id uuid NOT NULL REFERENCES public.meeting_recordings(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('audio', 'segment')),
  idx integer NOT NULL,
  path text NOT NULL,
  bytes integer NOT NULL DEFAULT 0,
  start_seconds integer NOT NULL DEFAULT 0,
  duration_seconds integer NOT NULL DEFAULT 0,
  transcript jsonb,
  transcript_status text NOT NULL DEFAULT 'pending' CHECK (transcript_status IN ('pending', 'done', 'failed', 'skipped')),
  transcript_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (recording_id, kind, idx)
);

CREATE INDEX IF NOT EXISTS meeting_recordings_agenda_idx ON public.meeting_recordings (agenda_id, started_at DESC);
CREATE INDEX IF NOT EXISTS meeting_recording_files_rec_idx ON public.meeting_recording_files (recording_id, kind, idx);

DROP TRIGGER IF EXISTS meeting_recordings_touch ON public.meeting_recordings;
CREATE TRIGGER meeting_recordings_touch BEFORE UPDATE ON public.meeting_recordings
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.meeting_recordings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meeting_recording_files ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meeting_recordings, public.meeting_recording_files FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.meeting_recordings, public.meeting_recording_files TO authenticated;
GRANT ALL ON public.meeting_recordings, public.meeting_recording_files TO service_role;

DROP POLICY IF EXISTS "recordings manager all" ON public.meeting_recordings;
CREATE POLICY "recordings manager all" ON public.meeting_recordings FOR ALL TO authenticated
USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "recording files manager all" ON public.meeting_recording_files;
CREATE POLICY "recording files manager all" ON public.meeting_recording_files FOR ALL TO authenticated
USING (public.is_admin()) WITH CHECK (public.is_admin());

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('meeting-audio', 'meeting-audio', false, 524288000)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit;

DROP POLICY IF EXISTS "meeting audio manager read" ON storage.objects;
CREATE POLICY "meeting audio manager read" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'meeting-audio' AND public.is_admin());
DROP POLICY IF EXISTS "meeting audio manager insert" ON storage.objects;
CREATE POLICY "meeting audio manager insert" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'meeting-audio' AND public.is_admin());
DROP POLICY IF EXISTS "meeting audio manager update" ON storage.objects;
CREATE POLICY "meeting audio manager update" ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'meeting-audio' AND public.is_admin()) WITH CHECK (bucket_id = 'meeting-audio' AND public.is_admin());
DROP POLICY IF EXISTS "meeting audio manager delete" ON storage.objects;
CREATE POLICY "meeting audio manager delete" ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'meeting-audio' AND public.is_admin());
