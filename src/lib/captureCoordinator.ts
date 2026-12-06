export type CaptureCoordinatorCandidate = {
  id: string;
  name: string;
};

export type CaptureCoordinatorReference = {
  coordinator_broker_id?: string | null;
  coordinator_name_snapshot?: string | null;
};

/**
 * O nome é apenas uma projeção para leitura. A identidade persistida da
 * coordenação é sempre `coordinator_broker_id`, validada no banco.
 */
export function captureCoordinatorName(
  capture: CaptureCoordinatorReference,
  candidates: readonly CaptureCoordinatorCandidate[] = [],
) {
  if (!capture.coordinator_broker_id && !capture.coordinator_name_snapshot) return null;

  return (
    candidates.find((candidate) => candidate.id === capture.coordinator_broker_id)?.name ??
    capture.coordinator_name_snapshot ??
    "Conta indisponível"
  );
}

export function searchCaptureCoordinatorCandidates(
  candidates: readonly CaptureCoordinatorCandidate[],
  query: string,
) {
  const normalizedQuery = query
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .trim();

  if (!normalizedQuery) return [...candidates];

  return candidates.filter((candidate) =>
    candidate.name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("pt-BR")
      .includes(normalizedQuery),
  );
}
