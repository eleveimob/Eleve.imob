import { useEffect, useState } from "react";
import { playBirthdaySong } from "@/lib/celebrationSounds";
import { Cake, PartyPopper } from "lucide-react";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Logo } from "@/components/Logo";
import { birthdayLabel, firstName, useTeamBirthdays, whenLabel } from "@/lib/birthdays";

const todayKey = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

function seenToday(key: string) {
  try { return window.localStorage.getItem(`eleve:birthday:${key}:${todayKey()}`) === "1"; } catch { return false; }
}
function markSeen(key: string) {
  try { window.localStorage.setItem(`eleve:birthday:${key}:${todayKey()}`, "1"); } catch { /* sem storage, o aviso só repete */ }
}

/**
 * Pop-ups de aniversário: o aniversariante recebe uma mensagem da ELEVE; os demais
 * veem quem faz aniversário hoje e nos próximos dias. Cada um aparece uma vez por dia.
 */
export function BirthdayPopups({ enabled }: { enabled: boolean }) {
  const birthdays = useTeamBirthdays(enabled, 7);
  const [stage, setStage] = useState<"none" | "mine" | "team">("none");

  const list = Array.isArray(birthdays.data) ? birthdays.data : [];
  const mine = list.find((item) => item.is_me && item.days_until === 0);
  const others = list.filter((item) => !item.is_me);

  useEffect(() => {
    if (!enabled || !birthdays.data) return;
    if (mine && !seenToday("mine")) { setStage("mine"); return; }
    if (others.length && !seenToday("team")) setStage("team");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, birthdays.data]);

  // "Parabéns pra você" instrumental enquanto o pop-up do aniversariante está aberto.
  useEffect(() => (stage === "mine" ? playBirthdaySong() : undefined), [stage]);

  function closeMine() {
    markSeen("mine");
    if (others.length && !seenToday("team")) setStage("team"); else setStage("none");
  }
  function closeTeam() { markSeen("team"); setStage("none"); }

  if (stage === "mine" && mine) {
    return (
      <Dialog open onOpenChange={(open) => { if (!open) closeMine(); }}>
        <DialogContent className="max-w-md overflow-hidden border-0 bg-zinc-950 p-0 text-white">
          <div className="bg-gradient-to-b from-orange-500/25 to-transparent px-8 pb-2 pt-9 text-center">
            <Logo className="mx-auto h-14" />
            <div className="mx-auto mt-6 grid size-16 place-items-center rounded-full bg-orange-500 text-white shadow-lg shadow-orange-500/30"><PartyPopper className="size-8" /></div>
            <DialogTitle className="mt-5 text-2xl font-black tracking-tight">Feliz aniversário, {firstName(mine.display_name)}!</DialogTitle>
            <DialogDescription className="sr-only">Mensagem de aniversário da ELEVE</DialogDescription>
          </div>
          <div className="space-y-4 px-8 pb-8 pt-3 text-center text-sm leading-relaxed text-white/80">
            <p>Hoje o dia é seu. Toda a família ELEVE deseja a você um novo ciclo cheio de saúde, alegria, conquistas e muitas chaves entregues.</p>
            <p>Obrigado por fazer parte da nossa história e por transformar sonhos em lares, todos os dias. Você faz a diferença aqui.</p>
            <p className="font-semibold text-orange-300">Com carinho, ELEVE Gestão Imobiliária</p>
            <Button type="button" className="mt-2 w-full bg-orange-500 text-white hover:bg-orange-600" onClick={closeMine}>Obrigado!</Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  if (stage === "team" && others.length) {
    const today = others.filter((item) => item.days_until === 0);
    const soon = others.filter((item) => item.days_until > 0);
    return (
      <Dialog open onOpenChange={(open) => { if (!open) closeTeam(); }}>
        <DialogContent className="max-w-md">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-full bg-orange-500/10 text-orange-700"><Cake className="size-5" /></span>
            <div>
              <DialogTitle className="text-lg font-black">{today.length ? "Hoje tem aniversário!" : "Aniversários chegando"}</DialogTitle>
              <DialogDescription>Que tal mandar os parabéns?</DialogDescription>
            </div>
          </div>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {[...today, ...soon].map((item) => (
              <div key={item.person_key} className="flex items-center gap-3 rounded-xl border px-3 py-2.5">
                <BrokerAvatar name={item.display_name} photoUrl={item.photo_url} className="size-10" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{item.display_name}</p>
                  <p className="text-xs text-muted-foreground">{birthdayLabel(item)}</p>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${item.days_until === 0 ? "bg-orange-500 text-white" : "bg-muted text-muted-foreground"}`}>{whenLabel(item.days_until)}</span>
              </div>
            ))}
          </div>
          <Button type="button" className="bg-black" onClick={closeTeam}>Fechar</Button>
        </DialogContent>
      </Dialog>
    );
  }

  return null;
}
