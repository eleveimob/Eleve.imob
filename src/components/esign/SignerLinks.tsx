import { Copy, KeyRound, Mail, MessageCircle, PenLine, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { inviteCodeMessage, inviteLinkMessage, inviteMessage, signingUrl, whatsappLink } from "@/lib/esignCore";

export type SignerInvite = { id: string; name: string; token: string; access_code: string; phone?: string | null; email?: string | null };

async function copy(value: string, label: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(`${label} copiado.`);
  } catch {
    toast.error("Não foi possível copiar. Selecione e copie manualmente.");
  }
}

/** Link individual + código de acesso de cada signatário, com envio por WhatsApp, e-mail ou cópia. */
export function SignerLinks({ invites, title, senderName }: { invites: SignerInvite[]; title: string; senderName?: string }) {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return (
    <div className="space-y-3">
      <p className="flex gap-2 rounded-2xl border border-orange-200 bg-orange-50 px-3.5 py-3 text-xs leading-relaxed text-orange-950">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-orange-700" /> <span>O link e o código de acesso são mostrados <strong>só agora</strong>. Envie o link e o código em mensagens separadas, de preferência por canais diferentes. <strong>Quem envia conhece o código</strong>: o sistema ainda não consegue entregá-lo direto ao signatário (não há serviço de e-mail ou SMS contratado). Por isso a selfie ou o documento do signatário contam na classificação da assinatura. Caso se percam, gere um novo link pela tela do documento.</span>
      </p>
      {invites.map((invite) => {
        const link = signingUrl(origin, invite.token);
        const message = inviteMessage({ signerName: invite.name, title, link, code: invite.access_code, senderName });
        return (
          <div key={invite.id} className="rounded-2xl border border-border bg-card p-4 shadow-[0_12px_30px_-26px_rgba(0,0,0,.5)]">
            <div className="flex items-center gap-2"><span className="grid size-8 place-items-center rounded-xl bg-black text-orange-300"><KeyRound className="size-4" /></span><p className="text-sm font-bold">{invite.name}</p></div>
            <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
              <input readOnly value={link} onFocus={(event) => event.currentTarget.select()} className="h-10 min-w-0 rounded-xl border bg-muted px-3 font-mono text-xs" aria-label={`Link de ${invite.name}`} />
              <Button type="button" variant="outline" size="sm" className="h-10 rounded-xl" onClick={() => void copy(link, "Link")}><Copy className="size-3.5" /> Copiar link</Button>
              <div className="flex h-10 items-center rounded-xl border border-orange-200 bg-orange-50 px-3 font-mono text-sm font-black tracking-[0.3em] text-orange-950" aria-label="Código de acesso">{invite.access_code}</div>
              <Button type="button" variant="outline" size="sm" className="h-10 rounded-xl" onClick={() => void copy(invite.access_code, "Código")}><Copy className="size-3.5" /> Copiar código</Button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" size="sm" className="min-h-11 rounded-xl bg-emerald-700 text-white hover:bg-emerald-800 sm:min-h-8" asChild>
                <a href={whatsappLink(invite.phone, inviteLinkMessage({ signerName: invite.name, title, link, senderName }))} target="_blank" rel="noreferrer"><MessageCircle className="size-3.5" /> 1. WhatsApp: só o link</a>
              </Button>
              <Button type="button" size="sm" variant="outline" className="min-h-11 rounded-xl sm:min-h-8" asChild>
                <a href={whatsappLink(invite.phone, inviteCodeMessage({ signerName: invite.name, title, code: invite.access_code }))} target="_blank" rel="noreferrer"><KeyRound className="size-3.5" /> 2. WhatsApp: só o código</a>
              </Button>
              <Button type="button" size="sm" variant="outline" asChild>
                <a href={`mailto:${invite.email ?? ""}?subject=${encodeURIComponent(`Assinatura: ${title}`)}&body=${encodeURIComponent(message)}`}><Mail className="size-3.5" /> E-mail</a>
              </Button>
              <Button type="button" size="sm" variant="outline" className="min-h-11 rounded-xl sm:min-h-8" asChild>
                <a href={`${link}?presencial=1`} target="_blank" rel="noreferrer" data-testid="sign-in-person"><PenLine className="size-3.5" /> Assinar presencialmente (neste aparelho)</a>
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => void copy(message, "Mensagem")}>Copiar mensagem pronta</Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
