import { supabase } from "@/integrations/supabase/client";
import {
  BROWSER_NOTIFICATION_PERMISSION_EVENT,
  browserNotificationPermission,
} from "@/lib/browserNotifications";

const SERVICE_WORKER_URL = "/sw.js";
const BUILD_PUBLIC_KEY = import.meta.env.VITE_WEB_PUSH_PUBLIC_KEY as string | undefined;
let cachedPublicKey: string | null = null;
async function publicWebPushKey(): Promise<string> {
  if (cachedPublicKey) return cachedPublicKey;
  const { data, error } = await db.rpc("eleve_webpush_public_key");
  if (error) throw new Error("Não foi possível consultar a chave pública de notificações.");
  const key = typeof data === "string" && data.length > 0 ? data : BUILD_PUBLIC_KEY;
  if (!key) throw new Error("O sistema de notificações ainda não foi ativado.");
  cachedPublicKey = key;
  return key;
}
const db = supabase as any;

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  return Uint8Array.from([...rawData].map((char) => char.charCodeAt(0)));
}

export function webPushConfigured() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window;
}

export async function registerWebPushServiceWorker() {
  if (!webPushConfigured()) return null;
  return navigator.serviceWorker.register(SERVICE_WORKER_URL, { scope: "/" });
}

export async function getWebPushSubscription() {
  const registration = await registerWebPushServiceWorker();
  return registration?.pushManager.getSubscription() ?? null;
}

export async function ensureWebPushSubscription(userId: string) {
  if (!webPushConfigured() || browserNotificationPermission() !== "granted") return null;
  const registration = await registerWebPushServiceWorker();
  if (!registration) return null;
  const publicKey = await publicWebPushKey();

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  const json = subscription.toJSON();
  const endpoint = subscription.endpoint;
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!endpoint || !p256dh || !auth) throw new Error("Não foi possível preparar a assinatura de notificações.");

  const { error } = await db.from("push_subscriptions").upsert(
    {
      user_id: userId,
      endpoint,
      p256dh,
      auth,
      user_agent: navigator.userAgent,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "endpoint" },
  );
  if (error) throw error;

  window.dispatchEvent(new Event(BROWSER_NOTIFICATION_PERMISSION_EVENT));
  return subscription;
}

export async function removeWebPushSubscription(userId: string) {
  const subscription = await getWebPushSubscription();
  if (subscription) {
    await db.from("push_subscriptions").delete().eq("user_id", userId).eq("endpoint", subscription.endpoint);
    await subscription.unsubscribe();
  }
}

export async function hasWebPushSubscription() {
  return Boolean(await getWebPushSubscription());
}
