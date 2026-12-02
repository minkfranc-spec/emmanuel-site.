/**
 * Fonctions utilitaires partagées pour les Cloudflare Pages Functions.
 * Garantit le filtrage strict sur la date réelle du serveur (Africa/Lagos)
 * et évite toute duplication entre /, /data.json, /message/:id et /sitemap.xml.
 */

export const SITE_URL = 'https://emmanuel-dpv.pages.dev';
export const DEFAULT_IMAGE = 'https://i.postimg.cc/cCXq2khG/Lancement.png';

/**
 * Retourne la date du jour au format YYYY-MM-DD dans le fuseau Africa/Lagos (WAT).
 */
export function getTodayWAT(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

/**
 * Échappe les caractères spéciaux pour l'injection sûre dans HTML, JSON-LD et XML.
 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Nettoie un texte (balises <br>, **gras**) pour en faire un extrait propre en texte brut.
 */
export function toPlainExcerpt(text, maxLength = 155) {
  const cleaned = String(text ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length <= maxLength) return cleaned;
  return cleaned.slice(0, maxLength - 1).trimEnd() + '…';
}

/**
 * Convertit le texte d'un message (**gras**, retours à la ligne) en HTML sûr.
 */
export function formatMessageHtml(text) {
  return escapeHtml(text)
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\r?\n/g, '<br>');
}

/**
 * Charge data2.json depuis les assets Cloudflare et ne conserve que les messages
 * déjà publiés (date <= aujourd'hui WAT), triés du plus récent au plus ancien.
 */
export async function loadPublishedData(context) {
  const data2Url = new URL('/data2.json', context.request.url);
  const assetResponse = await context.env.ASSETS.fetch(data2Url);

  if (!assetResponse.ok) {
    throw new Error(`Impossible de charger data2.json (HTTP ${assetResponse.status})`);
  }

  const data2 = await assetResponse.json();
  const aujourdhui = getTodayWAT();

  const messages = (Array.isArray(data2.messages) ? data2.messages : [])
    .filter((msg) => msg && typeof msg.date === 'string' && msg.date <= aujourdhui)
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.id || 0) - (a.id || 0);
    });

  return { aujourdhui, data2, messages };
}
