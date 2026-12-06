// Quem pode usar a página de Certidões (pedido do gestor em 04/12/2026): Arthur, Bruno e Mario.
// Por id da conta, para não guardar e-mails no código. Para incluir ou tirar alguém, edite esta lista e publique.
export const CERTIFICATE_USER_IDS: readonly string[] = [
  "c425d997-784a-4586-8eac-57d237ef7052", // Arthur
  "34197ed4-2b83-49fb-9e31-88bee1e6e6ad", // Bruno
  "662cfeaf-7ff6-43c0-bd1f-45cd58b017e8", // Mario
];

export const canUseCertificates = (userId: string | null | undefined) => CERTIFICATE_USER_IDS.includes(userId ?? "");
