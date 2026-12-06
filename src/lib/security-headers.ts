/**
 * Cabeçalhos de segurança aplicados a todas as respostas do servidor.
 *
 * - CSP em lista fechada: só carrega script, estilo, fonte, imagem e conexão
 *   das origens que o sistema realmente usa (próprio domínio, Supabase,
 *   Google Fonts, o CDN do pdf.js e os serviços de CEP ViaCEP/BrasilAPI).
 * - frame-ancestors libera apenas o próprio site e o editor/preview do Lovable,
 *   o que também impede clickjacking por sites de terceiros.
 */
const LOVABLE_HOSTS = "https://*.lovable.app https://*.lovable.dev https://*.lovableproject.com";

// Backend do projeto: Lovable Cloud (*.lovable.cloud) e, por compatibilidade, Supabase (*.supabase.co).
const BACKEND_HOSTS = "https://*.lovable.cloud wss://*.lovable.cloud https://*.supabase.co wss://*.supabase.co";

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // TanStack Start injeta o script de hidratação inline; sem nonce não dá para remover 'unsafe-inline'.
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://cdn.jsdelivr.net ${LOVABLE_HOSTS}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob:",
  `connect-src 'self' data: ${BACKEND_HOSTS} https://cdn.jsdelivr.net https://viacep.com.br https://brasilapi.com.br ${LOVABLE_HOSTS}`,
  "worker-src 'self' blob: https://cdn.jsdelivr.net",
  "frame-src 'self' blob: data: https://www.google.com https://maps.google.com",
  "object-src 'none'",
  "script-src-attr 'none'",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  `frame-ancestors 'self' ${LOVABLE_HOSTS}`,
  "upgrade-insecure-requests",
].join("; ");

const STATIC_HEADERS: Record<string, string> = {
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), serial=(), bluetooth=(), accelerometer=(), gyroscope=(), magnetometer=(), interest-cohort=()",
  "X-Permitted-Cross-Domain-Policies": "none",
  "X-DNS-Prefetch-Control": "off",
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "Cross-Origin-Resource-Policy": "same-site",
  "Origin-Agent-Cluster": "?1",
};

export function applySecurityHeaders(response: Response): Response {
  // Respostas de redirecionamento/fetch podem ter headers imutáveis: clona para escrever com segurança.
  const secured = new Response(response.body, response);
  for (const [name, value] of Object.entries(STATIC_HEADERS)) secured.headers.set(name, value);

  const contentType = secured.headers.get("content-type") ?? "";
  if (contentType.includes("text/html")) {
    // Páginas autenticadas nunca devem ficar em cache compartilhado nem no histórico offline.
    secured.headers.set("Cache-Control", "no-store, max-age=0");
    secured.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  }
  secured.headers.delete("X-Powered-By");
  secured.headers.delete("Server");
  return secured;
}
