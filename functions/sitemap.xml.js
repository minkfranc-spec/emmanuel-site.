import { SITE_URL, escapeHtml, loadPublishedData } from '../lib/messages.js';

export async function onRequestGet(context) {
  try {
    const { aujourdhui, messages } = await loadPublishedData(context);

    const urlsXml = [
      `  <url>
    <loc>${SITE_URL}/</loc>
    <lastmod>${escapeHtml(aujourdhui)}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>`,
      ...messages.map(
        (msg) => `  <url>
    <loc>${SITE_URL}/message/${Number(msg.id)}</loc>
    <lastmod>${escapeHtml(msg.date)}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
  </url>`
      )
    ].join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urlsXml}
</urlset>
`;

    return new Response(context.request.method === 'HEAD' ? null : xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=300, must-revalidate'
      }
    });
  } catch (err) {
    return new Response('Erreur interne lors de la génération du sitemap', { status: 500 });
  }
}

export const onRequestHead = onRequestGet;
