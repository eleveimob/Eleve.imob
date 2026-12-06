import { Building2, Home, Key, Play } from "lucide-react";
import type { PortalId } from "@/lib/multiPortalSearch";

/** Public logo/favicons published by each agency on its own web site. They
 * remain remote (we do not copy their files into ELEVE) and gracefully fall
 * back to the agency name whenever a source changes its asset URL. */
const LOCAL_LOGO_URLS: Partial<Record<PortalId, string>> = {
  israel: "https://www.israelimoveis.com.br/rails/active_storage/blobs/proxy/eyJfcmFpbHMiOnsiZGF0YSI6Mjc0NzM2OSwicHVyIjoiYmxvYl9pZCJ9fQ==--731d11b42b12fcea1571fe929294d2e595e7c27d/6b631a0e9b1987f80a13edad2557a772.jpeg",
  lider: "https://www.imovellider.com.br/favicon.jpg",
  nc: "https://www.ncimoveis.com/img/logo-topo.png",
  extensao: "https://img.apre.me/MzPMT860LVZLzyvQMzI2ToqPj88DipQlpsWnpifmZgL5Rfk5iWXx6ZlpQAl9CGWbqWZgbmBqmwwA.png",
  prime: "https://primeimobiliarialitoral.com.br/assets/img/favicon.webp",
  piramide: "https://static.arboimoveis.com.br/white-label-assets/3787J_PIRQ/design-sem-nome-31753274681094.png",
  nova_freitas: "https://www.novafreitas.com.br/imo_arq/empresa_logo/logo-icone-imobiliaria.ico",
  sotero: "https://www.soteroandrade.com.br/favicon.png",
  gnv: "https://www.gevimoveis.com.br/favicon.png",
  villa: "https://www.vaimoveis.imb.br/favicon.png",
  century21_praia: "https://www.c21praia.com.br/favicon.png",
  caraguaimoveis: "https://vault.imob.online/resized/u0537/user-files/a3/28/ac/5c/3a/66/63/2e/djzqc7wc45ppwuh4nmqmq1gu-logo-atlantis.png/kxlarge.png",
  thiana: "https://www.thianaimoveis.com.br/assets/favicons/apple-touch-icon.png",
  caetanofraga: "https://fotos2.fra1.cdn.digitaloceanspaces.com/sites/2197/logo.png?v=3",
  invista: "https://www.invistabonsimoveis.com.br/img/logo-topo.png",
  renov9: "https://www.renov9.com.br/imagens/favicon/20211203220012_192x192_8.png",
  imovel_rocha: "https://imovelrocha.com.br/favicon.ico",
  mm_rafael: "https://imagens.tecimob.com.br/media/fb5769a0-d5b7-4e49-9e62-9f23f648c5d0/settings/logo1767717051noht.png",
};

export function PortalLogo({ id }: { id: PortalId }) {
  const localNames: Partial<Record<PortalId, string>> = {
    israel: "Israel", lider: "Líder", nc: "NC", extensao: "Extensão", prime: "Prime", piramide: "Pirâmide", nova_freitas: "Nova Freitas", sotero: "Sotero", gnv: "G&V", villa: "Villa", century21_praia: "Century 21", caraguaimoveis: "Caraguá", thiana: "Thiana", caetanofraga: "Caetano & Fraga", invista: "InVista", renov9: "RENOV9", imovel_rocha: "Imóvel Rocha", mm_rafael: "MM Rafael Martins", chagas: "Chagas", imperial: "Imperial", innova: "Innova", riviera: "Riviera", anamaria: "Ana Maria", franca: "França",
  };

  if (localNames[id]) {
    const logoUrl = LOCAL_LOGO_URLS[id];
    return <span className="flex items-center gap-2"><span className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-card shadow-sm"><Building2 className="size-4 text-orange-500" strokeWidth={2.4} />{logoUrl ? <img src={logoUrl} alt={`Logo ${localNames[id]}`} className="absolute inset-0 size-full object-contain p-0.5" loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = "none"; }} /> : null}</span><span className="text-base font-black tracking-tight text-[#0d2c54]">{localNames[id]}</span></span>;
  }

  switch (id) {
    case "vivareal":
      return (
        <span className="flex items-center gap-1.5">
          <Home className="size-5 text-orange-700" strokeWidth={2.5} />
          <span className="text-xl font-black tracking-tight text-[#0d2c54]">VivaReal</span>
        </span>
      );
    case "zap":
      return <span className="text-2xl font-black italic tracking-tight text-violet-700">ZAP</span>;
    case "olx":
      return (
        <span className="text-2xl font-black tracking-tight">
          <span className="text-orange-500">O</span>
          <span className="text-violet-600">L</span>
          <span className="text-pink-500">X</span>
        </span>
      );
    case "imovelweb":
      return <span className="text-xl font-black tracking-tight text-orange-700">Imóvel<span className="text-red-600">Web</span></span>;
    case "chavesnamao":
      return (
        <span className="flex items-center gap-1.5">
          <Key className="size-5 text-orange-500" strokeWidth={2.5} />
          <span className="text-lg font-black tracking-tight text-slate-800">Chaves na Mão</span>
        </span>
      );
    case "wimoveis":
      return (
        <span className="flex items-center gap-1.5">
          <span className="flex size-6 items-center justify-center rounded-full bg-orange-500 text-xs font-black text-white">W</span>
          <span className="text-lg font-black tracking-tight text-slate-800">imoveis</span>
        </span>
      );
    case "casamineira":
      return (
        <span className="flex items-center gap-1.5">
          <Home className="size-5 text-red-600" strokeWidth={2.5} />
          <span className="text-lg font-black tracking-tight text-red-600">Casa Mineira</span>
        </span>
      );
    case "trovit":
      return <span className="text-xl font-black tracking-tight text-slate-900">trovit</span>;
    case "mitula":
      return (
        <span className="flex items-center gap-1.5">
          <span className="flex size-5 items-center justify-center rounded-full bg-violet-600 text-white"><Play className="size-2.5 fill-current" /></span>
          <span className="text-xl font-black tracking-tight text-violet-700">Mitula</span>
        </span>
      );
    case "quintoandar":
      return <span className="text-lg font-black tracking-tight text-slate-900">QuintoAndar</span>;
    default:
      return null;
  }
}
