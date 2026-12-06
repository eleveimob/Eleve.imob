/*
 * Formatação das notificações push (carregado pelo service worker com importScripts).
 * Sem módulos: publica `self.elevePushFormat`. É testado em src/lib/pushFormat.test.ts.
 */
(function (root) {
  var DEFAULT_TITLE = 'ELEVE Gestão Imobiliária';
  var DEFAULT_BODY = 'Você tem uma nova notificação.';
  var DEFAULT_PATH = '/dashboard';
  var DEFAULT_ICON = '/favicon.png';

  /** Texto numa linha só, cortado com reticências se passar do limite. */
  function clamp(value, max) {
    var text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    if (Array.from(text).length <= max) return text;
    var cut = Array.from(text).slice(0, Math.max(1, max - 1)).join('');
    var space = cut.lastIndexOf(' ');
    if (space > max * 0.6) cut = cut.slice(0, space);
    return cut.replace(/[\s.,;:·-]+$/, '') + '…';
  }

  /** Só caminhos internos ("/vendas"); qualquer outra coisa volta ao painel inicial. */
  function safePath(value) {
    // Tabulação e quebras de linha são ignoradas pelo navegador ao ler a URL ("/\t/x.com" viraria "//x.com"): saem antes da conferência.
    var path = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim() : '';
    if (!path || path.charAt(0) !== '/' || path.charAt(1) === '/' || path.indexOf('\\') !== -1) return DEFAULT_PATH;
    return path;
  }

  function safeAsset(value) {
    var path = typeof value === 'string' ? value.trim() : '';
    return path && path.charAt(0) === '/' && path.charAt(1) !== '/' ? path : DEFAULT_ICON;
  }

  /** Transforma o que o servidor mandou nas opções do showNotification. Aceita carga incompleta ou torta. */
  function normalizePayload(payload, nowMs) {
    var data = payload && typeof payload === 'object' ? payload : {};
    var title = clamp(data.title, 60) || DEFAULT_TITLE;
    var body = clamp(data.body, 180) || DEFAULT_BODY;
    var now = typeof nowMs === 'number' ? nowMs : Date.now();
    var urgent = Boolean(data.requireInteraction);
    return {
      title: title,
      options: {
        body: body,
        icon: safeAsset(data.icon),
        badge: safeAsset(data.badge),
        tag: typeof data.tag === 'string' && data.tag ? data.tag : 'eleve-' + now,
        renotify: true,
        requireInteraction: urgent,
        lang: 'pt-BR',
        timestamp: now,
        vibrate: urgent ? [120, 60, 120] : [80],
        actions: [{ action: 'open', title: 'Abrir' }],
        data: { url: safePath(data.url || data.path) },
      },
    };
  }

  root.elevePushFormat = { clamp: clamp, safePath: safePath, normalizePayload: normalizePayload };
})(typeof self !== 'undefined' ? self : this);
