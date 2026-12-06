// ARQUIVO GERADO por scripts/sync-proposal-shared.mjs a partir de src/. Não edite à mão: edite o original e rode o script.
// Rótulos do comprovante da proposta enviada por link. Arquivo leve (sem jsPDF) para a página /verificar e o PDF compartilharem.
export type ProposalLinkSignatureKind = "draw" | "type" | "image";

export const PROPOSAL_AUTH_METHOD_LABEL: Record<string, string> = {
  codigo_de_acesso: "Link individual + código de acesso de 6 dígitos (entregue pelo corretor)",
  "codigo_de_acesso+cpf": "Link individual + código de acesso de 6 dígitos (entregue pelo corretor) + CPF conferido",
};
export const PROPOSAL_SIGNATURE_KIND_LABEL: Record<ProposalLinkSignatureKind, string> = { draw: "desenhada na tela", type: "digitada", image: "imagem enviada" };

