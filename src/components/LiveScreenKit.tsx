import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** Telas ao vivo (pauta, roleta): tela cheia, cursor que some quando parado e relógio de Brasília. */

export function useFullscreen() {
  const [active, setActive] = useState(false);
  const [supported, setSupported] = useState(false);

  useEffect(() => {
    setSupported(typeof document !== "undefined" && Boolean(document.fullscreenEnabled));
    const onChange = () => setActive(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    onChange();
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggle = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  }, []);

  return { active, supported, toggle };
}

/** Fica "ocioso" depois de alguns segundos sem mexer o mouse/teclado/toque (esconde cursor e botões). */
export function useIdleCursor(delayMs = 3000) {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer: number | undefined;
    const wake = () => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), delayMs);
    };
    wake();
    const events = ["mousemove", "mousedown", "keydown", "touchstart"] as const;
    events.forEach((name) => window.addEventListener(name, wake, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((name) => window.removeEventListener(name, wake));
    };
  }, [delayMs]);
  return idle;
}

const TIME = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const DATE = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" });

/** Horário de Brasília atualizado a cada segundo (só aparece depois de montar, para não divergir do servidor). */
export function LiveClock({ className, tone = "dark" }: { className?: string; tone?: "dark" | "light" }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const time = now ? TIME.format(now) : "--:--:--";
  const [hours, minutes, seconds] = time.split(":");
  return (
    <div className={cn("text-right leading-none", className)} aria-label="Horário de Brasília" role="timer">
      <p className={cn("flex items-baseline justify-end font-semibold tabular-nums tracking-[-0.04em]", tone === "dark" ? "text-white" : "text-zinc-900")}>
        <span className="text-[clamp(1.8rem,5.2vh,3.4rem)]">{hours}:{minutes}</span>
        <span className="ml-1 text-[clamp(0.9rem,2.4vh,1.5rem)] text-[#F47A20]">{seconds}</span>
      </p>
      <p className={cn("mt-1.5 text-[clamp(0.55rem,1.25vh,0.78rem)] font-semibold uppercase tracking-[0.2em]", tone === "dark" ? "text-white/60" : "text-zinc-500")}>
        {now ? DATE.format(now) : ""} <span className="text-white/25">·</span> Brasília
      </p>
    </div>
  );
}
