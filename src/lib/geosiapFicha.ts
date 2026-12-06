// Do resultado da consulta ao GeoSIAP para a ficha do imóvel: o que a ficha guarda (nome do proprietário, matrícula, valores
// venais e área). CPF, telefone e e-mail do proprietário NÃO entram: continuam só na tela.
import type { ResultadoGeoSiapOk } from "@/lib/geosiap";

export type FichaValues = { owner: string | null; matricula: string | null; venal: number | null; itbi: number | null; area: number | null };

/** Campos da ficha (active_capture_prospects) que a consulta pode preencher. */
export type FichaPatch = { owner_name?: string; matricula?: string; venal_value?: number; itbi_value?: number; property_area_m2?: number };

/** "250,00m²" → 250. Devolve null se não houver número. */
export function parseAreaM2(text: string | undefined): number | null {
  const match = text?.match(/\d[\d.]*(?:,\d+)?/);
  if (!match) return null;
  const value = Number(match[0].replace(/\./g, "").replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

/** Valor venal para IPTU → "valor venal" da ficha; valor venal para ITBI → "ITBI"; área do terreno → área. */
export function fichaValuesFromResult(result: ResultadoGeoSiapOk): FichaValues {
  const found = result.certidao.destaque;
  return {
    owner: found.proprietario?.trim() || null,
    matricula: found.matricula?.trim() || null,
    venal: found.valorVenalIptu,
    itbi: found.valorVenalItbi,
    area: parseAreaM2(found.areaTerreno),
  };
}

const isEmpty = (value: unknown) => value === null || value === undefined || value === "";

/** Só o que a ficha ainda não tem: nada que o corretor já preencheu ou conferiu é sobrescrito. */
export function missingFichaPatch(
  current: { owner_name?: string | null; matricula?: string | null; venal_value?: number | string | null; itbi_value?: number | string | null; property_area_m2?: number | string | null },
  found: FichaValues,
): FichaPatch {
  const patch: FichaPatch = {};
  if (isEmpty(current.owner_name) && found.owner) patch.owner_name = found.owner;
  if (isEmpty(current.matricula) && found.matricula) patch.matricula = found.matricula;
  if (isEmpty(current.venal_value) && found.venal !== null) patch.venal_value = found.venal;
  if (isEmpty(current.itbi_value) && found.itbi !== null) patch.itbi_value = found.itbi;
  if (isEmpty(current.property_area_m2) && found.area !== null) patch.property_area_m2 = found.area;
  return patch;
}
