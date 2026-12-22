// Fonction serverless Vercel : transmet chaque lead du quiz (qualifié ou non) au scénario Make.
// Appelée par le navigateur (fire-and-forget, keepalive) : elle ne bloque jamais l'accès à la présentation.
//
// Variable d'environnement (Vercel > Settings > Environment Variables) :
//   MAKE_LEAD_WEBHOOK  (obligatoire) adresse du webhook Make — jamais dans le code de la page ni dans les logs

const FIELDS = ['date', 'prenom', 'nom', 'email', 'telephone', 'type_entreprise', 'chiffre_affaires', 'qualifie',
  'page', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];

const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
// Téléphone au format international sans « + » (ex. 33612345678), comme l'envoie la page
const normPhone = (v) => {
  let p = String(v || '').replace(/[^\d+]/g, '');
  if (p.startsWith('+')) p = p.slice(1);
  else if (p.startsWith('00')) p = p.slice(2);
  else if (/^0\d{9}$/.test(p)) p = '33' + p.slice(1);
  p = p.replace(/\D/g, '');
  return p.length >= 8 && p.length <= 15 ? p : '';
};
const text = (v, max = 200) => String(v == null ? '' : v).trim().slice(0, max);

const postToMake = async (url, payload) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: ctrl.signal,
    });
    return { ok: r.ok, status: r.status };
  } catch (e) {
    return { ok: false, status: e.name === 'AbortError' ? 'timeout' : e.name }; // jamais e.message (contient l'URL)
  } finally {
    clearTimeout(timer);
  }
};

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method_not_allowed' });

  const url = process.env.MAKE_LEAD_WEBHOOK;
  if (!url) return res.status(503).json({ ok: false, error: 'make_not_configured' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  body = body || {};

  const email = text(body.email, 200).toLowerCase();
  const telephone = normPhone(body.telephone);
  if (!validEmail(email) || !telephone) return res.status(400).json({ ok: false, error: 'invalid_contact' });

  const payload = {
    date: new Date().toISOString(),
    prenom: text(body.prenom, 100),
    nom: text(body.nom, 100),
    email,
    telephone,
    type_entreprise: text(body.type_entreprise),
    chiffre_affaires: text(body.chiffre_affaires),
    qualifie: body.qualifie === 'oui' ? 'oui' : 'non',
    page: text(body.page, 500),
    utm_source: text(body.utm_source),
    utm_medium: text(body.utm_medium),
    utm_campaign: text(body.utm_campaign),
    utm_term: text(body.utm_term),
    utm_content: text(body.utm_content),
  };
  // Noms de champs exacts, dans cet ordre, et rien d'autre
  const ordered = Object.fromEntries(FIELDS.map((k) => [k, payload[k]]));

  let r = await postToMake(url, ordered);
  if (!r.ok) {
    await new Promise((ok) => setTimeout(ok, 800));
    r = await postToMake(url, ordered); // un seul nouvel essai
  }
  if (!r.ok) {
    // Log sans données personnelles ni adresse du webhook
    console.error('Make lead error', r.status, 'qualifie=' + ordered.qualifie);
    return res.status(502).json({ ok: false, error: 'make_error' });
  }
  return res.status(200).json({ ok: true });
};
