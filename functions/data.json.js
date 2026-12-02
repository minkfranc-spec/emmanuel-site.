import { loadPublishedData } from '../lib/messages.js';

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
    const { data2, messages } = await loadPublishedData(context);
    return new Response(
      JSON.stringify({ ...data2, messages }),
      { status: 200, headers: buildHeaders() }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: 'Erreur interne lors du filtrage des messages' }),
      { status: 500, headers: buildHeaders() }
    );
  }
}
