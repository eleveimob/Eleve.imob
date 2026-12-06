import { addMobilePrefix, isMobilePathname } from "@/lib/mobileMode";
export type DesktopNotificationPayload = {
  key: string;
  /** Tag do sistema operacional; igual à do push, as duas notificações se fundem em uma só. */
  tag?: string;
  title: string;
  body: string;
  path?: string;
  requireInteraction?: boolean;
};

export const BROWSER_NOTIFICATION_PERMISSION_EVENT = "eleve:browser-notification-permission";

export function browserNotificationsSupported() {
  return typeof window !== "undefined" && "Notification" in window;
}

export function browserNotificationPermission(): NotificationPermission | "unsupported" {
  if (!browserNotificationsSupported()) return "unsupported";
  return Notification.permission;
}

export async function requestBrowserNotificationPermission() {
  if (!browserNotificationsSupported()) return "unsupported" as const;
  const permission = await Notification.requestPermission();
  window.dispatchEvent(new Event(BROWSER_NOTIFICATION_PERMISSION_EVENT));
  return permission;
}

export function dispatchBrowserNotificationPermissionChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(BROWSER_NOTIFICATION_PERMISSION_EVENT));
  }
}

export function showBrowserNotification(payload: DesktopNotificationPayload) {
  if (!browserNotificationsSupported() || Notification.permission !== "granted") return false;

  // Once the service worker controls the page, Web Push is responsible for
  // desktop notifications. This prevents duplicate alerts while the app is open.
  if ("serviceWorker" in navigator && navigator.serviceWorker.controller) return false;

  const notification = new Notification(payload.title, {
    body: payload.body,
    icon: "/favicon.png",
    badge: "/favicon.png",
    tag: payload.tag ?? `eleve-${payload.key}`,
    ...( { renotify: true } as Record<string, unknown> ),
    requireInteraction: Boolean(payload.requireInteraction),
  });

  notification.onclick = () => {
    window.focus();
    if (payload.path) {
      window.location.href = isMobilePathname(window.location.pathname) ? addMobilePrefix(payload.path) : payload.path;
    }
    notification.close();
  };

  return true;
}

export function loadSeenDesktopNotificationKeys(userId: string) {
  const storageKey = `eleve:desktop-notifications-seen:${userId}`;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return { storageKey, seen: {} as Record<string, number> };
    const parsed = JSON.parse(raw) as Record<string, number>;
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const seen = Object.fromEntries(Object.entries(parsed).filter(([, timestamp]) => Number(timestamp) >= cutoff));
    window.localStorage.setItem(storageKey, JSON.stringify(seen));
    return { storageKey, seen };
  } catch (error) {
    console.error("Não foi possível restaurar o histórico de notificações do navegador.", error);
    return { storageKey, seen: {} as Record<string, number> };
  }
}

export function markDesktopNotificationSeen(storageKey: string, seen: Record<string, number>, key: string) {
  seen[key] = Date.now();
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(seen));
  } catch (error) {
    console.error("Não foi possível salvar o histórico de notificações do navegador.", error);
  }
}
