/* Reduit l'agregat GTFS Grand Est (Licence Ouverte 2.0) aux arrets de arrets.json : 90 jours de departs.
   Usage : node reduire.cjs chemin/REGION_GRANDEST.gtfs.zip */
const fs = require('fs'), cp = require('child_process'), rl = require('readline');
const Z = process.argv[2];
const csv = (l) => { if (l.indexOf('"') < 0) return l.split(','); const o = []; let c = '', q = false; for (let i = 0; i < l.length; i++) { const x = l[i]; if (q) { if (x === '"') { if (l[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += x; } else if (x === '"') q = true; else if (x === ',') { o.push(c); c = ''; } else c += x; } o.push(c); return o; };
async function lire(f, cb) {
  const p = cp.spawn('unzip', ['-p', Z, f]);
  const fin = new Promise((ok, ko) => p.on('close', (code) => (code ? ko(new Error(`unzip ${f} : ${code}`)) : ok())));
  let h = null;
  for await (const l of rl.createInterface({ input: p.stdout, crlfDelay: Infinity })) {
    if (!l) continue;
    const v = csv(l);
    if (!h) { h = {}; v.forEach((n, i) => { h[n.replace(/^\uFEFF/, '').trim()] = i; }); continue; }
    cb(v, h);
  }
  await fin;
}
(async () => {
  const liste = JSON.parse(fs.readFileSync('arrets.json'));
  const voulus = new Set(liste.flatMap((a) => a.ids));
  const maj = new Date().toISOString().slice(0, 10);
  const JOURS = Array.from({ length: 90 }, (_, i) => new Date(Date.parse(maj + 'T12:00:00Z') + (i - 1) * 864e5).toISOString().slice(0, 10).replace(/-/g, ''));
  const serv = new Map();
  await lire('calendar_dates.txt', (v, h) => { const i = JOURS.indexOf(v[h.date]); if (i < 0 || v[h.exception_type] !== '1') return; const s = v[h.service_id]; if (!serv.has(s)) serv.set(s, []); serv.get(s).push(i); });
  const routes = new Map();
  await lire('routes.txt', (v, h) => routes.set(v[h.route_id], v[h.route_short_name] || v[h.route_long_name]));
  const trips = new Map();
  await lire('trips.txt', (v, h) => { const d = serv.get(v[h.service_id]); if (d) trips.set(v[h.trip_id], { r: v[h.route_id], d, v: v[h.trip_headsign] || '', max: 0, fin: '' }); });
  const noms = new Map();
  await lire('stops.txt', (v, h) => noms.set(v[h.stop_id], v[h.stop_name]));
  const pass = new Map();
  await lire('stop_times.txt', (v, h) => {
    const t = trips.get(v[h.trip_id]);
    if (!t) return;
    const s = +v[h.stop_sequence];
    if (s > t.max) { t.max = s; t.fin = v[h.stop_id]; }
    const id = v[h.stop_id];
    if (voulus.has(id) && v[h.pickup_type] !== '1') { const hm = v[h.departure_time].split(':'); if (!pass.has(id)) pass.set(id, []); pass.get(id).push({ t, s, m: +hm[0] * 60 + +hm[1] }); }
  });
  const arrets = {};
  let vides = 0;
  for (const a of liste) {
    const lignes = new Map();
    for (const id of a.ids) for (const p of pass.get(id) || []) {
      if (p.s >= p.t.max) continue;
      const l = routes.get(p.t.r), vers = p.t.v || noms.get(p.t.fin) || '';
      const k = l + '\t' + vers;
      if (!lignes.has(k)) lignes.set(k, { l, v: vers, j: JOURS.map(() => new Set()) });
      for (const i of p.t.d) lignes.get(k).j[i].add(p.m);
    }
    if (!lignes.size) { vides++; console.log('sans depart :', a.n); continue; }
    const P = [], vus = new Map();
    const L = [...lignes.values()].map((x) => ({ l: x.l, v: x.v, j: x.j.map((s) => { const txt = [...s].sort((m, n) => m - n).join(','); if (!vus.has(txt)) { vus.set(txt, P.length); P.push(txt ? txt.split(',').map(Number) : []); } return vus.get(txt); }) }))
      .sort((x, y) => x.l.localeCompare(y.l, 'fr', { numeric: true }) || x.v.localeCompare(y.v));
    arrets[a.cle] = { n: a.n, ll: a.ll, p: P, lignes: L };
  }
  /* Echec visible (mail de GitHub) plutot qu'un fichier appauvri. */
  if (vides > liste.length * 0.2) throw new Error(`${vides} arrets sur ${liste.length} sans depart : identifiants changes ?`);
  fs.writeFileSync('horaires.json', JSON.stringify({ maj, jours: JOURS.map((j) => `${j.slice(0, 4)}-${j.slice(4, 6)}-${j.slice(6)}`), arrets }));
  console.log(`${Object.keys(arrets).length} arrets, ${fs.statSync('horaires.json').size} octets`);
})().catch((e) => { console.error(e.message); process.exit(1); });
