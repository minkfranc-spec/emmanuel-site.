import {
  DEFAULT_IMAGE,
  SITE_URL,
  escapeHtml,
  formatMessageHtml,
  loadPublishedData,
  toPlainExcerpt
} from '../../lib/messages.js';

function safeJsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

function renderNotFoundPage() {
  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, follow">
  <title>Message introuvable | EMMANUEL</title>
  <link rel="stylesheet" href="/styles.css">
</head>
<body style="padding:40px 16px;text-align:center;">
  <h1>EMMANUEL</h1>
  <div class="message-card" style="max-width:560px;margin:24px auto;padding:28px;">
    <h2>Message introuvable ou non encore publié</h2>
    <p>Ce message n'est pas disponible pour le moment.</p>
    <p style="margin-top:20px;"><a href="/" class="archive-main-btn" style="display:inline-block;text-decoration:none;">← Retour à l'accueil</a></p>
  </div>
</body>
</html>`;

  return new Response(html, {
    status: 404,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function renderMessagePage(msg, prevMsg, nextMsg) {
  const id = Number(msg.id);
  const titreBrut = String(msg.titre || 'Message spirituel');
  const titre = escapeHtml(titreBrut);
  const categorie = escapeHtml(msg.categorie || '');
  const date = escapeHtml(msg.date || '');
  const excerpt = toPlainExcerpt(msg.texte || '', 155);
  const excerptEsc = escapeHtml(excerpt);
  const imageUrl = msg.image || DEFAULT_IMAGE;
  const imageEsc = escapeHtml(imageUrl);
  const canonicalUrl = `${SITE_URL}/message/${id}`;
  const texteHtml = formatMessageHtml(msg.texte || '');

  const jsonLd = safeJsonLd({
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: titreBrut,
    description: excerpt,
    datePublished: msg.date,
    dateModified: msg.date,
    image: [imageUrl],
    inLanguage: 'fr',
    author: {
      '@type': 'Person',
      name: 'Pasteur Emmanuel'
    },
    publisher: {
      '@type': 'Organization',
      name: 'EMMANUEL-DPV',
      url: `${SITE_URL}/`
    },
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': canonicalUrl
    }
  });

  const audioHtml = msg.audio
    ? `<audio src="${escapeHtml(msg.audio)}" controls preload="none" style="width:100%;height:38px;margin:16px 0;border-radius:8px;"></audio>`
    : '';
  const audio2Html = msg.audio2
    ? `<audio src="${escapeHtml(msg.audio2)}" controls preload="none" style="width:100%;height:38px;margin:4px 0 16px;border-radius:8px;"></audio>`
    : '';

  const navLinks = [
    prevMsg ? `<a href="/message/${Number(prevMsg.id)}">← ${escapeHtml(prevMsg.titre)}</a>` : '',
    nextMsg ? `<a href="/message/${Number(nextMsg.id)}">${escapeHtml(nextMsg.titre)} →</a>` : ''
  ]
    .filter(Boolean)
    .join(' &nbsp;|&nbsp; ');

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="index, follow">
  <meta name="description" content="${excerptEsc}">
  <meta name="author" content="Pasteur Emmanuel">

  <meta property="og:site_name" content="EMMANUEL">
  <meta property="og:locale" content="fr_FR">
  <meta property="og:type" content="article">
  <meta property="og:title" content="${titre} | EMMANUEL">
  <meta property="og:description" content="${excerptEsc}">
  <meta property="og:image" content="${imageEsc}">
  <meta property="og:url" content="${canonicalUrl}">
  <meta property="article:published_time" content="${date}">

  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${titre} | EMMANUEL">
  <meta name="twitter:description" content="${excerptEsc}">
  <meta name="twitter:image" content="${imageEsc}">

  <title>${titre} | EMMANUEL</title>
  <link rel="canonical" href="${canonicalUrl}">
  <link rel="icon" type="image/jpeg" href="https://i.postimg.cc/RCwdK4zr/jesus2.jpg">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@700;900&family=Lora:ital,wght@0,400;0,500;1,400&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/styles.css">
  <script type="application/ld+json">${jsonLd}</script>
</head>
<body style="padding-bottom:50px;">
  <div style="text-align:center;padding:24px 16px 8px;">
    <a href="/" style="text-decoration:none;color:inherit;"><h1>EMMANUEL</h1></a>
    <div class="intro-text">La Lumière qui éclaire chaque pas sur le chemin de la Vie.</div>
  </div>

  <main style="max-width:680px;margin:0 auto;padding:0 12px;">
    <article class="message-card">
      ${msg.image ? `<img src="${imageEsc}" class="msg-img" loading="eager" alt="${titre}">` : ''}
      <div class="card-body">
        ${categorie ? `<div class="cat-badge">${categorie}</div>` : ''}
        <h2 class="msg-title">${titre}</h2>
        <div class="msg-meta">Publié le ${date} · Pasteur Emmanuel</div>
        ${audioHtml}
        ${audio2Html}
        <div class="msg-text">${texteHtml}</div>
        <div style="margin-top:24px;display:flex;flex-wrap:wrap;gap:12px;align-items:center;">
          <a href="/#${id}" class="archive-main-btn" style="display:inline-block;text-decoration:none;margin:0;">Ouvrir sur le site complet</a>
          <a href="/" style="font-weight:700;">← Tous les messages</a>
        </div>
      </div>
    </article>

    ${navLinks ? `<nav aria-label="Navigation entre messages" style="text-align:center;margin:24px auto;line-height:1.8;">${navLinks}</nav>` : ''}
  </main>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate'
    }
  });
}

export async function onRequestGet(context) {
  const idParam = Number(context.params?.id);
  if (!Number.isInteger(idParam) || idParam <= 0) {
    return renderNotFoundPage();
  }

  try {
    const { messages } = await loadPublishedData(context);
    const index = messages.findIndex((m) => Number(m.id) === idParam);
    if (index === -1) {
      return renderNotFoundPage();
    }

    const msg = messages[index];
    const nextMsg = index > 0 ? messages[index - 1] : null;
    const prevMsg = index < messages.length - 1 ? messages[index + 1] : null;
    const res = renderMessagePage(msg, prevMsg, nextMsg);
    if (context.request.method === 'HEAD') {
      return new Response(null, { status: res.status, headers: res.headers });
    }
    return res;
  } catch (err) {
    return new Response('Erreur interne', { status: 500 });
  }
}

export const onRequestHead = onRequestGet;
