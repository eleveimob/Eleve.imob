import { useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { detectDeviceClass, isMobilePathname, type DeviceClass } from "@/lib/mobileMode";

/** Estamos em /mobile/...? (lê o endereço que aparece no navegador, não o interno do roteador). */
export function useMobileMode() {
  return useRouterState({ select: (state) => isMobilePathname(state.location.publicHref) });
}

function readDevice(): DeviceClass {
  if (typeof window === "undefined") return "desktop";
  return detectDeviceClass({
    width: window.innerWidth,
    height: window.innerHeight,
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    pointerCoarse: window.matchMedia("(pointer: coarse)").matches,
  });
}

/** Celular, tablet ou computador, atualizado ao girar a tela ou redimensionar a janela. */
export function useDeviceClass(): DeviceClass {
  // Começa com o que o script do <head> já classificou (sem piscar o layout errado); o efeito confere e acompanha a rotação.
  const [device, setDevice] = useState<DeviceClass>(() => {
    const hint = typeof document !== "undefined" ? document.documentElement.getAttribute("data-device") : null;
    return hint === "phone" || hint === "tablet" ? hint : "desktop";
  });
  useEffect(() => {
    const update = () => setDevice(readDevice());
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => { window.removeEventListener("resize", update); window.removeEventListener("orientationchange", update); };
  }, []);
  return device;
}

export function useIsLandscape() {
  const [landscape, setLandscape] = useState(false);
  useEffect(() => {
    const update = () => setLandscape(window.innerWidth > window.innerHeight);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return landscape;
}
