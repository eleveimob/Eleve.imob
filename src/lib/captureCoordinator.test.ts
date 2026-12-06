import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  captureCoordinatorName,
  searchCaptureCoordinatorCandidates,
} from "./captureCoordinator.ts";

const migration = readFileSync(
  new URL(
    "../../supabase/migrations/20261104130000_coordination_ui_alignment.sql",
    import.meta.url,
  ),
  "utf8",
);

const candidates = [
  { id: "ana-id", name: "Ana Clara" },
  { id: "joao-id", name: "João da Silva" },
];

test("coordenação é opcional e preserva o vínculo por ID após recarregar", () => {
  const persisted = { coordinator_broker_id: "ana-id", coordinator_name_snapshot: "Ana Clara" };
  assert.equal(captureCoordinatorName(persisted, candidates), "Ana Clara");
  assert.equal(
    captureCoordinatorName(
      { coordinator_broker_id: null, coordinator_name_snapshot: null },
      candidates,
    ),
    null,
  );
});

test("pesquisa de coordenação ignora acentos e não depende de nome livre", () => {
  assert.deepEqual(
    searchCaptureCoordinatorCandidates(candidates, "joao").map((candidate) => candidate.id),
    ["joao-id"],
  );
  assert.deepEqual(
    searchCaptureCoordinatorCandidates(candidates, "ana").map((candidate) => candidate.id),
    ["ana-id"],
  );
});

test("histórico mantém nome legível caso a conta não esteja mais entre os elegíveis", () => {
  assert.equal(
    captureCoordinatorName(
      { coordinator_broker_id: "conta-removida", coordinator_name_snapshot: "Corretora histórica" },
      candidates,
    ),
    "Corretora histórica",
  );
});

test("a migration de alinhamento só adiciona colunas e guarda o nome no momento da atribuição", () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS coordinator_name_snapshot text/);
  assert.match(migration, /ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS capture_id uuid/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS coordinator_overridden boolean NOT NULL DEFAULT false/);
  assert.match(migration, /CREATE TRIGGER set_sale_coordinator_name_snapshot/);
  assert.match(migration, /SET search_path TO ''/);
  assert.doesNotMatch(migration, /(DROP TABLE|DROP COLUMN|TRUNCATE|DELETE FROM)/i);
});
