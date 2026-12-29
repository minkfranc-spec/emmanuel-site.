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
 * Retourne la clé annuelle MM-JJ d'une date ISO YYYY-MM-DD.
 */
export function monthDayKey(date) {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? date.slice(5, 10)
    : '';
}

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Règle des 365 messages sans 02-29 : si le jour est un 29 février et qu'aucun
 * message 02-29 n'existe, le message du 28 février est repris une seconde fois.
 */
function resolveTodayKey(todayKey, messages) {
  if (todayKey !== '02-29') return todayKey;
  const hasFeb29 = (Array.isArray(messages) ? messages : [])
    .some((msg) => msg && monthDayKey(msg.date) === '02-29');
  return hasFeb29 ? '02-29' : '02-28';
}

/**
 * Applique la boucle annuelle : conserve les messages dont le jour+mois est
 * antérieur ou égal à aujourd'hui, masque le 29 février les années non
 * bissextiles, dédoublonne par MM-JJ en gardant la date la plus récente,
 * puis trie par MM-JJ décroissant.
 */
export function selectPublishedMessages(messages, aujourdhui = getTodayWAT()) {
  const todayKey = monthDayKey(aujourdhui);
  if (!todayKey) return [];
  const effectiveKey = resolveTodayKey(todayKey, messages);

  const todayYear = Number(aujourdhui.slice(0, 4));
  const leapYear = isLeapYear(todayYear);
  const seenMonthDays = new Set();

  return (Array.isArray(messages) ? messages : [])
    .filter((msg) => {
      if (!msg || typeof msg.date !== 'string') return false;
      const key = monthDayKey(msg.date);
      if (!key || key > effectiveKey) return false;
      if (key === '02-29' && !leapYear) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.id || 0) - (a.id || 0);
    })
    .filter((msg) => {
      const key = monthDayKey(msg.date);
      if (seenMonthDays.has(key)) return false;
      seenMonthDays.add(key);
      return true;
    })
    .sort((a, b) => {
      const keyA = monthDayKey(a.date);
      const keyB = monthDayKey(b.date);
      if (keyA !== keyB) return keyB.localeCompare(keyA);
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.id || 0) - (a.id || 0);
    });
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

async function loadData2(context) {
  const data2Url = new URL('/data2.json', context.request.url);
  const assetResponse = await context.env.ASSETS.fetch(data2Url);

  if (!assetResponse.ok) {
    throw new Error(`Impossible de charger data2.json (HTTP ${assetResponse.status})`);
  }

  return assetResponse.json();
}

/**
 * Charge data2.json depuis les assets Cloudflare et retourne tous les messages
 * sans filtre de date.
 */
export async function loadAllMessages(context) {
  const data2 = await loadData2(context);

  const messages = (Array.isArray(data2.messages) ? data2.messages : [])
    .filter((msg) => msg && typeof msg.date === 'string')
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.id || 0) - (a.id || 0);
    });

  return { data2, messages };
}

/**
 * Charge data2.json depuis les assets Cloudflare et ne conserve que les messages
 * publiés selon la boucle annuelle MM-JJ, triés du plus récent au plus ancien.
 */
export async function loadPublishedData(context) {
  const { data2, messages: allMessages } = await loadAllMessages(context);
  const aujourdhui = getTodayWAT();
  const messages = selectPublishedMessages(allMessages, aujourdhui);

  return { aujourdhui, data2, messages };
}
