import {
  escapeHtml,
  formatMessageHtml,
  loadPublishedData,
  toPlainExcerpt
} from '../lib/messages.js';

const SKELETON_MARKER = '<div id="flux-messages"><div class="skeleton"></div><div class="skeleton"></div></div>';

function renderInitialMessagesHtml(messages) {
  const recents = messages.slice(0, 3);
  const linksList = messages.slice(0, 30);

  const cardsHtml = recents
    .map((msg) => {
      const titre = escapeHtml(msg.titre || '');
      const categorie = escapeHtml(msg.categorie || '');
      const date = escapeHtml(msg.date || '');
      const texteHtml = formatMessageHtml(msg.texte || '');
      const imgHtml = msg.image
        ? `<img src="${escapeHtml(msg.image)}" class="msg-img" loading="eager" alt="${escapeHtml(toPlainExcerpt(msg.titre || '', 80))}">`
        : '';

      return `<article class="message-card" id="card-${Number(msg.id)}">
        ${imgHtml}
        <div class="card-body">
          ${categorie ? `<div class="cat-badge">${categorie}</div>` : ''}
          <h2 class="msg-title"><a href="/message/${Number(msg.id)}" style="color:inherit;text-decoration:none;">${titre}</a></h2>
          <div class="msg-meta">Publié le ${date}</div>
          <div class="msg-text">${texteHtml}</div>
          <p style="margin-top:12px;"><a href="/message/${Number(msg.id)}">Lire la page dédiée →</a></p>
        </div>
      </article>`;
    })
    .join('\n');

  const navLinksHtml = linksList.length
    ? `<nav aria-label="Derniers enseignements" class="message-card" style="padding:18px 22px;">
        <h2 style="font-size:16px;margin:0 0 10px;">Derniers enseignements publiés</h2>
        <ul style="margin:0;padding-left:18px;line-height:1.8;">
          ${linksList
            .map(
              (msg) =>
                `<li><a href="/message/${Number(msg.id)}">${escapeHtml(msg.date)} — ${escapeHtml(msg.titre)}</a></li>`
            )
            .join('\n')}
        </ul>
      </nav>`
    : '';

  return `<div id="flux-messages">${cardsHtml}\n${navLinksHtml}</div>`;
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  const isHome =
    context.request.method === 'GET' &&
    (url.pathname === '/' || url.pathname === '/index.html');

  if (!isHome) {
    return context.next();
  }

  const response = await context.next();
  const contentType = response.headers.get('content-type') || '';
  if (!response.ok || !contentType.includes('text/html')) {
    return response;
  }

  try {
    const html = await response.text();
    if (!html.includes(SKELETON_MARKER)) {
      return new Response(html, response);
    }

    const { messages } = await loadPublishedData(context);
    const rendered = renderInitialMessagesHtml(messages);
    const updatedHtml = html.replace(SKELETON_MARKER, rendered);

    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');

    return new Response(updatedHtml, {
      status: response.status,
      headers
    });
  } catch (err) {
    return response;
  }
}
