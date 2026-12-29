window._loadStart = Date.now();

// Niveaux de police : 0=normal, 1=grand, 2=très grand
const FONT_LEVELS = [1, 1.15, 1.3];
let fontLevel = parseInt(localStorage.getItem('emmFontLevel') || '0');

function appliquerPolice() {
    document.documentElement.style.fontSize = (FONT_LEVELS[fontLevel] * 16) + 'px';
}

function changerPolice(direction) {
    fontLevel = Math.min(2, Math.max(0, fontLevel + direction));
    localStorage.setItem('emmFontLevel', fontLevel);
    appliquerPolice();
}

appliquerPolice();

let currentLang = 'fr';
let tousLesMessages = [];
let indexRechercheAccueil = [];
let searchTimer = null;
let msgPartageTemp = "";
let titrePartageTemp = "";
let idPartageTemp = "";
let lectureContineActive = false;
let archivePlaylist = [];
let archivePlayIndex = -1;
let archiveContext = null;
let scrollRAF = null;
let scrollCard = null;
let scrollAudio = null;
let wakeLock = null;
let communiqueData = null; // stocke les 3 versions du communiqué
const NOTIF_SEEN_KEY = 'emmanuel_notif_seen_v1'; // clé localStorage pour mémoriser la notif vue

// ── Image fallback + retry automatique (toutes les 15 min) ──
const IMG_RETRY_MS = 15 * 60 * 1000; // 15 minutes
const IMG_FALLBACK = "data:image/svg+xml," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">' +
    '<rect width="800" height="450" fill="#1a1a1a"/>' +
    '<text x="400" y="180" text-anchor="middle" font-family="serif" font-size="60" fill="#d4af37">✝</text>' +
    '<text x="400" y="240" text-anchor="middle" font-family="serif" font-size="18" fill="#d4af37" opacity="0.8">Image en cours de chargement…</text>' +
    '<text x="400" y="270" text-anchor="middle" font-family="serif" font-size="14" fill="#d4af37" opacity="0.5">Actualisation automatique en cours</text>' +
    '</svg>'
);

function handleImageError(img) {
    // Sauvegarde l'URL originale (une seule fois)
    if (!img.dataset.originalSrc) img.dataset.originalSrc = img.src;
    // Affiche l'image de remplacement
    img.src = IMG_FALLBACK;
    // Ne pas relancer un timer s'il en existe déjà un
    if (img.dataset.retryId) return;
    // Réessaye toutes les 15 minutes
    const retryId = setInterval(() => {
        const test = new Image();
        test.onload = () => {
            img.src = img.dataset.originalSrc;
            clearInterval(Number(img.dataset.retryId));
            delete img.dataset.retryId;
        };
        // En cas d'échec, on ne fait rien — le prochain intervalle réessayera
        test.src = img.dataset.originalSrc + (img.dataset.originalSrc.includes('?') ? '&' : '?') + 'retry=' + Date.now();
    }, IMG_RETRY_MS);
    img.dataset.retryId = retryId;
}

// Génère une empreinte courte du communiqué (60 premiers caractères normalisés)
// Si le texte change → empreinte différente → badge "1" réapparaît
function communiqueEmpreinte(texte) {
    return String(texte || '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

const CACHE_KEY = 'emmanuel_data_v3';
const CACHE_TTL = 15 * 60 * 1000;
const FAVORITES_KEY = 'emmanuel_favorite_messages_v1';
let messagesFavoris = new Set();

function dateAujourdhuiWAT(date = new Date()) {
    return date.toLocaleDateString('sv-SE', { timeZone: 'Africa/Lagos' });
}

function cleMoisJour(date) {
    return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
        ? date.slice(5, 10)
        : '';
}

function estAnneeBissextile(annee) {
    return (annee % 4 === 0 && annee % 100 !== 0) || annee % 400 === 0;
}

function numeroMois(date) {
    const cle = cleMoisJour(date);
    return cle ? Number(cle.slice(0, 2)) : 0;
}

function trierParMoisJourDecroissant(a, b) {
    const cleA = cleMoisJour(a && a.date);
    const cleB = cleMoisJour(b && b.date);
    if (cleA !== cleB) return cleB.localeCompare(cleA);
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return (Number(b.id) || 0) - (Number(a.id) || 0);
}

function selectMessagesPublies(messages, aujourdhui = dateAujourdhuiWAT()) {
    const cleAujourdhui = cleMoisJour(aujourdhui);
    if (!cleAujourdhui) return [];

    const annee = Number(aujourdhui.slice(0, 4));
    const bissextile = estAnneeBissextile(annee);
    const vus = new Set();

    return (Array.isArray(messages) ? messages : [])
        .filter(msg => {
            if (!msg || typeof msg.date !== 'string') return false;
            const cle = cleMoisJour(msg.date);
            if (!cle || cle > cleAujourdhui) return false;
            if (cle === '02-29' && !bissextile) return false;
            return true;
        })
        .sort((a, b) => {
            if (a.date !== b.date) return b.date.localeCompare(a.date);
            return (Number(b.id) || 0) - (Number(a.id) || 0);
        })
        .filter(msg => {
            const cle = cleMoisJour(msg.date);
            if (vus.has(cle)) return false;
            vus.add(cle);
            return true;
        })
        .sort(trierParMoisJourDecroissant);
}

// ── Nouvel An perpétuel (règle jour+mois, aucune année codée en dur) ──
const NOUVEL_AN_FERME_KEY = 'emmanuel_voeux_ferme_v1';

function estPeriodeVoeux(date = dateAujourdhuiWAT()) {
    const cle = cleMoisJour(date);
    return cle === '12-31' || cle === '01-01';
}

function trouverMessageParCleJour(messages, date = dateAujourdhuiWAT()) {
    const cle = cleMoisJour(date);
    if (!cle) return null;
    return (Array.isArray(messages) ? messages : [])
        .find(msg => msg && cleMoisJour(msg.date) === cle) || null;
}

function voeuxFermesLe(date) {
    try {
        return localStorage.getItem(NOUVEL_AN_FERME_KEY) === date;
    } catch (e) {
        return false;
    }
}

function bandeauVoeuxDoitEtreVisible(date = dateAujourdhuiWAT()) {
    return estPeriodeVoeux(date) && !voeuxFermesLe(date);
}

function fermerBandeauVoeux() {
    const aujourdhui = dateAujourdhuiWAT();
    try {
        localStorage.setItem(NOUVEL_AN_FERME_KEY, aujourdhui);
    } catch (e) { /* stockage indisponible : le bandeau se masque pour la page */ }
    const bandeau = document.getElementById('newyear-banner');
    if (bandeau) bandeau.hidden = true;
}

function allerMessageVoeux(id) {
    const recherche = document.getElementById('searchInput');
    if (recherche && recherche.value) {
        effacerRechercheAccueil();
    } else if (!document.getElementById('card-' + id)) {
        afficherAccueil();
    }
    const card = document.getElementById('card-' + id);
    if (!card) return;
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    card.classList.remove('newyear-highlight');
    void card.offsetWidth;
    card.classList.add('newyear-highlight');
    setTimeout(() => card.classList.remove('newyear-highlight'), 2400);
}

function rafraichirBandeauVoeux() {
    const bandeau = document.getElementById('newyear-banner');
    if (!bandeau) return;
    const aujourdhui = dateAujourdhuiWAT();
    if (!bandeauVoeuxDoitEtreVisible(aujourdhui)) {
        bandeau.hidden = true;
        return;
    }

    const tr = translations[currentLang] || translations.fr;
    const texte = document.getElementById('newyear-banner-text');
    if (texte) texte.textContent = tr.newyearBanner;
    const boutonFermer = document.getElementById('newyear-banner-close');
    if (boutonFermer) {
        boutonFermer.setAttribute('aria-label', tr.newyearClose);
        boutonFermer.title = tr.newyearClose;
    }

    const actions = document.getElementById('newyear-banner-actions');
    const cta = document.getElementById('newyear-banner-cta');
    const boutonCarte = document.getElementById('newyear-banner-card');
    const messageJour = trouverMessageParCleJour(tousLesMessages, aujourdhui);

    if (cta) {
        if (messageJour) {
            cta.hidden = false;
            cta.textContent = tr.newyearCta;
            cta.onclick = () => allerMessageVoeux(messageJour.id);
        } else {
            cta.hidden = true;
            cta.textContent = '';
            cta.onclick = null;
        }
    }

    const estPremierJanvier = cleMoisJour(aujourdhui) === '01-01';
    if (boutonCarte) {
        if (estPremierJanvier && messageJour && cleMoisJour(messageJour.date) === '01-01') {
            boutonCarte.hidden = false;
            boutonCarte.textContent = tr.newyearCardBtn;
            boutonCarte.onclick = () => ouvrirCarteNouvelAn(messageJour.id);
        } else {
            boutonCarte.hidden = true;
            boutonCarte.textContent = '';
            boutonCarte.onclick = null;
        }
    }

    if (actions) actions.hidden = (!cta || cta.hidden) && (!boutonCarte || boutonCarte.hidden);
    bandeau.hidden = false;
}

function formaterDateAffichage(date, lang) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
    if (!match) return String(date || '');
    const [, annee, mois, jour] = match;
    if (lang === 'en') return `${Number(mois)}/${Number(jour)}/${annee}`;
    if (lang === 'es') return `${Number(jour)}/${Number(mois)}/${annee}`;
    return `${jour}/${mois}/${annee}`;
}

const moisNoms = {
    fr: ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"],
    en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
    es: ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"]
};

const translations = {
    fr: {
        welcome: "Bienvenue à EMMANUEL",
        intro: "La Lumière qui éclaire chaque pas sur le chemin de la Vie.",
        searchPlaceholder: "Rechercher un message...",
        archiveBtn: "📂 Consulter les Archives",
        archiveBtnClose: "❌ Fermer les Archives",
        shareBtn: "📤 Partager",
        copied: "✨ Lien copié !",
        published: "Publié le",
        statTitle: "COMMUNAUTÉ EMMANUEL",
        statSub: "✨ Lecteurs par pays et vues ✨",
        backList: "⬅ Retour",
        scrollTop: "Retour en haut",
        scrollBottom: "Aller en bas",
        help: "Besoin d'aide ?",
        update: "Le compteur s'actualise toutes les 15 min",
        selectTheme: "Choisir une thématique...",
        contactTitle: "Nous contacter",
        contactSubtitle: "La porte est toujours ouverte.",
        contactWa: "+237 678 356 844",
        contactClose: "Fermer",
        tipBoucle: "Répéter ce message",
        tipContinue: "Lecture enchaînée",
        tipScroll: "Défiler avec l'audio",
        archiveChrono: "📅 Chronologie",
        archiveTheme: "📂 Thématiques",
        shareTitle: "Partager la Parole",
        shareCancel: "Annuler",
        notifTitle: "📢 COMMUNICATIONS",
        notifHide: "Masquer",
        labelNotif: "Notifications",
        labelContact: "Contacts",
        favoriteAdd: "J'aime",
        favoriteRemove: "Retirer des favoris",
        favoritesOpen: "Mes favoris",
        favoritesTitle: "Mes messages favoris",
        favoritesEmpty: "Tu n'as pas encore de message favori.",
        favoritesBack: "⬅ Retour aux favoris",
        favoritesSaveError: "Impossible d'enregistrer les favoris sur cet appareil.",
        tousBtn: "Tout afficher",
        reduireBtn: "Réduire",
        newyearBanner: "✨ Bonne et heureuse année ! Chaque matin, une manne nouvelle.",
        newyearClose: "Fermer le bandeau de vœux",
        newyearCta: "Lire le message du jour",
        newyearCardBtn: "🖼 Carte du 1er janvier",
        newyearCardTitle: "Carte du 1er janvier",
        newyearCardAlt: "Carte de vœux du 1er janvier",
        newyearCardShare: "Partager l'image",
        newyearCardDownload: "Télécharger l'image",
        newyearCardCopy: "Copier le texte",
        newyearCardCopied: "✨ Texte copié !",
        newyearCardHint: "Pour Facebook, partage le lien ou télécharge l'image pour l'attacher à ta publication.",
        newyearCardShareUnavailable: "Le partage d'image n'est pas disponible sur cet appareil : télécharge l'image.",
        newyearCardGreeting: "Chaque matin, une manne nouvelle.\nQue le Seigneur renouvelle tes forces jour après jour,\net que Sa parole éclaire chacun de tes pas.\nBonne et heureuse année !\nEmmanuel, Dieu avec nous"
    },
    en: {
        welcome: "Welcome to EMMANUEL",
        intro: "The Light that guides every step on the path of Life.",
        searchPlaceholder: "Search for a message...",
        archiveBtn: "📂 View Archives",
        archiveBtnClose: "❌ Close Archives",
        shareBtn: "📤 Share",
        copied: "✨ Link copied!",
        published: "Published on",
        statTitle: "EMMANUEL COMMUNITY",
        statSub: "✨ Readers by country and views ✨",
        backList: "⬅ Back",
        scrollTop: "Back to top",
        scrollBottom: "Go to bottom",
        help: "Need help?",
        update: "The counter updates every 15 min",
        selectTheme: "Choose a theme...",
        contactTitle: "Contact us",
        contactSubtitle: "The door is always open.",
        contactWa: "+237 678 356 844",
        contactClose: "Close",
        tipBoucle: "Repeat this message",
        tipContinue: "Chained playback",
        tipScroll: "Scroll with audio",
        archiveChrono: "📅 Chronology",
        archiveTheme: "📂 Themes",
        shareTitle: "Share the Word",
        shareCancel: "Cancel",
        notifTitle: "📢 COMMUNICATIONS",
        notifHide: "Hide",
        labelNotif: "Notifications",
        labelContact: "Contacts",
        favoriteAdd: "Like",
        favoriteRemove: "Remove from favorites",
        favoritesOpen: "My favorites",
        favoritesTitle: "My favorite messages",
        favoritesEmpty: "You don't have any favorite messages yet.",
        favoritesBack: "⬅ Back to favorites",
        favoritesSaveError: "Favorites could not be saved on this device.",
        tousBtn: "Show all",
        reduireBtn: "Reduce",
        newyearBanner: "✨ Happy New Year! Every morning brings fresh manna.",
        newyearClose: "Close the New Year banner",
        newyearCta: "Read today's message",
        newyearCardBtn: "🖼 January 1 card",
        newyearCardTitle: "January 1 card",
        newyearCardAlt: "New Year greeting card for January 1",
        newyearCardShare: "Share image",
        newyearCardDownload: "Download image",
        newyearCardCopy: "Copy text",
        newyearCardCopied: "✨ Text copied!",
        newyearCardHint: "For Facebook, share the link or download the image to attach it to your post.",
        newyearCardShareUnavailable: "Image sharing is not available on this device: download the image.",
        newyearCardGreeting: "Every morning, a new manna.\nMay the Lord renew your strength day after day,\nand may His word light each of your steps.\nHappy and blessed New Year!\nEmmanuel, God with us"
    },
    es: {
        welcome: "Bienvenido a EMMANUEL",
        intro: "La Luz que ilumina cada paso en el camino de la Vida.",
        searchPlaceholder: "Buscar un mensaje...",
        archiveBtn: "📂 Consultar Archivos",
        archiveBtnClose: "❌ Cerrar Archivos",
        shareBtn: "📤 Compartir",
        copied: "✨ ¡Enlace copiado!",
        published: "Publicado el",
        statTitle: "COMUNIDAD EMMANUEL",
        statSub: "✨ Lectores por país y vistas ✨",
        backList: "⬅ Volver",
        scrollTop: "Volver arriba",
        scrollBottom: "Ir abajo",
        help: "¿Necesitas ayuda?",
        update: "El contador se actualiza cada 15 min",
        selectTheme: "Elegir un tema...",
        contactTitle: "Contáctenos",
        contactSubtitle: "La puerta siempre está abierta.",
        contactWa: "+237 678 356 844",
        contactClose: "Cerrar",
        tipBoucle: "Repetir este mensaje",
        tipContinue: "Reproducción encadenada",
        tipScroll: "Desplazar con el audio",
        archiveChrono: "📅 Cronología",
        archiveTheme: "📂 Temáticas",
        shareTitle: "Compartir la Palabra",
        shareCancel: "Cancelar",
        notifTitle: "📢 COMUNICACIONES",
        notifHide: "Ocultar",
        labelNotif: "Notificaciones",
        labelContact: "Contactos",
        favoriteAdd: "Me gusta",
        favoriteRemove: "Quitar de favoritos",
        favoritesOpen: "Mis favoritos",
        favoritesTitle: "Mis mensajes favoritos",
        favoritesEmpty: "Todavía no tienes mensajes favoritos.",
        favoritesBack: "⬅ Volver a favoritos",
        favoritesSaveError: "No se pudieron guardar los favoritos en este dispositivo.",
        tousBtn: "Ver todos",
        reduireBtn: "Reducir",
        newyearBanner: "✨ ¡Feliz Año Nuevo! Cada mañana, un maná nuevo.",
        newyearClose: "Cerrar el banner de Año Nuevo",
        newyearCta: "Leer el mensaje del día",
        newyearCardBtn: "🖼 Tarjeta del 1 de enero",
        newyearCardTitle: "Tarjeta del 1 de enero",
        newyearCardAlt: "Tarjeta de felicitación del 1 de enero",
        newyearCardShare: "Compartir la imagen",
        newyearCardDownload: "Descargar la imagen",
        newyearCardCopy: "Copiar el texto",
        newyearCardCopied: "✨ ¡Texto copiado!",
        newyearCardHint: "Para Facebook, comparte el enlace o descarga la imagen para adjuntarla a tu publicación.",
        newyearCardShareUnavailable: "Compartir la imagen no está disponible en este dispositivo: descarga la imagen.",
        newyearCardGreeting: "Cada mañana, un maná nuevo.\nQue el Señor renueve tus fuerzas día tras día,\ny que Su palabra ilumine cada uno de tus pasos.\n¡Feliz y bendecido Año Nuevo!\nEmmanuel, Dios con nosotros"
    }
};

function t(msg, champ) {
    if (currentLang === 'en' && msg[champ + '_en']) return msg[champ + '_en'];
    return msg[champ];
}

// Cache des traductions espagnoles en mémoire
const esCache = {};

async function traduireES(texte, cacheKey) {
    if (!texte) return '';
    if (esCache[cacheKey]) return esCache[cacheKey];
    try {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=fr&tl=es&dt=t&q=${encodeURIComponent(texte)}`;
        const res = await fetch(url);
        const data = await res.json();
        const traduit = data[0].map(chunk => chunk[0]).join('');
        esCache[cacheKey] = traduit;
        return traduit;
    } catch (e) {
        return texte; // En cas d'erreur, on retourne le texte original
    }
}

async function tES(msg, champ) {
    const source = msg[champ + '_en'] || msg[champ];
    const cacheKey = `${msg.id}_${champ}`;
    return await traduireES(source, cacheKey);
}

function encodeTexte(str) { return encodeURIComponent(str); }
function decodeTexte(str) { return decodeURIComponent(str); }

function afficherToast(msg) {
    const toast = document.getElementById('toast');
    toast.innerText = msg;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 3000);
}

function chargerFavoris() {
    try {
        const saved = JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]');
        if (!Array.isArray(saved)) throw new Error('Le format des favoris enregistrés est invalide.');
        messagesFavoris = new Set(saved.filter(Number.isSafeInteger));
    } catch (err) {
        console.error("Erreur lors du chargement des favoris:", err);
        messagesFavoris = new Set();
    }
}

async function fetchData() {
    const aujourdhui = dateAujourdhuiWAT();
    try {
        const cached = localStorage.getItem(CACHE_KEY);
        if (cached) {
            const { ts, data } = JSON.parse(cached);
            const dateCache = dateAujourdhuiWAT(new Date(ts));
            if (Date.now() - ts < CACHE_TTL && dateCache === aujourdhui) return data;
        }
    } catch (e) { /* Mode strict/privé : ignorer localStorage */ }
    const res = await fetch('data.json?v=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    try {
        localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data }));
    } catch (e) { /* Ignorer si stockage plein ou bloqué */ }
    return data;
}

async function chargerMessages() {
    try {
        const data = await fetchData();

        if (data.communique && data.communique.trim() !== "") {
            // Stocker les 3 versions en mémoire
            communiqueData = {
                fr: data.communique,
                en: data.communique_en || data.communique,
                es: data.communique_es || data.communique
            };
            const bubble = document.getElementById('notif-bubble');
            bubble.style.display = 'flex';
            // Remet les icônes à leur position normale (bulle visible)
            document.body.classList.remove('notif-masquee');
            // Vérifie si ce communiqué a déjà été vu (mémorisé dans le localStorage)
            const dejavu = localStorage.getItem(NOTIF_SEEN_KEY);
            if (dejavu === communiqueEmpreinte(data.communique)) {
                // Même communiqué → pas de badge, icône visible mais discrète
                bubble.innerHTML = '<span style="color:white; font-size:18px;">🔔</span>';
            } else {
                // Nouveau communiqué → badge "1" visible
                bubble.innerHTML = '<span style="color:white; font-size:18px;">🔔</span><div class="notif-badge">1</div>';
            }
            afficherCommunique();
        }

        if (data.status === "standby") {
            document.body.innerHTML = `<div style="height:100vh; display:flex; flex-direction:column; justify-content:center; align-items:center; background:#1a1a1a; color:#d4af37; text-align:center; padding:20px;"><h1 style="color:#d4af37; font-size:3em; font-family:'Montserrat';">🏛️ EMMANUEL</h1><p style="font-family:'Lora'; font-size:1.5em;">Le sanctuaire est momentanément fermé pour maintenance.</p><p style="font-style:italic; opacity:0.7;">La Voix de la Vérité revient bientôt.</p></div>`;
            return;
        }

        const listeBrute = data.messages || [];
        const aujourdhui = dateAujourdhuiWAT();
        tousLesMessages = selectMessagesPublies(listeBrute, aujourdhui);
        construireIndexRechercheAccueil();

        const syslang = (navigator.language || navigator.userLanguage || 'fr').toLowerCase();
        const lang = syslang.startsWith('en') ? 'en' : syslang.startsWith('es') ? 'es' : 'fr';
        setLanguage(lang);
        genererBoutonsThemes();

        // Ouvrir directement un message si l'URL contient un hash #id
        const hash = window.location.hash.replace('#', '').trim();
        if (hash) {
            const msgCible = tousLesMessages.find(m => String(m.id) === hash);
            if (msgCible) {
                const container = document.getElementById('flux-messages');
                container.innerHTML = creerCard(msgCible, true);
                setTimeout(() => {
                    const card = document.getElementById('card-' + msgCible.id);
                    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 400);
            }
        }

        const loader = document.getElementById('loading-screen');
        if (loader) {
            const elapsed = Date.now() - window._loadStart;
            const remaining = Math.max(0, 4000 - elapsed);
            setTimeout(() => {
                loader.style.opacity = '0';
                setTimeout(() => { loader.style.display = 'none'; }, 500);
            }, remaining);
        }
    } catch (err) {
        console.error("Erreur:", err);
        if (document.getElementById('loading-screen')) document.getElementById('loading-screen').style.display = 'none';
    }
}

function setLanguage(lang) {
    currentLang = lang;
    document.documentElement.lang = lang;
    document.getElementById('btn-fr').classList.toggle('active', lang === 'fr');
    document.getElementById('btn-en').classList.toggle('active', lang === 'en');
    document.getElementById('btn-es').classList.toggle('active', lang === 'es');
    document.getElementById('welcome-txt').innerText = translations[lang].welcome;
    document.getElementById('intro-txt').innerText = translations[lang].intro;
    document.getElementById('stat-title').innerText = translations[lang].statTitle;
    document.getElementById('stat-sub').innerText = translations[lang].statSub;
    document.getElementById('label-top').innerText = translations[lang].scrollTop;
    document.getElementById('label-bottom').innerText = translations[lang].scrollBottom;
    document.getElementById('update-txt').innerHTML = translations[lang].update;
    document.getElementById('searchInput').placeholder = translations[lang].searchPlaceholder;
    document.getElementById('btn-archive').innerText = translations[lang].archiveBtn;
    document.getElementById('contact-title').innerText = translations[lang].contactTitle;
    document.getElementById('contact-subtitle').innerText = translations[lang].contactSubtitle;
    document.getElementById('contact-wa-label').innerText = translations[lang].contactWa;
    document.getElementById('contact-close-btn').innerText = translations[lang].contactClose;
    // Boutons navigation archives
    document.getElementById('nav-chrono').innerText = translations[lang].archiveChrono;
    document.getElementById('nav-theme').innerText = translations[lang].archiveTheme;
    // Modal partage
    document.getElementById('share-modal-title').innerText = translations[lang].shareTitle;
    document.getElementById('share-cancel-btn').innerText = translations[lang].shareCancel;
    // Panneau notifications
    document.getElementById('notif-title').innerText = translations[lang].notifTitle;
    document.getElementById('notif-hide-btn').innerText = translations[lang].notifHide;
    document.getElementById('label-notif').innerText = translations[lang].labelNotif;
    document.getElementById('label-contact').innerText = translations[lang].labelContact;
    document.getElementById('label-favorites').innerText = translations[lang].favoritesOpen;
    // Mettre à jour le label du bouton "Tout afficher" selon la langue
    document.getElementById('label-tous').innerText = affichageTousActif ? translations[lang].reduireBtn : translations[lang].tousBtn;
    // Mettre à jour le communiqué selon la langue
    if (communiqueData) afficherCommunique();
    document.getElementById('favorites-title').innerText = translations[lang].favoritesTitle;
    mettreAJourBoutonsFavoris();
    afficherAccueil();
    genererBoutonsMois();
    rafraichirBandeauVoeux();
}

function afficherCommunique() {
    const texte = communiqueData[currentLang] || communiqueData.fr;
    document.getElementById('notif-list').innerHTML = `
        <div class="notif-item">${texte}</div>`;
}

function switchArchiveView(view) {
    document.getElementById('view-chrono').style.display = (view === 'chrono') ? 'block' : 'none';
    document.getElementById('view-theme').style.display = (view === 'theme') ? 'block' : 'none';
    document.getElementById('nav-chrono').classList.toggle('active', view === 'chrono');
    document.getElementById('nav-theme').classList.toggle('active', view === 'theme');
    document.getElementById('titres-liste').innerHTML = '';
    document.getElementById('message-detail').innerHTML = '';
    document.querySelectorAll('.month-btn').forEach(b => b.classList.remove('active'));
    document.getElementById('themeDropdown').selectedIndex = 0;
}

function genererBoutonsThemes() {
    const select = document.getElementById('themeDropdown');
    const themes = [...new Set(tousLesMessages.map(m => m.categorie))].filter(t => t).sort();
    let options = `<option value="">-- ${translations[currentLang].selectTheme} --</option>`;
    options += themes.map(t => `<option value="${t}">📂 ${t}</option>`).join('');
    select.innerHTML = options;
}

function choisirThemeViaDropdown(theme) {
    const liste = document.getElementById('titres-liste');
    const detail = document.getElementById('message-detail');
    if (!theme) { liste.innerHTML = ''; detail.innerHTML = ''; return; }
    const vus = {};
    const uniqueResults = [];
    const sorted = tousLesMessages.filter(m => m.categorie === theme).sort(trierParMoisJourDecroissant);
    for (const msg of sorted) {
        const cleanTitle = (msg.titre || "").trim().toLowerCase();
        if (!vus[cleanTitle]) { vus[cleanTitle] = true; uniqueResults.push(msg); }
    }
    liste.innerHTML = uniqueResults.map(msg => `<div class="titre-archive-item" onclick="voirDetail(${msg.id}, 'theme', '${theme.replace(/'/g, "\\'")}')">${t(msg, 'titre')}</div>`).join('');
}

function voirDetail(id, type, val) {
    arreterLectureContinue();
    const msg = tousLesMessages.find(m => m.id === id);
    document.getElementById('titres-liste').innerHTML = '';

    if (type === 'chrono') {
        archivePlaylist = tousLesMessages.filter(m => numeroMois(m.date) === Number(val)).sort((a, b) => a.id - b.id).map(m => m.id);
        archiveContext = { type, val };
    } else {
        const vus = {};
        archivePlaylist = [];
        tousLesMessages.filter(m => m.categorie === val).sort(trierParMoisJourDecroissant).forEach(m => {
            const k = (m.titre || '').trim().toLowerCase();
            if (!vus[k]) { vus[k] = true; archivePlaylist.push(m.id); }
        });
        archiveContext = { type, val };
    }
    archivePlayIndex = archivePlaylist.indexOf(id);

    const btnRetour = type === 'chrono'
        ? `<button class="archive-main-btn" onclick="revenirChrono(${val})">${translations[currentLang].backList}</button>`
        : `<button class="archive-main-btn" onclick="revenirTheme('${val.replace(/'/g, "\\'")}')">${translations[currentLang].backList}</button>`;
    document.getElementById('message-detail').innerHTML = creerCard(msg) + btnRetour;
}

function revenirChrono(num) {
    const btn = document.querySelector(`.month-btn[data-mois="${num}"]`);
    if (!btn) return;
    btn.classList.remove('active');
    afficherTitresDuMois(num, btn);
}

function revenirTheme(th) {
    document.getElementById('themeDropdown').value = th;
    choisirThemeViaDropdown(th);
}

function ouvrirNotif() {
    const panel = document.getElementById('notif-panel');
    panel.style.display = 'flex';
    // Pas de fermeture automatique — l'utilisateur choisit : Masquer ou clic ailleurs
    // Mémorise ce communiqué comme déjà vu → retire le badge "1"
    if (communiqueData) {
        try { localStorage.setItem(NOTIF_SEEN_KEY, communiqueEmpreinte(communiqueData.fr)); } catch {}
        const bubble = document.getElementById('notif-bubble');
        bubble.innerHTML = '<span style="color:white; font-size:18px;">🔔</span>';
    }
}
function fermerPanelSeulement() {
    // Ferme le panneau SANS cacher la bulle (clic ailleurs)
    document.getElementById('notif-panel').style.display = 'none';
}
function toutMasquer() {
    // Ferme panneau ET bulle (bouton "Masquer" uniquement)
    document.getElementById('notif-panel').style.display = 'none';
    document.getElementById('notif-bubble').style.display = 'none';
    // Les icônes du dessous remontent pour combler le vide
    document.body.classList.add('notif-masquee');
}

function mettreAJourBoutonsFavoris() {
    document.querySelectorAll('[data-favorite-id]').forEach(button => {
        const isFavorite = messagesFavoris.has(Number(button.dataset.favoriteId));
        button.classList.toggle('is-favorite', isFavorite);
        button.setAttribute('aria-pressed', String(isFavorite));
        const label = translations[currentLang][isFavorite ? 'favoriteRemove' : 'favoriteAdd'];
        button.setAttribute('aria-label', label);
        button.setAttribute('data-tip', label);
        button.innerHTML = isFavorite ? '❤️' : '🤍';
    });
    document.getElementById('favorites-count').textContent = messagesFavoris.size;
}

function toggleFavori(id) {
    const messageId = Number(id);
    const wasFavorite = messagesFavoris.has(messageId);
    if (wasFavorite) messagesFavoris.delete(messageId);
    else messagesFavoris.add(messageId);

    try {
        localStorage.setItem(FAVORITES_KEY, JSON.stringify([...messagesFavoris]));
    } catch (err) {
        if (wasFavorite) messagesFavoris.add(messageId);
        else messagesFavoris.delete(messageId);
        console.error("Erreur lors de l'enregistrement des favoris:", err);
        afficherToast(translations[currentLang].favoritesSaveError);
        mettreAJourBoutonsFavoris();
        return;
    }

    mettreAJourBoutonsFavoris();
}

function afficherFavoris() {
    const section = document.getElementById('favoritesSection');
    const list = document.getElementById('favorites-list');
    document.getElementById('notif-panel').style.display = 'none';
    document.getElementById('favorite-detail').innerHTML = '';
    list.style.display = 'grid';
    list.innerHTML = tousLesMessages
        .filter(msg => messagesFavoris.has(Number(msg.id)))
        .sort(trierParMoisJourDecroissant)
        .map(msg => `<button type="button" class="titre-archive-item favorite-item" onclick="ouvrirFavori(${msg.id})">${t(msg, 'titre')}</button>`)
        .join('') || `<div class="favorites-empty">${translations[currentLang].favoritesEmpty}</div>`;
    section.style.display = 'block';
    section.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function ouvrirFavori(id) {
    const msg = tousLesMessages.find(message => Number(message.id) === Number(id));
    if (!msg) return;
    document.getElementById('favorites-list').style.display = 'none';
    document.getElementById('favorite-detail').innerHTML = `
        ${creerCard(msg)}
        <button type="button" class="archive-main-btn" onclick="revenirAuxFavoris()">${translations[currentLang].favoritesBack}</button>`;
    document.getElementById('favorite-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function revenirAuxFavoris() {
    document.getElementById('favorite-detail').innerHTML = '';
    document.getElementById('favorites-list').style.display = 'grid';
    afficherFavoris();
}

function estAudioLisible(url) {
    if (typeof url !== 'string') return false;
    const valeur = url.trim();
    return valeur !== '' && /^https:\/\//i.test(valeur);
}

function gererErreurAudio(audio) {
    if (!audio || audio.dataset.erreurAudio === '1') return;
    audio.dataset.erreurAudio = '1';
    const card = audio.closest('.message-card');
    const bloc = audio.closest('.audio-bloc');
    const statut = document.createElement('p');
    statut.className = 'audio-unavailable audio-erreur';
    statut.textContent = 'Audio indisponible pour ce message.';
    if (bloc) bloc.replaceWith(statut);
    else audio.replaceWith(statut);

    if (card && !card.querySelector('audio[src]')) {
        const controles = card.querySelector('.lecture-controls');
        if (controles) controles.remove();
        if (lectureContineActive) arreterLectureContinue();
    }
}

function jouerAudio(audio) {
    if (!audio) return;
    const lecture = audio.play();
    if (lecture && typeof lecture.catch === 'function') {
        lecture.catch((err) => {
            if (audio.error || (err && err.name === 'NotSupportedError')) {
                gererErreurAudio(audio);
            }
        });
    }
}

function creerCard(msg, isPremiere = false) {
    const dateAffichee = formaterDateAffichage(msg.date, currentLang);
    const texteOriginal = t(msg, 'texte');
    const titre = t(msg, 'titre');
    const categorie = t(msg, 'categorie');
    const texteFormate = texteOriginal.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');

    const imgHtml = msg.image ? `<img src="${msg.image}" class="msg-img" loading="${isPremiere ? 'eager' : 'lazy'}" fetchpriority="${isPremiere ? 'high' : 'auto'}" alt="${titre}" data-original-src="${msg.image}" onerror="handleImageError(this)">` : '';
    const audios = [];
    if (estAudioLisible(msg.audio)) audios.push({ url: msg.audio, principal: true });
    if (estAudioLisible(msg.audio2)) audios.push({ url: msg.audio2, principal: false });
    let audioHtml = audios.map(item => {
        const classes = item.principal && isPremiere ? 'audio-premiere audio-invite' : '';
        const style = item.principal
            ? 'width:100%;height:35px;margin:15px 0;border-radius:8px;'
            : 'width:100%;height:35px;margin:5px 0 15px 0;border-radius:8px;';
        return `<div class="audio-bloc"><audio src="${item.url}" controls preload="none" style="${style}" class="${classes}" onerror="gererErreurAudio(this)"></audio></div>`;
    }).join('');
    if (!audioHtml) audioHtml = `<p class="audio-unavailable">Version audio non disponible</p>`;

    const titreEnc = encodeTexte(titre);
    const texteEnc = encodeTexte(texteOriginal);
    const idEnc = String(msg.id);
    const cardId = 'card-' + msg.id;
    const favorite = messagesFavoris.has(Number(msg.id));
    const favoriteButton = `<button type="button" class="favorite-toggle${favorite ? ' is-favorite' : ''}" data-favorite-id="${msg.id}" data-tip="${translations[currentLang][favorite ? 'favoriteRemove' : 'favoriteAdd']}" aria-label="${translations[currentLang][favorite ? 'favoriteRemove' : 'favoriteAdd']}" aria-pressed="${favorite}" onclick="toggleFavori(${msg.id})">${favorite ? '❤️' : '🤍'}</button>`;

    const boutonsLecture = audios.length ? `
        <div class="lecture-controls">
            <button class="btn-boucle" id="btn-boucle-${msg.id}" onclick="toggleBoucle('${cardId}', ${msg.id})" data-tip="${translations[currentLang].tipBoucle}">🔁</button>
            <button class="btn-continue" id="btn-continue-${msg.id}" onclick="toggleLectureContinue('${cardId}', ${msg.id})" data-tip="${translations[currentLang].tipContinue}">⏭</button>
            <button class="btn-scroll" id="btn-scroll-${msg.id}" onclick="toggleScrollSync('${cardId}', ${msg.id})" data-tip="${translations[currentLang].tipScroll}">📜</button>
        </div>` : '';
    const messageActions = `<div class="message-actions">${boutonsLecture}${favoriteButton}</div>`;
    const carteNouvelAnHtml = cleMoisJour(msg.date) === '01-01'
        ? `<button type="button" class="newyear-card-open" data-newyear-card-id="${msg.id}">${translations[currentLang].newyearCardBtn}</button>`
        : '';

    // Pour l'espagnol, on génère d'abord avec le texte FR/EN, puis on traduit en arrière-plan
    if (currentLang === 'es') {
        const html = `<div class="message-card" id="${cardId}">${imgHtml}<span class="cat-badge" id="cat-${msg.id}">${categorie}</span><h3 class="msg-title" id="tit-${msg.id}">${titre}</h3>${audioHtml}${messageActions}<div class="msg-content" id="txt-${msg.id}"><span style="color:#aaa;font-style:italic;">Traduciendo... ✨</span></div>${carteNouvelAnHtml}<button class="copy-btn" data-titre="${titreEnc}" data-texte="${texteEnc}" data-id="${idEnc}">${translations[currentLang].shareBtn}</button><span class="published-date">${translations[currentLang].published} ${dateAffichee}</span></div>`;
        // Traduction en arrière-plan
        (async () => {
            const [titreTrad, texteTrad, categorieTrad] = await Promise.all([
                tES(msg, 'titre'),
                tES(msg, 'texte'),
                tES(msg, 'categorie')
            ]);
            const elTit = document.getElementById('tit-' + msg.id);
            const elTxt = document.getElementById('txt-' + msg.id);
            const elCat = document.getElementById('cat-' + msg.id);
            if (elTit) elTit.innerHTML = titreTrad;
            if (elCat) elCat.innerHTML = categorieTrad;
            if (elTxt) elTxt.innerHTML = texteTrad.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
        })();
        return html;
    }

    return `<div class="message-card" id="${cardId}">${imgHtml}<span class="cat-badge">${categorie}</span><h3 class="msg-title">${titre}</h3>${audioHtml}${messageActions}<div class="msg-content">${texteFormate}</div>${carteNouvelAnHtml}<button class="copy-btn" data-titre="${titreEnc}" data-texte="${texteEnc}" data-id="${idEnc}">${translations[currentLang].shareBtn}</button><span class="published-date">${translations[currentLang].published} ${dateAffichee}</span></div>`;
}

function demarrerScrollSync(card, audio) {
    arreterScrollSync();
    // Ne pas démarrer si le bouton scroll est désactivé pour cette carte
    const cardId = card.id;
    const msgId = cardId.replace('card-', '');
    const btnScroll = document.getElementById('btn-scroll-' + msgId);
    if (btnScroll && !btnScroll.classList.contains('actif')) return;

    scrollCard = card;
    scrollAudio = audio;
    const contenu = card.querySelector('.msg-content');
    if (!contenu) return;

    function boucle() {
        if (!scrollAudio || scrollAudio.paused || scrollAudio.ended) return;
        const dur = scrollAudio.duration;
        if (!dur || isNaN(dur)) { scrollRAF = requestAnimationFrame(boucle); return; }
        const scrollable = contenu.scrollHeight - contenu.clientHeight;
        if (scrollable <= 0) return;
        contenu.scrollTop = (scrollAudio.currentTime / dur) * scrollable;
        scrollRAF = requestAnimationFrame(boucle);
    }

    card.classList.add('scroll-actif');
    audio.addEventListener('seeked', () => {
        if (audio.currentTime < 1) contenu.scrollTop = 0;
    });
    scrollRAF = requestAnimationFrame(boucle);
}

function toggleScrollSync(cardId, msgId) {
    const card = document.getElementById(cardId);
    if (!card) return;
    const audio = card.querySelector('audio');
    const btnScroll = document.getElementById('btn-scroll-' + msgId);
    const estActif = btnScroll.classList.contains('actif');
    if (estActif) {
        btnScroll.classList.remove('actif');
        arreterScrollSync();
    } else {
        btnScroll.classList.add('actif');
        // Si un audio est en cours, calculer la position actuelle et démarrer
        if (audio && !audio.paused && !audio.ended) {
            demarrerScrollSync(card, audio);
        }
    }
}

async function activerWakeLock() {
    if ('wakeLock' in navigator) {
        try { wakeLock = await navigator.wakeLock.request('screen'); } catch(e) {}
    }
}

function libererWakeLock() {
    if (wakeLock) { wakeLock.release(); wakeLock = null; }
}

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        rafraichirBandeauVoeux();
        const audios = document.querySelectorAll('audio');
        const enCours = [...audios].some(a => !a.paused);
        if (enCours) activerWakeLock(); else libererWakeLock();
    }
});

function attacherWakeLockAudio(audio) {
    audio.addEventListener('play', activerWakeLock);
    audio.addEventListener('pause', libererWakeLock);
    audio.addEventListener('ended', libererWakeLock);
}

const _wakeLockObserver = new MutationObserver(mutations => {
    for (const m of mutations)
        for (const node of m.addedNodes)
            if (node.nodeName === 'AUDIO') attacherWakeLockAudio(node);
            else if (node.querySelectorAll) node.querySelectorAll('audio').forEach(attacherWakeLockAudio);
});
_wakeLockObserver.observe(document.body, { childList: true, subtree: true });

function arreterScrollSync() {
    if (scrollRAF) { cancelAnimationFrame(scrollRAF); scrollRAF = null; }
    if (scrollCard) { scrollCard.classList.remove('scroll-actif'); scrollCard = null; }
    scrollAudio = null;
}

function toggleBoucle(cardId, msgId) {
    const card = document.getElementById(cardId);
    if (!card) return;
    const audio = card.querySelector('audio');
    if (!audio) return;
    const btnBoucle = document.getElementById('btn-boucle-' + msgId);
    const btnContinue = document.getElementById('btn-continue-' + msgId);
    const estActif = btnBoucle.classList.contains('actif');
    if (estActif) {
        audio.loop = false;
        btnBoucle.classList.remove('actif');
        arreterScrollSync();
    } else {
        if (btnContinue.classList.contains('actif')) arreterLectureContinue();
        audio.loop = true;
        btnBoucle.classList.add('actif');
        jouerAudio(audio);
        activerWakeLock();
        audio.addEventListener('pause', () => { arreterScrollSync(); libererWakeLock(); }, { once: true });
        demarrerScrollSync(card, audio);
    }
}

function toggleLectureContinue(cardId, msgId) {
    const card = document.getElementById(cardId);
    if (!card) return;
    const audio = card.querySelector('audio');
    if (!audio) return;
    const btnContinue = document.getElementById('btn-continue-' + msgId);
    const btnBoucle = document.getElementById('btn-boucle-' + msgId);
    const estActif = btnContinue.classList.contains('actif');
    if (estActif) {
        arreterLectureContinue();
    } else {
        if (btnBoucle.classList.contains('actif')) {
            audio.loop = false;
            btnBoucle.classList.remove('actif');
        }
        lectureContineActive = true;
        btnContinue.classList.add('actif');
        const idsFlux = [...document.querySelectorAll('#flux-messages .message-card')].map(c => parseInt(c.id.replace('card-', '')));
        const sorted = [...tousLesMessages].sort((a, b) => {
            if (a.categorie < b.categorie) return -1;
            if (a.categorie > b.categorie) return 1;
            return a.id - b.id;
        });
        archivePlaylist = sorted.filter(m => !idsFlux.includes(m.id)).map(m => m.id);
        archivePlayIndex = -1;
        archiveContext = { type: 'chrono', val: 0 };
        audio.addEventListener('ended', surFinAudio, { once: true });
        audio.currentTime = 0;
        jouerAudio(audio);
        activerWakeLock();
        demarrerScrollSync(card, audio);
    }
}

function surFinAudio() {
    if (!lectureContineActive) return;

    // Mode archive
    if (archivePlaylist.length > 0 && archivePlayIndex >= 0) {
        let nextIndex = archivePlayIndex + 1;
        while (nextIndex < archivePlaylist.length) {
            const nextMsg = tousLesMessages.find(m => m.id === archivePlaylist[nextIndex]);
            if (nextMsg && nextMsg.audio) break;
            nextIndex++;
        }
        if (nextIndex >= archivePlaylist.length) { arreterLectureContinue(); return; }
        archivePlayIndex = nextIndex;
        const nextMsg = tousLesMessages.find(m => m.id === archivePlaylist[nextIndex]);
        const { type, val } = archiveContext;
        const btnRetour = type === 'chrono'
            ? `<button class="archive-main-btn" onclick="revenirChrono(${val})">${translations[currentLang].backList}</button>`
            : `<button class="archive-main-btn" onclick="revenirTheme('${val.replace(/'/g, "\\'")}')">${translations[currentLang].backList}</button>`;
        document.getElementById('message-detail').innerHTML = creerCard(nextMsg) + btnRetour;
        // Ouvrir la section archives si elle est fermée
        document.getElementById('archiveSection').style.display = 'block';
        document.getElementById('message-detail').scrollIntoView({ behavior: 'smooth' });
        const audio = document.getElementById('card-' + nextMsg.id)?.querySelector('audio');
        if (audio) {
            const btn = document.getElementById('btn-continue-' + nextMsg.id);
            if (btn) btn.classList.add('actif');
            const btnScroll = document.getElementById('btn-scroll-' + nextMsg.id);
            if (btnScroll) btnScroll.classList.add('actif');
            audio.addEventListener('ended', surFinAudio, { once: true });
            jouerAudio(audio);
            activerWakeLock();
            const nextCard = document.getElementById('card-' + nextMsg.id);
            if (nextCard) demarrerScrollSync(nextCard, audio);
        }
        return;
    }

    // Mode flux accueil
    const container = document.getElementById('flux-messages');
    const cards = Array.from(container.querySelectorAll('.message-card'));
    if (cards.length < 2) {
        // Plus de carte suivante dans le flux, basculer vers la playlist archive
        if (archivePlaylist.length > 0) {
            surFinAudio();
        } else {
            arreterLectureContinue();
        }
        return;
    }

    cards[0].classList.add('card-sortie-haut');
    cards[1].classList.add('card-monte');

    setTimeout(() => {
        cards[0].remove();
        cards[1].classList.remove('card-monte');
        const cardsRestantes = container.querySelectorAll('.message-card');
        let audioSuivant = null;
        for (const c of cardsRestantes) {
            const a = c.querySelector('audio');
            if (a) { audioSuivant = a; break; }
        }
        if (audioSuivant) {
            const cardSuivante = audioSuivant.closest('.message-card');
            cardSuivante?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            const msgIdSuivant = cardSuivante?.id?.replace('card-', '');
            if (msgIdSuivant) {
                const btnC = document.getElementById('btn-continue-' + msgIdSuivant);
                if (btnC) btnC.classList.add('actif');
                const btnS = document.getElementById('btn-scroll-' + msgIdSuivant);
                if (btnS) btnS.classList.add('actif');
            }
            audioSuivant.addEventListener('ended', surFinAudio, { once: true });
            jouerAudio(audioSuivant);
            activerWakeLock();
            if (cardSuivante) demarrerScrollSync(cardSuivante, audioSuivant);
        } else {
            arreterLectureContinue();
        }
    }, 500);
}

function arreterLectureContinue() {
    lectureContineActive = false;
    archivePlaylist = [];
    archivePlayIndex = -1;
    archiveContext = null;
    arreterScrollSync();
    libererWakeLock();
    document.querySelectorAll('[id^="btn-continue-"]').forEach(b => b.classList.remove('actif'));
    document.querySelectorAll('audio').forEach(a => a.removeEventListener('ended', surFinAudio));
}

function ouvrirMenuPartage(titreEnc, texteEnc, id) {
    titrePartageTemp = decodeTexte(titreEnc);
    msgPartageTemp = decodeTexte(texteEnc).replace(/\*\*/g, '');
    idPartageTemp = id || "";
    document.getElementById('modalOverlay').style.display = 'block';
    document.getElementById('shareModal').style.display = 'block';
}

function fermerPartage() {
    document.getElementById('modalOverlay').style.display = 'none';
    document.getElementById('shareModal').style.display = 'none';
}

function actionPartage(type) {
    const baseUrl = "https://emmanuel-dpv.pages.dev";
    const urlMessage = idPartageTemp ? `${baseUrl}/message/${idPartageTemp}` : baseUrl;
    const messageComplet = `${titrePartageTemp}\n\n${msgPartageTemp}\n\nLire la suite : ${urlMessage}`;
    if (type === 'wa') { const w = window.open("https://api.whatsapp.com/send?text=" + encodeURIComponent(messageComplet), '_blank'); if (w) w.opener = null; }
    else if (type === 'fb') { const w = window.open("https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(urlMessage), '_blank'); if (w) w.opener = null; }
    else if (type === 'mail') window.location.href = `mailto:?subject=${encodeURIComponent(titrePartageTemp)}&body=${encodeURIComponent(messageComplet)}`;
    else if (type === 'copy') {
        navigator.clipboard.writeText(urlMessage);
        afficherToast(translations[currentLang].copied);
    }
    else if (type === 'pdf') { fermerPartage(); telechargerPDF(); return; }
    else if (type === 'image') { fermerPartage(); telechargerImage(); return; }
    fermerPartage();
}

// ── Chargement dynamique des librairies PDF / Image (uniquement au besoin) ──
const JSPDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
const HTML2CANVAS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';

function chargerScript(url) {
    return new Promise((resolve, reject) => {
        if (document.querySelector(`script[src="${url}"]`)) { resolve(); return; }
        const s = document.createElement('script');
        s.src = url;
        s.onload = resolve;
        s.onerror = reject;
        document.head.appendChild(s);
    });
}

async function telechargerPDF() {
    try {
        await chargerScript(JSPDF_URL);
    } catch {
        afficherToast('Impossible de charger la librairie PDF. Vérifie ta connexion.');
        return;
    }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const margeG = 20, margeD = 20, largeur = 210 - margeG - margeD;
    const couleurOr = [212, 175, 55];
    const couleurNoir = [26, 26, 26];
    const couleurGris = [100, 100, 100];

    // Fond blanc
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, 210, 297, 'F');

    // Bandeau supérieur doré
    doc.setFillColor(...couleurOr);
    doc.rect(0, 0, 210, 18, 'F');

    // Nom de la congrégation
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    doc.text('EMMANUEL — DPV', 105, 11, { align: 'center' });

    // Ligne décorative sous le bandeau
    doc.setDrawColor(...couleurOr);
    doc.setLineWidth(0.5);
    doc.line(margeG, 22, 210 - margeD, 22);

    // Titre du message
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(...couleurNoir);
    const lignesTitre = doc.splitTextToSize(titrePartageTemp.toUpperCase(), largeur);
    doc.text(lignesTitre, 105, 34, { align: 'center' });

    // Ligne séparatrice sous le titre
    const hauteurTitre = 34 + lignesTitre.length * 7;
    doc.setDrawColor(...couleurOr);
    doc.setLineWidth(0.3);
    doc.line(margeG, hauteurTitre + 3, 210 - margeD, hauteurTitre + 3);

    // Texte du message
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(...couleurNoir);
    const texteNettoye = msgPartageTemp.replace(/\*\*/g, '');
    const lignesTexte = doc.splitTextToSize(texteNettoye, largeur);
    let curseur = hauteurTitre + 12;
    lignesTexte.forEach(ligne => {
        if (curseur > 270) {
            doc.addPage();
            curseur = 20;
        }
        doc.text(ligne, margeG, curseur);
        curseur += 6;
    });

    // Bas de page
    doc.setDrawColor(...couleurOr);
    doc.setLineWidth(0.5);
    doc.line(margeG, 282, 210 - margeD, 282);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(...couleurGris);
    doc.text('emmanuel-dpv.pages.dev', 105, 288, { align: 'center' });

    const nomFichier = titrePartageTemp.replace(/[^a-zA-Z0-9\u00C0-\u024F ]/g, '').trim().replace(/\s+/g, '_').slice(0, 50) || 'message';
    doc.save(`${nomFichier}.pdf`);
}

function telechargerImage() {
    chargerScript(HTML2CANVAS_URL).then(() => {
    // Créer une carte visuelle hors écran
    const carte = document.createElement('div');
    carte.style.cssText = `
        position:fixed; left:-9999px; top:0;
        width:540px; min-height:960px;
        background: linear-gradient(160deg, #1a1a1a 0%, #2d2410 50%, #1a1a1a 100%);
        display:flex; flex-direction:column; align-items:center; justify-content:center;
        padding:60px 40px; box-sizing:border-box; font-family:'Montserrat',sans-serif;
    `;

    carte.innerHTML = `
        <div style="color:#d4af37;font-size:11px;font-weight:900;letter-spacing:3px;text-transform:uppercase;margin-bottom:30px;opacity:0.8;">EMMANUEL — DPV</div>
        <div style="width:40px;height:2px;background:#d4af37;margin-bottom:30px;"></div>
        <div style="color:#ffffff;font-size:20px;font-weight:900;text-align:center;text-transform:uppercase;letter-spacing:1px;line-height:1.4;margin-bottom:30px;">${titrePartageTemp}</div>
        <div style="width:40px;height:2px;background:#d4af37;margin-bottom:30px;"></div>
        <div style="color:#e8e8e8;font-size:13px;line-height:1.9;text-align:center;max-width:440px;">${msgPartageTemp.replace(/\*\*(.*?)\*\*/g, '<strong style="color:#d4af37;">$1</strong>').replace(/\n/g, '<br>')}</div>
        <div style="margin-top:40px;color:#d4af37;font-size:10px;letter-spacing:2px;opacity:0.7;">emmanuel-dpv.pages.dev</div>
    `;

    document.body.appendChild(carte);

    html2canvas(carte, { scale: 2, useCORS: true, backgroundColor: null }).then(canvas => {
        document.body.removeChild(carte);
        const lien = document.createElement('a');
        const nomFichier = titrePartageTemp.replace(/[^a-zA-Z0-9\u00C0-\u024F ]/g, '').trim().replace(/\s+/g, '_').slice(0, 50) || 'message';
        lien.download = `${nomFichier}.png`;
        lien.href = canvas.toDataURL('image/png');
        lien.click();
    }).catch(() => {
        afficherToast('Erreur lors de la génération de l\'image.');
    });
    }).catch(() => {
        afficherToast('Impossible de charger la librairie Image. Vérifie ta connexion.');
    });
}

// ── Carte de partage du 1er janvier (Canvas pur, vœux validés) ──
const etatCarteNouvelAn = {
    blob: null,
    urlApercu: null,
    fichier: null,
    msg: null,
    titreEffectif: '',
    texteEffectif: '',
    textePartage: '',
    urlMessage: '',
    nomFichier: '',
    jeton: 0
};

function lireCouleurNY(nomVariable, fallback) {
    try {
        const valeur = getComputedStyle(document.documentElement).getPropertyValue(nomVariable).trim();
        return valeur || fallback;
    } catch (e) {
        return fallback;
    }
}

function hexVersRgbaNY(couleur, alpha) {
    let c = String(couleur || '').trim();
    if (/^#[0-9a-f]{3}$/i.test(c)) {
        c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
    }
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c);
    if (!m) return `rgba(0,0,0,${alpha})`;
    return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${alpha})`;
}

function decouperTexteNY(ctx, texte, largeurMax) {
    const mots = String(texte || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    if (!mots.length) return [];
    const lignes = [];
    let courante = '';
    const pousserMot = (mot) => {
        const essai = courante ? courante + ' ' + mot : mot;
        if (ctx.measureText(essai).width <= largeurMax || !courante) {
            if (!courante && ctx.measureText(mot).width > largeurMax) {
                let morceau = '';
                for (const car of Array.from(mot)) {
                    if (morceau && ctx.measureText(morceau + car).width > largeurMax) {
                        lignes.push(morceau);
                        morceau = car;
                    } else {
                        morceau += car;
                    }
                }
                courante = morceau;
            } else {
                courante = essai;
            }
        } else {
            lignes.push(courante);
            courante = mot;
        }
    };
    for (const mot of mots) pousserMot(mot);
    if (courante) lignes.push(courante);
    return lignes;
}

function tronquerDerniereLigneNY(ctx, lignes, largeurMax) {
    if (!lignes.length) return;
    let derniere = lignes[lignes.length - 1].replace(/…$/, '');
    if (ctx.measureText(derniere + '…').width <= largeurMax) {
        lignes[lignes.length - 1] = derniere + '…';
        return;
    }
    const caracteres = Array.from(derniere);
    while (caracteres.length && ctx.measureText(caracteres.join('').trimEnd() + '…').width > largeurMax) {
        caracteres.pop();
    }
    lignes[lignes.length - 1] = caracteres.join('').trimEnd() + '…';
}

function dessinerLignesCentreNY(ctx, lignes, centreX, yTop, hauteurLigne, couleur, alpha = 1) {
    ctx.save();
    ctx.fillStyle = couleur;
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lignes.forEach((ligne, i) => {
        ctx.fillText(ligne, centreX, yTop + hauteurLigne / 2 + i * hauteurLigne);
    });
    ctx.restore();
    return yTop + lignes.length * hauteurLigne;
}

function dessinerTexteEspaceNY(ctx, texte, centreX, y, espacement, couleur, alpha = 1) {
    const caracteres = Array.from(String(texte || ''));
    const largeurs = caracteres.map(c => ctx.measureText(c).width);
    const largeurTotale = largeurs.reduce((a, b) => a + b, 0) + espacement * Math.max(0, caracteres.length - 1);
    ctx.save();
    ctx.fillStyle = couleur;
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let x = centreX - largeurTotale / 2;
    caracteres.forEach((c, i) => {
        ctx.fillText(c, x, y);
        x += largeurs[i] + espacement;
    });
    ctx.restore();
}

function dessinerSeparateurNY(ctx, y, largeur, couleur) {
    const demi = largeur / 2;
    ctx.save();
    ctx.strokeStyle = hexVersRgbaNY(couleur, 0.55);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(540 - demi, y);
    ctx.lineTo(540 - 15, y);
    ctx.moveTo(540 + 15, y);
    ctx.lineTo(540 + demi, y);
    ctx.stroke();
    ctx.fillStyle = couleur;
    ctx.beginPath();
    ctx.moveTo(540, y - 6);
    ctx.lineTo(546, y);
    ctx.lineTo(540, y + 6);
    ctx.lineTo(534, y);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

function formaterDateVoeuxNY(lang, annee) {
    if (lang === 'en') return `January 1, ${annee}`;
    if (lang === 'es') return `1 de enero de ${annee}`;
    return `1er janvier ${annee}`;
}

function extraireExtraitNY(texte, maxChars = 360) {
    const propre = String(texte || '')
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/\*\*(.*?)\*\*/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
    const caracteres = Array.from(propre);
    if (caracteres.length <= maxChars) return propre;
    let coupe = caracteres.slice(0, maxChars).join('');
    const dernierEspace = coupe.lastIndexOf(' ');
    if (dernierEspace > maxChars * 0.55) coupe = coupe.slice(0, dernierEspace);
    return coupe.trimEnd() + '…';
}

function genererCarteNouvelAnCanvas(msg, titre, texte, lang, annee) {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas indisponible');

    const cFond = lireCouleurNY('--ny-carte-fond', '#111');
    const cFond2 = lireCouleurNY('--ny-carte-fond2', '#111');
    const cTexte = lireCouleurNY('--ny-carte-texte', '#fff');
    const cOr = lireCouleurNY('--ny-carte-or', '#fff');
    const cOrClair = lireCouleurNY('--ny-carte-or-clair', '#fff');
    const tr = translations[lang] || translations.fr;
    const centre = 540;
    const largeurMax = 884;

    const fond = ctx.createLinearGradient(0, 0, 1080, 1350);
    fond.addColorStop(0, cFond);
    fond.addColorStop(1, cFond2);
    ctx.fillStyle = fond;
    ctx.fillRect(0, 0, 1080, 1350);

    const halo = ctx.createRadialGradient(540, 240, 0, 540, 240, 640);
    halo.addColorStop(0, hexVersRgbaNY(cOr, 0.12));
    halo.addColorStop(1, hexVersRgbaNY(cOr, 0));
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, 1080, 1350);

    ctx.strokeStyle = hexVersRgbaNY(cOr, 0.38);
    ctx.lineWidth = 2.5;
    ctx.strokeRect(34, 34, 1012, 1282);
    ctx.strokeStyle = hexVersRgbaNY(cOr, 0.16);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(46, 46, 988, 1258);

    // Marque
    ctx.font = '700 22px Montserrat, Arial, sans-serif';
    dessinerTexteEspaceNY(ctx, 'EMMANUEL — DPV', centre, 112, 6, cOr, 0.92);

    // Date avec année courante calculée automatiquement
    ctx.font = '600 29px Montserrat, Arial, sans-serif';
    dessinerTexteEspaceNY(ctx, formaterDateVoeuxNY(lang, annee), centre, 170, 2, cOrClair, 0.95);

    // Titre du message
    const titreMaj = String(titre || '').replace(/\s+/g, ' ').trim().toUpperCase();
    let tailleTitre = 54;
    let lignesTitre = [];
    while (tailleTitre >= 34) {
        ctx.font = `900 ${tailleTitre}px Montserrat, Arial, sans-serif`;
        lignesTitre = decouperTexteNY(ctx, titreMaj, largeurMax);
        const maxLignes = tailleTitre >= 46 ? 3 : 4;
        if (lignesTitre.length <= maxLignes) break;
        tailleTitre -= 4;
    }
    if (tailleTitre < 34) {
        tailleTitre = 34;
        ctx.font = `900 ${tailleTitre}px Montserrat, Arial, sans-serif`;
        lignesTitre = decouperTexteNY(ctx, titreMaj, largeurMax);
        if (lignesTitre.length > 4) {
            lignesTitre = lignesTitre.slice(0, 4);
            tronquerDerniereLigneNY(ctx, lignesTitre, largeurMax);
        }
    }
    const hLigneTitre = Math.round(tailleTitre * 1.22);
    const yTitre = 228;
    dessinerLignesCentreNY(ctx, lignesTitre, centre, yTitre, hLigneTitre, cTexte, 1);
    let finTitre = yTitre + Math.max(1, lignesTitre.length) * hLigneTitre;

    let ySep = finTitre + 32;
    dessinerSeparateurNY(ctx, ySep, 208, cOr);

    // Texte de vœux validé, intégral, tel quel
    const lignesVoeuxTexte = String(tr.newyearCardGreeting || '')
        .split('\n')
        .map(l => l.trim())
        .filter(Boolean);
    let tailleVoeux = 33;
    let lignesVoeux = [];
    while (tailleVoeux >= 24) {
        ctx.font = `italic 500 ${tailleVoeux}px Lora, Georgia, serif`;
        lignesVoeux = [];
        let tient = true;
        for (const ligne of lignesVoeuxTexte) {
            const morceaux = decouperTexteNY(ctx, ligne, 840);
            if (morceaux.length > 1) tient = false;
            lignesVoeux.push(...morceaux);
        }
        if (tient) break;
        tailleVoeux -= 1;
    }
    if (tailleVoeux < 24) {
        tailleVoeux = 24;
        ctx.font = `italic 500 ${tailleVoeux}px Lora, Georgia, serif`;
        lignesVoeux = [];
        for (const ligne of lignesVoeuxTexte) lignesVoeux.push(...decouperTexteNY(ctx, ligne, 840));
    }
    const hLigneVoeux = Math.round(tailleVoeux * 1.55);
    const yVoeux = ySep + 30;
    for (let i = 0; i < lignesVoeux.length; i++) {
        const estDerniere = i === lignesVoeux.length - 1;
        dessinerLignesCentreNY(ctx, [lignesVoeux[i]], centre, yVoeux + i * hLigneVoeux, hLigneVoeux, estDerniere ? cOrClair : cTexte, estDerniere ? 0.98 : 1);
    }
    const finVoeux = yVoeux + lignesVoeux.length * hLigneVoeux;

    ySep = finVoeux + 24;
    dessinerSeparateurNY(ctx, ySep, 140, cOr);

    // Extrait du message : réduit si besoin, jamais les vœux
    const extrait = extraireExtraitNY(texte, 360);
    const yExtrait = ySep + 26;
    const yMaxExtrait = 1192;
    const hLigneExtrait = 39;
    const maxLignesDispo = Math.max(1, Math.floor((yMaxExtrait - yExtrait) / hLigneExtrait));
    const maxLignesExtrait = Math.min(6, maxLignesDispo);
    ctx.font = '500 26px Lora, Georgia, serif';
    let lignesExtrait = decouperTexteNY(ctx, extrait, 820);
    if (lignesExtrait.length > maxLignesExtrait) {
        lignesExtrait = lignesExtrait.slice(0, maxLignesExtrait);
        tronquerDerniereLigneNY(ctx, lignesExtrait, 820);
    }
    if (lignesExtrait.length) {
        dessinerLignesCentreNY(ctx, lignesExtrait, centre, yExtrait, hLigneExtrait, cTexte, 0.86);
    }

    // Pied de carte
    ctx.font = '700 22px Montserrat, Arial, sans-serif';
    dessinerTexteEspaceNY(ctx, 'emmanuel-dpv.pages.dev', centre, 1240, 3, cOr, 0.95);
    ctx.font = 'italic 400 19px Lora, Georgia, serif';
    dessinerLignesCentreNY(ctx, ['Pasteur Emmanuel'], centre, 1270, 28, cOrClair, 0.8);

    return canvas;
}

function canvasVersBlobNY(canvas) {
    return new Promise((resolve, reject) => {
        if (canvas.toBlob) {
            canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG vide')), 'image/png');
            return;
        }
        try {
            const data = canvas.toDataURL('image/png');
            const bin = atob(data.split(',')[1]);
            const octets = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) octets[i] = bin.charCodeAt(i);
            resolve(new Blob([octets], { type: 'image/png' }));
        } catch (e) {
            reject(e);
        }
    });
}

function nettoyerApercuCarteNouvelAn() {
    if (etatCarteNouvelAn.urlApercu) {
        URL.revokeObjectURL(etatCarteNouvelAn.urlApercu);
        etatCarteNouvelAn.urlApercu = null;
    }
}

function fermerCarteNouvelAn() {
    etatCarteNouvelAn.jeton++;
    nettoyerApercuCarteNouvelAn();
    const modal = document.getElementById('newyear-card-modal');
    const overlay = document.getElementById('newyear-card-overlay');
    const img = document.getElementById('newyear-card-img');
    if (img) { img.removeAttribute('src'); img.alt = ''; }
    if (modal) modal.hidden = true;
    if (overlay) overlay.hidden = true;
    etatCarteNouvelAn.blob = null;
    etatCarteNouvelAn.fichier = null;
    etatCarteNouvelAn.msg = null;
    etatCarteNouvelAn.textePartage = '';
    etatCarteNouvelAn.urlMessage = '';
    const retry = document.getElementById('newyear-card-share');
    if (retry) retry.hidden = true;
}

function ouvrirCarteNouvelAn(id) {
    const msg = tousLesMessages.find(m => Number(m.id) === Number(id));
    if (!msg || cleMoisJour(msg.date) !== '01-01') return;
    const modal = document.getElementById('newyear-card-modal');
    const overlay = document.getElementById('newyear-card-overlay');
    if (!modal || !overlay) return;

    const tr = translations[currentLang] || translations.fr;
    const jeton = ++etatCarteNouvelAn.jeton;
    nettoyerApercuCarteNouvelAn();
    etatCarteNouvelAn.blob = null;
    etatCarteNouvelAn.fichier = null;
    etatCarteNouvelAn.msg = msg;
    etatCarteNouvelAn.textePartage = '';
    etatCarteNouvelAn.urlMessage = '';
    etatCarteNouvelAn.titreEffectif = '';
    etatCarteNouvelAn.texteEffectif = '';

    const img = document.getElementById('newyear-card-img');
    if (img) { img.removeAttribute('src'); img.alt = tr.newyearCardAlt; }
    const titreModal = document.getElementById('newyear-card-title');
    if (titreModal) titreModal.textContent = tr.newyearCardTitle;
    const btnFermer = document.getElementById('newyear-card-close');
    if (btnFermer) btnFermer.setAttribute('aria-label', tr.contactClose);
    const btnAnnuler = document.getElementById('newyear-card-cancel');
    if (btnAnnuler) btnAnnuler.textContent = tr.shareCancel;
    const hint = document.getElementById('newyear-card-hint');
    if (hint) hint.textContent = tr.newyearCardHint;
    const btnShare = document.getElementById('newyear-card-share');
    if (btnShare) { btnShare.textContent = tr.newyearCardShare; btnShare.hidden = true; }
    const btnDownload = document.getElementById('newyear-card-download');
    if (btnDownload) btnDownload.textContent = tr.newyearCardDownload;
    const btnCopy = document.getElementById('newyear-card-copy');
    if (btnCopy) btnCopy.textContent = tr.newyearCardCopy;

    modal.hidden = false;
    overlay.hidden = false;

    (async () => {
        const annee = dateAujourdhuiWAT().slice(0, 4);
        let titre = t(msg, 'titre') || '';
        let texte = t(msg, 'texte') || '';
        if (currentLang === 'es') {
            try {
                const [titreTrad, texteTrad] = await Promise.all([tES(msg, 'titre'), tES(msg, 'texte')]);
                if (titreTrad) titre = titreTrad;
                if (texteTrad) texte = texteTrad;
            } catch (e) { /* secours : texte source */ }
        }
        try {
            if (document.fonts && document.fonts.ready) {
                try { await document.fonts.ready; } catch (e) {}
            }
            const canvas = genererCarteNouvelAnCanvas(msg, titre, texte, currentLang, annee);
            if (jeton !== etatCarteNouvelAn.jeton || modal.hidden) return;
            const blob = await canvasVersBlobNY(canvas);
            if (jeton !== etatCarteNouvelAn.jeton || modal.hidden) return;
            etatCarteNouvelAn.blob = blob;
            etatCarteNouvelAn.titreEffectif = titre;
            etatCarteNouvelAn.texteEffectif = texte;
            etatCarteNouvelAn.nomFichier = `emmanuel-voeux-1er-janvier-${annee}.png`;
            const fichier = new File([blob], etatCarteNouvelAn.nomFichier, { type: 'image/png' });
            etatCarteNouvelAn.fichier = fichier;
            const lien = `https://emmanuel-dpv.pages.dev/message/${msg.id}`;
            etatCarteNouvelAn.urlMessage = lien;
            etatCarteNouvelAn.textePartage = `${titre}\n\n${extraireExtraitNY(texte, 200)}\n\n${lien}`;
            const urlApercu = URL.createObjectURL(blob);
            etatCarteNouvelAn.urlApercu = urlApercu;
            if (img) img.src = urlApercu;
            if (btnShare) {
                const peutPartager = !!(navigator.canShare && navigator.share && navigator.canShare({ files: [fichier] }));
                btnShare.hidden = !peutPartager;
            }
        } catch (e) {
            if (jeton === etatCarteNouvelAn.jeton) {
                if (hint) hint.textContent = tr.newyearCardShareUnavailable;
            }
        }
    })();
}

async function partagerImageCarteNouvelAn() {
    const fichier = etatCarteNouvelAn.fichier;
    if (!fichier || !navigator.share) return;
    try {
        await navigator.share({
            files: [fichier],
            title: etatCarteNouvelAn.titreEffectif,
            text: etatCarteNouvelAn.textePartage
        });
    } catch (e) {
        if (e && e.name === 'AbortError') return;
        afficherToast((translations[currentLang] || translations.fr).newyearCardShareUnavailable);
    }
}

function telechargerImageCarteNouvelAn() {
    if (!etatCarteNouvelAn.blob) return;
    const url = URL.createObjectURL(etatCarteNouvelAn.blob);
    const lien = document.createElement('a');
    lien.href = url;
    lien.download = etatCarteNouvelAn.nomFichier || 'emmanuel-voeux-1er-janvier.png';
    document.body.appendChild(lien);
    lien.click();
    lien.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function partagerTexteCarteNouvelAn(type) {
    if (!etatCarteNouvelAn.textePartage) return;
    if (type === 'wa') {
        const w = window.open('https://api.whatsapp.com/send?text=' + encodeURIComponent(etatCarteNouvelAn.textePartage), '_blank');
        if (w) w.opener = null;
    } else if (type === 'fb') {
        const w = window.open('https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(etatCarteNouvelAn.urlMessage), '_blank');
        if (w) w.opener = null;
    }
}

function copierTexteCarteNouvelAn() {
    if (!etatCarteNouvelAn.textePartage) return;
    const tr = translations[currentLang] || translations.fr;
    const copier = navigator.clipboard && navigator.clipboard.writeText
        ? navigator.clipboard.writeText(etatCarteNouvelAn.textePartage)
        : Promise.reject(new Error('clipboard'));
    copier.then(() => afficherToast(tr.newyearCardCopied)).catch(() => afficherToast(tr.newyearCardCopied));
}

let affichageTousActif = false;

function toggleAffichageTous() {
    affichageTousActif = !affichageTousActif;
    const btnContainer = document.getElementById('tousLink');
    const label = document.getElementById('label-tous');
    const btnArchive = document.getElementById('btn-archive');
    const archiveSection = document.getElementById('archiveSection');
    const container = document.getElementById('flux-messages');

    if (affichageTousActif) {
        // Activer : afficher tous les messages, cacher les boutons du bas
        btnContainer.classList.add('actif');
        label.textContent = translations[currentLang].reduireBtn || 'Réduire';
        btnArchive.style.display = 'none';
        archiveSection.style.display = 'none';
        const tous = [...tousLesMessages].sort(trierParMoisJourDecroissant);
        container.innerHTML = tous.map((msg, i) => creerCard(msg, i === 0)).join('');
    } else {
        // Désactiver : retour à 3 messages, réafficher les boutons du bas
        btnContainer.classList.remove('actif');
        label.textContent = translations[currentLang].tousBtn || 'Tout afficher';
        btnArchive.style.display = '';
        afficherAccueil();
    }

    // Afficher le label puis le masquer automatiquement après 4s (mobile)
    label.style.opacity = '1';
    label.style.transform = 'translateX(0)';
    clearTimeout(window._labelTousTimer);
    window._labelTousTimer = setTimeout(() => {
        label.style.opacity = '0';
        label.style.transform = 'translateX(10px)';
    }, 4000);
}

function flashLabel(labelId) {
    const label = document.getElementById(labelId);
    if (!label) return;
    label.style.opacity = '1';
    label.style.transform = 'translateX(0)';
    clearTimeout(label._flashTimer);
    label._flashTimer = setTimeout(() => {
        label.style.opacity = '0';
        label.style.transform = 'translateX(10px)';
    }, 1000);
}

function afficherAccueil() {
    arreterLectureContinue();
    const statut = document.getElementById('search-status');
    const recherche = document.getElementById('searchInput');
    const boutonEffacer = document.getElementById('clear-search');
    if (recherche && boutonEffacer) boutonEffacer.hidden = !recherche.value;
    if (statut && recherche && !recherche.value.trim()) statut.textContent = '';
    const container = document.getElementById('flux-messages');
    const derniers = [...tousLesMessages].sort(trierParMoisJourDecroissant).slice(0, 3);
    container.innerHTML = derniers.map((msg, i) => creerCard(msg, i === 0)).join('');
}

function toggleArchives() {
    const s = document.getElementById('archiveSection');
    const btn = document.getElementById('btn-archive');
    if (s.style.display === 'block') {
        s.style.display = 'none';
        btn.innerText = translations[currentLang].archiveBtn;
    } else {
        s.style.display = 'block';
        btn.innerText = translations[currentLang].archiveBtnClose;
    }
}

function genererBoutonsMois() {
    const grid = document.getElementById('monthGrid');
    const moisCourant = Number(dateAujourdhuiWAT().slice(5, 7));
    const compteurs = new Map();
    tousLesMessages.forEach(msg => {
        const num = numeroMois(msg.date);
        if (num >= 1 && num <= 12) compteurs.set(num, (compteurs.get(num) || 0) + 1);
    });
    const moisPublies = [...compteurs.keys()]
        .filter(num => compteurs.get(num) > 0)
        .sort((a, b) => {
            if (a === moisCourant) return -1;
            if (b === moisCourant) return 1;
            return b - a;
        });
    grid.innerHTML = moisPublies.map(num => {
        const estCourant = num === moisCourant;
        const nb = compteurs.get(num);
        const badge = estCourant ? '<span class="month-badge">Ce mois-ci</span>' : '';
        const compteur = `<span class="month-count">${nb} message${nb > 1 ? 's' : ''}</span>`;
        return `<button class="month-btn${estCourant ? ' current' : ''}" data-mois="${num}" onclick="afficherTitresDuMois(${num}, this)"><span class="month-name">${moisNoms[currentLang][num - 1]}</span><span class="month-meta">${badge}${compteur}</span></button>`;
    }).join('');
}

function afficherTitresDuMois(numMois, btn) {
    const liste = document.getElementById('titres-liste');
    const detail = document.getElementById('message-detail');
    if (btn.classList.contains('active')) {
        btn.classList.remove('active');
        liste.innerHTML = '';
        detail.innerHTML = '';
        return;
    }
    document.querySelectorAll('.month-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    detail.innerHTML = '';
    const filtered = tousLesMessages.filter(msg => numeroMois(msg.date) === Number(numMois)).sort((a, b) => a.id - b.id);
    if (!filtered.length) {
        liste.innerHTML = `<div class="empty-result">Aucun message publié pour ce mois.</div>`;
        return;
    }
    liste.innerHTML = filtered.map(msg => `<div class="titre-archive-item" onclick="voirDetail(${msg.id}, 'chrono', ${numMois})">${t(msg, 'titre')}</div>`).join('');
    const premierTitre = liste.querySelector('.titre-archive-item');
    if (premierTitre) {
        const cadre = premierTitre.getBoundingClientRect();
        if (cadre.bottom <= 0 || cadre.top >= window.innerHeight) {
            const doux = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            liste.scrollIntoView({ behavior: doux ? 'smooth' : 'instant', block: 'start' });
        }
    }
}

function normaliserRechercheAccueil(valeur) {
    return String(valeur ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase('fr')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

function construireIndexRechercheAccueil() {
    indexRechercheAccueil = tousLesMessages.map(msg => ({
        msg,
        id: normaliserRechercheAccueil(msg.id),
        date: normaliserRechercheAccueil(msg.date),
        texte: normaliserRechercheAccueil([
            msg.id,
            msg.date,
            msg.titre,
            msg.titre_en,
            msg.texte,
            msg.texte_en,
            msg.categorie,
            msg.categorie_en,
            msg.theme,
            msg.theme_en
        ].join(' '))
    }));
}

function rechercherMessagesAccueil(requete) {
    const requeteNormalisee = normaliserRechercheAccueil(requete);
    if (!requeteNormalisee) return [...tousLesMessages];
    if (!indexRechercheAccueil.length && tousLesMessages.length) construireIndexRechercheAccueil();

    const requeteBrute = requete.trim();
    if (/^\d+$/.test(requeteBrute)) {
        const parId = tousLesMessages.filter(msg => Number(msg.id) === Number(requeteBrute));
        if (parId.length) return parId.sort(trierParMoisJourDecroissant);
    }

    const deuxChiffres = valeur => String(valeur).padStart(2, '0');
    let dateIso = '';
    let correspondanceDate = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(requeteBrute);
    if (correspondanceDate) {
        dateIso = `${correspondanceDate[1]}-${deuxChiffres(correspondanceDate[2])}-${deuxChiffres(correspondanceDate[3])}`;
    } else {
        correspondanceDate = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(requeteBrute);
        if (correspondanceDate) {
            dateIso = `${correspondanceDate[3]}-${deuxChiffres(correspondanceDate[2])}-${deuxChiffres(correspondanceDate[1])}`;
        }
    }
    if (dateIso) {
        return tousLesMessages
            .filter(msg => msg.date === dateIso)
            .sort(trierParMoisJourDecroissant);
    }

    const termes = requeteNormalisee.split(' ').filter(Boolean);
    return indexRechercheAccueil
        .filter(entree => termes.every(terme => entree.texte.includes(terme)))
        .map(entree => entree.msg)
        .sort(trierParMoisJourDecroissant);
}

function echapperHtmlAccueil(valeur) {
    return String(valeur ?? '').replace(/[&<>"']/g, car => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[car]));
}

function extraireExtraitRechercheAccueil(texte) {
    const propre = String(texte || '')
        .replace(/\*\*(.*?)\*\*/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
    return propre.length > 140 ? `${propre.slice(0, 139).trimEnd()}…` : propre;
}

function creerResultatRechercheAccueil(msg) {
    const date = formaterDateAffichage(msg.date, currentLang);
    const titre = t(msg, 'titre');
    const categorie = t(msg, 'categorie');
    const extrait = extraireExtraitRechercheAccueil(t(msg, 'texte'));
    const meta = categorie ? `${date} · ${categorie}` : date;
    return `<article class="search-result-item" data-id="${msg.id}">
        <button type="button" class="search-result-summary" aria-expanded="false" onclick="toggleResultatRechercheAccueil(this)">
            <span class="search-result-title">${echapperHtmlAccueil(titre)}</span>
            <span class="search-result-meta">${echapperHtmlAccueil(meta)}</span>
            <span class="search-result-excerpt">${echapperHtmlAccueil(extrait)}</span>
            <span class="search-result-toggle-label">Ouvrir ▾</span>
        </button>
        <div class="search-result-detail" hidden></div>
    </article>`;
}

function toggleResultatRechercheAccueil(button) {
    const item = button.closest('.search-result-item');
    if (!item) return;
    const detail = item.querySelector('.search-result-detail');
    const label = button.querySelector('.search-result-toggle-label');
    const ouvert = button.getAttribute('aria-expanded') === 'true';
    if (ouvert) {
        button.setAttribute('aria-expanded', 'false');
        item.classList.remove('open');
        detail.hidden = true;
        if (label) label.textContent = 'Ouvrir ▾';
        return;
    }
    if (!detail.dataset.loaded) {
        const msg = tousLesMessages.find(m => Number(m.id) === Number(item.dataset.id));
        if (!msg) return;
        detail.innerHTML = creerCard(msg);
        detail.dataset.loaded = '1';
    }
    detail.hidden = false;
    item.classList.add('open');
    button.setAttribute('aria-expanded', 'true');
    if (label) label.textContent = 'Fermer ▴';
}

function effacerRechercheAccueil() {
    clearTimeout(searchTimer);
    const recherche = document.getElementById('searchInput');
    const boutonEffacer = document.getElementById('clear-search');
    const statut = document.getElementById('search-status');
    if (recherche) {
        recherche.value = '';
        recherche.focus();
    }
    if (boutonEffacer) boutonEffacer.hidden = true;
    if (statut) statut.textContent = '';
    afficherAccueil();
}

function filtrerMessages() {
    const recherche = document.getElementById('searchInput');
    const boutonEffacer = document.getElementById('clear-search');
    if (boutonEffacer && recherche) boutonEffacer.hidden = !recherche.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
        const requeteAffichee = document.getElementById('searchInput').value.trim();
        const container = document.getElementById('flux-messages');
        const statut = document.getElementById('search-status');
        if (!normaliserRechercheAccueil(requeteAffichee)) {
            if (statut) statut.textContent = '';
            afficherAccueil();
            return;
        }
        const resultats = rechercherMessagesAccueil(requeteAffichee);
        if (!resultats.length) {
            const vide = document.createElement('div');
            vide.className = 'empty-result';
            vide.textContent = `Aucun message trouvé pour « ${requeteAffichee} ».`;
            container.replaceChildren(vide);
        } else {
            container.innerHTML = `<div class="search-results">${resultats.map(creerResultatRechercheAccueil).join('')}</div>`;
        }
        if (statut) {
            statut.textContent = `${resultats.length} résultat${resultats.length > 1 ? 's' : ''} pour « ${requeteAffichee} »`;
        }
    }, 50);
}

const REQUETE_FLOTTANTS_MOBILE = '(max-width: 600px), (max-height: 500px) and (orientation: landscape)';
let minuterieFlottants = null;

function estMobileFlottants() {
    return typeof window.matchMedia === 'function' && window.matchMedia(REQUETE_FLOTTANTS_MOBILE).matches;
}

function replierFlottantsPendantDefilement() {
    if (!estMobileFlottants()) return;
    document.body.classList.add('flottants-replies');
    clearTimeout(minuterieFlottants);
    minuterieFlottants = setTimeout(() => {
        document.body.classList.remove('flottants-replies');
    }, 800);
}

window.addEventListener('resize', () => {
    if (!estMobileFlottants()) {
        clearTimeout(minuterieFlottants);
        document.body.classList.remove('flottants-replies');
    }
});

window.onscroll = function() {
    replierFlottantsPendantDefilement();
    const scrollY = window.scrollY;
    const atBottom = (window.innerHeight + scrollY) >= document.body.scrollHeight - 50;
    document.getElementById("scrollTopLink").style.display = scrollY > 400 ? "flex" : "none";
    document.getElementById("tousLink").style.display = scrollY > 400 ? "flex" : "none";
    document.getElementById("scrollBottomLink").style.display = (scrollY > 400 && !atBottom) ? "flex" : "none";
};

document.addEventListener('DOMContentLoaded', () => {
    chargerFavoris();
    chargerMessages();
    document.addEventListener('click', e => {
        const panel = document.getElementById('notif-panel');
        const bubble = document.getElementById('notif-bubble');
        if (panel.style.display === 'flex' && !panel.contains(e.target) && !bubble.contains(e.target)) {
            fermerPanelSeulement(); // ferme le panneau, la bulle reste visible
        }
    });
});

function toggleContact() {
    const panel = document.getElementById('contact-panel');
    const overlay = document.getElementById('contact-overlay');
    const isOpen = panel.classList.contains('open');
    panel.classList.toggle('open', !isOpen);
    overlay.classList.toggle('open', !isOpen);
}

// Label au survol de la cloche
document.addEventListener('DOMContentLoaded', function() {
    const bubble = document.getElementById('notif-bubble');
    const labelNotif = document.getElementById('label-notif');
    if (bubble && labelNotif) {
        bubble.addEventListener('mouseenter', () => { labelNotif.style.opacity = '1'; labelNotif.style.transform = 'translateX(0)'; });
        bubble.addEventListener('mouseleave', () => { labelNotif.style.opacity = '0'; labelNotif.style.transform = 'translateX(6px)'; });
    }

    // Délégation des clics sur les boutons Partager (data-attributes, robuste avec textes longs)
    document.body.addEventListener('click', function(e) {
        const btnCarteNouvelAn = e.target.closest('.newyear-card-open');
        if (btnCarteNouvelAn) {
            ouvrirCarteNouvelAn(btnCarteNouvelAn.getAttribute('data-newyear-card-id'));
            return;
        }
        const btn = e.target.closest('.copy-btn');
        if (!btn) return;
        const titreEnc = btn.getAttribute('data-titre');
        const texteEnc = btn.getAttribute('data-texte');
        const id = btn.getAttribute('data-id');
        if (titreEnc && texteEnc) ouvrirMenuPartage(titreEnc, texteEnc, id);
    });

    // Nouvel An : fermeture du bandeau + fenêtre de la carte
    const fermerBandeau = document.getElementById('newyear-banner-close');
    if (fermerBandeau) fermerBandeau.addEventListener('click', fermerBandeauVoeux);
    const overlayCarte = document.getElementById('newyear-card-overlay');
    if (overlayCarte) overlayCarte.addEventListener('click', fermerCarteNouvelAn);
    const fermerCarte1 = document.getElementById('newyear-card-close');
    if (fermerCarte1) fermerCarte1.addEventListener('click', fermerCarteNouvelAn);
    const fermerCarte2 = document.getElementById('newyear-card-cancel');
    if (fermerCarte2) fermerCarte2.addEventListener('click', fermerCarteNouvelAn);
    const partagerImage = document.getElementById('newyear-card-share');
    if (partagerImage) partagerImage.addEventListener('click', partagerImageCarteNouvelAn);
    const telechargerCarte = document.getElementById('newyear-card-download');
    if (telechargerCarte) telechargerCarte.addEventListener('click', telechargerImageCarteNouvelAn);
    const partagerWa = document.getElementById('newyear-card-wa');
    if (partagerWa) partagerWa.addEventListener('click', () => partagerTexteCarteNouvelAn('wa'));
    const partagerFb = document.getElementById('newyear-card-fb');
    if (partagerFb) partagerFb.addEventListener('click', () => partagerTexteCarteNouvelAn('fb'));
    const copierCarte = document.getElementById('newyear-card-copy');
    if (copierCarte) copierCarte.addEventListener('click', copierTexteCarteNouvelAn);
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const modal = document.getElementById('newyear-card-modal');
        if (modal && !modal.hidden) fermerCarteNouvelAn();
    });
    rafraichirBandeauVoeux();
    setInterval(rafraichirBandeauVoeux, 60 * 1000);

    // Label au survol du bouton "Tout afficher"
    const tousLink = document.getElementById('tousLink');
    const labelTous = document.getElementById('label-tous');
    if (tousLink && labelTous) {
        tousLink.addEventListener('mouseenter', () => { labelTous.style.opacity = '1'; labelTous.style.transform = 'translateX(0)'; });
        tousLink.addEventListener('mouseleave', () => { labelTous.style.opacity = '0'; labelTous.style.transform = 'translateX(10px)'; });
    }
});
