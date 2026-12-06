import { useQuery } from "@tanstack/react-query";
import { Bot, Loader2, User } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { dateTimeBR } from "@/lib/format";
import { cn } from "@/lib/utils";

// Histórico da conversa do cliente com a Nicole dentro do lead. O acesso é do banco (RLS): só o corretor responsável,
// a secretária, o gerente da equipe e o gestor leem; ao redistribuir, o acesso passa para o novo corretor.
const db = supabase as any;

type Profile = { resumo?: string; interesse?: string; negocio?: string; orcamento?: number; temperatura?: string; codigo_imovel?: string; assunto?: string; preferencias?: Record<string, unknown> };
type Conversation = { id: string; contact_name: string | null; handed_off_at: string | null; profile: Profile | null };
type Message = { id: string; direction: "in" | "out"; author: string | null; body: string; created_at: string };

function useNicoleConversation(leadId: string | null) {
  return useQuery({
    queryKey: ["lead-nicole-conversation", leadId], enabled: Boolean(leadId), staleTime: 15_000,
    queryFn: async () => {
      const { data: conversation, error } = await db.from("whatsapp_conversations").select("id, contact_name, handed_off_at, profile").eq("lead_id", leadId).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      if (!conversation) return null;
      const { data: messages, error: messagesError } = await db.from("whatsapp_messages").select("id, direction, author, body, created_at").eq("conversation_id", conversation.id).order("created_at", { ascending: true }).limit(500);
      if (messagesError) throw messagesError;
      return { conversation: conversation as Conversation, messages: (messages ?? []) as Message[] };
    },
  });
}

const money = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Linhas do resumo qualificado: só o que a Nicole registrou; campo sem informação não aparece (nada é inventado). */
export function nicoleSummaryRows(profile: Profile | null): Array<[string, string]> {
  if (!profile) return [];
  const rows: Array<[string, string | null | undefined]> = [
    ["Interesse", profile.interesse], ["Negócio", profile.negocio], ["Orçamento", typeof profile.orcamento === "number" && profile.orcamento > 0 ? money(profile.orcamento) : null],
    ["Imóvel de interesse", profile.codigo_imovel], ["Temperatura", profile.temperatura], ["Resumo e próximo passo", profile.resumo],
  ];
  return rows.filter((row): row is [string, string] => Boolean(row[1]));
}

export function NicoleHistory({ leadId }: { leadId: string | null }) {
  const query = useNicoleConversation(leadId);
  if (!leadId) return null;
  if (query.isLoading) return <div className="grid min-h-16 place-items-center"><Loader2 className="size-4 animate-spin text-orange-500" /></div>;
  if (query.isError) return <p role="alert" className="text-xs text-muted-foreground">Não foi possível carregar a conversa com a Nicole. <button type="button" className="font-bold underline" onClick={() => void query.refetch()}>Tentar de novo</button></p>;
  if (!query.data || !query.data.messages.length) return null;
  const { conversation, messages } = query.data;
  const rows = nicoleSummaryRows(conversation.profile);
  return (
    <section aria-labelledby="nicole-history-title" className="rounded-2xl border border-border bg-muted/30 p-3.5">
      <h3 id="nicole-history-title" className="text-xs font-black uppercase tracking-[0.14em] text-muted-foreground">Conversa com a Nicole</h3>
      {rows.length ? (
        <dl className="mt-2 grid gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2">
          {rows.map(([name, value]) => (
            <div key={name} className={name === "Resumo e próximo passo" ? "sm:col-span-2" : undefined}>
              <dt className="font-bold text-muted-foreground">{name}</dt>
              <dd className="whitespace-pre-line break-words text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <ol className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1" aria-label="Mensagens da conversa">
        {messages.map((message) => {
          const customer = message.direction === "in";
          return (
            <li key={message.id} className={cn("flex", customer ? "justify-start" : "justify-end")}>
              <div className={cn("max-w-[85%] rounded-2xl px-3 py-2 text-xs", customer ? "bg-card text-foreground" : "bg-orange-500/15 text-foreground")}>
                <p className="mb-0.5 flex items-center gap-1 text-[10px] font-bold text-muted-foreground">
                  {customer ? <User className="size-3" aria-hidden /> : <Bot className="size-3" aria-hidden />}
                  {customer ? (conversation.contact_name || "Cliente") : (message.author || "Nicole")} · <time dateTime={message.created_at}>{dateTimeBR(message.created_at)}</time>
                </p>
                <p className="whitespace-pre-line break-words">{message.body}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
