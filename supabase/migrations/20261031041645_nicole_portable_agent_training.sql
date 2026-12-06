-- Pacotes de treinamento reutilizáveis. Nenhuma conversa/lead ou credencial é armazenada aqui.
CREATE TABLE IF NOT EXISTS public.agent_training_profiles (
  slug text PRIMARY KEY CHECK (slug ~ '^[a-z][a-z0-9_-]{1,63}$'),
  title text NOT NULL CHECK (length(trim(title)) > 0),
  active_version integer CHECK (active_version IS NULL OR active_version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.agent_training_versions (
  profile_slug text NOT NULL REFERENCES public.agent_training_profiles(slug) ON DELETE RESTRICT,
  version integer NOT NULL CHECK (version >= 1),
  package jsonb NOT NULL CHECK (jsonb_typeof(package) = 'object'),
  source_commit text NOT NULL CHECK (source_commit ~ '^[0-9a-f]{40}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_slug, version)
);
CREATE TABLE IF NOT EXISTS public.agent_training_assets (
  profile_slug text NOT NULL,
  version integer NOT NULL,
  asset_path text NOT NULL CHECK (length(asset_path) BETWEEN 3 AND 255),
  source_blob_sha text NOT NULL CHECK (source_blob_sha ~ '^[0-9a-f]{40}$'),
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_slug, version, asset_path),
  FOREIGN KEY (profile_slug, version) REFERENCES public.agent_training_versions(profile_slug, version) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS public.agent_training_bindings (
  agent_key text PRIMARY KEY CHECK (agent_key ~ '^[a-z][a-z0-9_-]{1,79}$'),
  profile_slug text NOT NULL REFERENCES public.agent_training_profiles(slug) ON DELETE RESTRICT,
  display_name_override text,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_training_bindings_profile_idx ON public.agent_training_bindings(profile_slug);
ALTER TABLE public.agent_training_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_training_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_training_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_training_bindings ENABLE ROW LEVEL SECURITY;
-- Pacotes, prompts e instruções de negócio não podem ser lidos por clientes.
REVOKE ALL ON TABLE public.agent_training_profiles, public.agent_training_versions, public.agent_training_assets, public.agent_training_bindings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.agent_training_profiles TO service_role;
GRANT SELECT, INSERT ON TABLE public.agent_training_versions, public.agent_training_assets TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.agent_training_bindings TO service_role;
COMMENT ON TABLE public.agent_training_profiles IS 'Perfil de treinamento privado, versionado e reutilizável entre provedores de IA.';
COMMENT ON TABLE public.agent_training_versions IS 'Pacote de treinamento portável JSONB, imutável, sem dados dos clientes.';
COMMENT ON TABLE public.agent_training_assets IS 'Instantâneo integral de fontes de treinamento em cada versão.';
COMMENT ON TABLE public.agent_training_bindings IS 'Conexão entre identificadores de agentes e o mesmo perfil de treinamento.';
