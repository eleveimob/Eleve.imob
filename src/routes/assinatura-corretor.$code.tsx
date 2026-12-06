import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Loader2, PenLine, ShieldCheck, Sparkles } from "lucide-react";
import { toast } from "sonner";
import logoAsset from "@/assets/eleve-logo.png.asset.json";
import { SignaturePad, type SignaturePadHandle } from "@/components/SignaturePad";
import { Button } from "@/components/ui/button";
import {
  fetchPublicBrokerSignatureLink,
  submitBrokerSignatureLink,
  type PublicBrokerSignatureLink,
} from "@/lib/brokerSignature";

export const Route = createFileRoute("/assinatura-corretor/$code")({
  head: () => ({ meta: [{ title: "Criar assinatura | ELEVE Gestão Imobiliária" }] }),
  component: BrokerSignaturePage,
});

function BrokerSignaturePage() {
  const { code } = Route.useParams();
  const [link, setLink] = useState<PublicBrokerSignatureLink | null>(null);
  const [loadStatus, setLoadStatus] = useState<"loading" | "invalid" | "ready">("loading");
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const signatureRef = useRef<SignaturePadHandle>(null);

  useEffect(() => {
    let cancelled = false;
    fetchPublicBrokerSignatureLink(code)
      .then((result) => {
        if (cancelled) return;
        if (!result) {
          setLoadStatus("invalid");
          return;
        }
        setLink(result);
        setLoadStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setLoadStatus("invalid");
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  async function save() {
    if (!link) return;
    const signatureDataUrl = signatureRef.current?.toDataUrl();
    if (!signatureDataUrl) {
      toast.error("Desenhe sua assinatura antes de salvar.");
      return;
    }

    setSaving(true);
    try {
      await submitBrokerSignatureLink(code, link.brokerId, signatureDataUrl);
      setSaved(true);
      toast.success("Assinatura salva com sucesso.");
    } catch (error) {
      const message = (error as { message?: unknown } | null)?.message;
      toast.error(typeof message === "string" && message ? message : "Não foi possível salvar a assinatura.");
    } finally {
      setSaving(false);
    }
  }

  if (loadStatus === "loading") {
    return (
      <StatusScreen>
        <Loader2 className="size-7 animate-spin text-orange-200" />
        <p className="mt-4 text-sm text-white/70">Carregando...</p>
      </StatusScreen>
    );
  }

  if (loadStatus === "invalid" || !link) {
    return (
      <StatusScreen>
        <ShieldCheck className="size-8 text-rose-300" />
        <p className="mt-4 text-lg font-black text-white">Link inválido</p>
        <p className="mt-2 max-w-sm text-sm text-white/60">Este link de assinatura não foi encontrado. Gere um novo link no computador.</p>
      </StatusScreen>
    );
  }

  if (new Date(link.expiresAt) < new Date() && link.status === "pending") {
    return (
      <StatusScreen>
        <ShieldCheck className="size-8 text-amber-300" />
        <p className="mt-4 text-lg font-black text-white">Link expirado</p>
        <p className="mt-2 max-w-sm text-sm text-white/60">Este link de assinatura expirou. Gere um novo link no computador.</p>
      </StatusScreen>
    );
  }

  if (link.status === "submitted" || saved) {
    return (
      <StatusScreen>
        <Check className="size-8 text-emerald-300" />
        <p className="mt-4 text-lg font-black text-white">Assinatura salva</p>
        <p className="mt-2 max-w-sm text-sm text-white/60">Sua assinatura foi registrada com sucesso. Você já pode voltar ao computador.</p>
      </StatusScreen>
    );
  }

  return (
    <div className="min-h-screen bg-[#f4f7fa] px-4 py-8">
      <div className="mx-auto max-w-md">
        <div className="flex justify-center">
          <img src={logoAsset.url} alt="ELEVE" className="h-8 w-auto" />
        </div>

        <div className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-full border border-orange-200/40 bg-orange-50 px-3 py-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-orange-700">
          <Sparkles className="size-3.5" /> Criação de assinatura
        </div>

        <h1 className="mt-4 text-center text-2xl font-black tracking-[-0.03em] text-foreground">Olá, {link.brokerName.split(" ")[0]}</h1>
        <p className="mt-2 text-center text-sm text-muted-foreground">
          Esta assinatura ficará salva na sua conta e será usada automaticamente nas autorizações preenchidas. Você não precisará criá-la novamente.
        </p>

        <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
          <p className="flex items-start gap-2 text-xs font-semibold text-amber-900">
            <PenLine className="mt-0.5 size-4 shrink-0" />
            Recomendamos usar uma caneta própria para tela sensível ao toque (stylus) para um resultado mais fiel à sua assinatura real.
          </p>
        </div>

        <div className="mt-6 overflow-hidden rounded-2xl border border-[#dce5ed] bg-card shadow-[0_20px_55px_-45px_rgba(4,29,61,.45)]">
          <SignaturePad ref={signatureRef} height={220} className="w-full" />
        </div>

        <div className="mt-3 flex gap-2">
          <Button type="button" variant="outline" className="flex-1 rounded-xl" onClick={() => signatureRef.current?.clear()}>
            Limpar
          </Button>
          <Button type="button" className="flex-1 rounded-xl bg-black hover:bg-zinc-900" disabled={saving} onClick={() => void save()}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
            Salvar assinatura
          </Button>
        </div>
      </div>
    </div>
  );
}

function StatusScreen({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#050b16] px-6 text-center">
      <img src={logoAsset.url} alt="ELEVE" className="h-8 w-auto opacity-90" />
      <div className="mt-8 flex flex-col items-center">{children}</div>
    </div>
  );
}
