/**
 * Cloudflare Pages Function pour /data.json
 * Filtre automatiquement data2.json côté serveur selon la date réelle du jour (Africa/Lagos),
 * afin d'empêcher toute triche via l'horloge de l'appareil visiteur.
 */

function getTodayWAT(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function buildHeaders(extra = {}) {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    ...extra
  };
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: buildHeaders()
  });
}

export async function onRequestGet(context) {
  try {
    const data2Url = new URL('/data2.json', context.request.url);
    const assetResponse = await context.env.ASSETS.fetch(data2Url);

    if (!assetResponse.ok) {
      return new Response(
        JSON.stringify({ error: 'Impossible de charger data2.json' }),
        { status: 500, headers: buildHeaders() }
      );
    }

    const data2 = await assetResponse.json();
    const aujourdhui = getTodayWAT();

    const messagesFiltres = (Array.isArray(data2.messages) ? data2.messages : [])
      .filter((msg) => msg && typeof msg.date === 'string' && msg.date <= aujourdhui)
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return (b.id || 0) - (a.id || 0);
      });

    return new Response(
      JSON.stringify({
        ...data2,
        messages: messagesFiltres
      }),
      { status: 200, headers: buildHeaders() }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: 'Erreur interne lors du filtrage des messages' }),
      { status: 500, headers: buildHeaders() }
    );
  }
}
