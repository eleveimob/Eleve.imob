// Endereços oficiais do portal GeoSIAP de Caraguatatuba. Tudo que a consulta automática acessa fica nesta lista fechada.
/** Texto que o portal usa quando um campo está vazio. */
export const NAO_CONSTA = "Não consta";

export const GEOSIAP_HOST = "caraguatatuba.geosiap.net.br";

const ROOT = `https://${GEOSIAP_HOST}/pmcaraguatatuba/websis/siapegov/arrecadacao/`;

export const GEOSIAP_URLS = {
  bawBase: `${ROOT}baw/`,
  valorVenal: `${ROOT}baw/certidaoValorVenal.php`,
  certidaoDebitos: `${ROOT}baw/certidao.php`,
  ajaxBuscaDebitos: `${ROOT}baw/ajax_busca_imoveis_empresas.php`,
  debitosConsulta: `${ROOT}debitos/debitos_consulta.php`,
  debitosImobiliario: `${ROOT}debitos/debitos_imobiliario.pmcaraguatatuba.php`,
  itbiBase: `${ROOT}itbi/`,
  itbiLogin: `${ROOT}itbi/itbi_login.php`,
  itbiConsulta: `${ROOT}itbi/itbi_form_consulta.php`,
} as const;

/** Só endereços https do próprio portal. Vale para o destino inicial e para cada redirecionamento que o portal devolver. */
export function isGeoSiapUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === GEOSIAP_HOST && url.port === "" && !url.username && !url.password;
  } catch {
    return false;
  }
}
