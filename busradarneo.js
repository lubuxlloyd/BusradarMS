// Busradar Münster: Programm zu busradarneo.html
'use strict';

const CONFIG = {
  zentrum: [7.6261, 51.9607],   // Längengrad, Breitengrad
  zoom: 13,
  minZoom: 8,
  maxZoom: 19,
  stil: 'https://tiles.openfreemap.org/styles/liberty',
  stilDunkel: 'https://tiles.openfreemap.org/styles/dark',   // wird in hellereKarte() besser lesbar gemacht
  fahrplanUrl: 'https://api.busradar.conterra.de/prod/stadtwerke_feed.zip',
  liveUrl: 'https://rest.busradar.conterra.de/prod/fahrzeuge',
  liveSocket: 'wss://websocket.busradar.conterra.de',   // Ersatz, falls liveUrl nicht erreichbar ist
  haltestellenAb: 12,      // die Haltestellenansicht beginnt mindestens mit dieser Zoomstufe
  haltestellenZoom: 16.5,  // mindestens so nah zeigt die Karte eine angetippte Haltestelle, damit Straßennamen lesbar sind
  haltestellenUrl: 'https://rest.busradar.conterra.de/prod/haltestellen',
  abfahrtenVorschau: 7200, // Sekunden: so weit im Voraus zeigt das Popup einer Haltestelle Abfahrten; bei mehr als 7200 liefert der Server nur wenige Minuten
  liveTakt: 30,            // Sekunden zwischen zwei Abfragen
  liveMaxVerspaetung: 300, // Sekunden: mehr Verspätung rechnet die Ansicht Live nicht ein
  liveGleiten: 10,         // Sekunden, in denen der rote Punkt zur neuen Position wandert
  verspaetungsStufen: [60, 120, 240],   // Sekunden: bis dahin ist der Marker eines Busses gruen, gelb, orange; darueber rot
  nichtImFilter: ['7'],    // Linien, die der Filter nicht anbietet
  naheUmkreis: 100,         // Meter um die eigene Position, in denen das Popup allen die Fahrzeugdetails zeigt
  umschaltDauer: 800,      // Millisekunden Bewegung beim Wechsel Fahrplan/Live/GPS
  abweichungAb: 100,       // Meter Abstand, ab denen roter Punkt und Linie erscheinen
  liveMaxAlter: 180,       // Sekunden, danach gilt eine Position als veraltet
  planUrl: 'fahrplandaten.json',    // Fahrplandaten, liegt neben dieser Datei
  stadtbusHalteUrl: 'haltestellen.json',   // Nummern der Haltestellen, an denen laut Fahrplan Stadtbuslinien halten, liegt neben dieser Datei
  linienUrl: 'linien.json',   // Wege und Farben der Tageslinien fuer die Haltestellenansicht, liegt neben dieser Datei
  wagenUrl: 'wagennummern.json',   // Zuordnung Fahrzeug-ID -> Wagennummer, liegt neben dieser Datei
  fahrplanMaxAlter: 24 * 3600 * 1000   // danach neu laden
};

// Hell oder dunkel: richtet sich nach dem Geraet, bis man in der Titelzeile auf Uhrzeit und Symbol tippt.
// Die eigene Wahl bleibt gespeichert. Tippt man zurueck auf das, was auch das Geraet vorgibt, gilt wieder dessen Einstellung
const geraetDunkel = matchMedia('(prefers-color-scheme: dark)'), modusTaste = document.getElementById('modus');
const dunkel = { get matches() { return document.documentElement.dataset.modus === 'dunkel'; } };
function setzeModus(modus) {
  const neu = modus !== document.documentElement.dataset.modus;
  document.documentElement.dataset.modus = modus;
  modusTaste.setAttribute('aria-label', modus === 'dunkel' ? 'Dunkles Design, zum hellen wechseln' : 'Helles Design, zum dunklen wechseln');
  document.querySelector('meta[name=theme-color]').content = modus === 'dunkel' ? '#17191c' : '#e9e7e2';
  if (neu) wechsleKartenstil();
}
const modusVomGeraet = () => (geraetDunkel.matches ? 'dunkel' : 'hell');
function eigenerModus() { try { return localStorage.getItem('busradar_modus'); } catch (e) { return null; } }
setzeModus(document.documentElement.dataset.modus);
modusTaste.addEventListener('click', (e) => {
  e.stopPropagation();   // zaehlt nicht als Tipp auf die Titelzeile
  const modus = dunkel.matches ? 'hell' : 'dunkel';
  try {
    if (modus === modusVomGeraet()) localStorage.removeItem('busradar_modus'); else localStorage.setItem('busradar_modus', modus);
  } catch (f) { /* Speicher gesperrt: gilt bis zum Neuladen */ }
  setzeModus(modus);
});
geraetDunkel.addEventListener('change', () => { if (!eigenerModus()) setzeModus(modusVomGeraet()); });

// Titelzeile: immer Ortszeit Münster, unabhängig von der Zeitzone des Geräts
const titelzeile = document.getElementById('titelzeile');
const uhr = document.getElementById('uhr');
const datumFormat = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
});
const zeitFormat = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit'
});
function aktualisiereTitelzeile() {
  const jetzt = new Date();
  const datum = `${datumFormat.format(jetzt)}, `, zeit = `${zeitFormat.format(jetzt)} Uhr`;
  if (uhr.textContent === datum + zeit) return;
  document.getElementById('datum').textContent = datum;
  document.getElementById('zeit').textContent = zeit;
  passeTitelAn();
}
// Ueberschrift immer einzeilig: Schrift so weit verkleinern, bis sie neben die Tasten passt
function passeTitelAn() {
  uhr.style.fontSize = '15px';
  const platz = uhr.clientWidth, noetig = uhr.scrollWidth;
  if (noetig > platz) uhr.style.fontSize = Math.floor(150 * (platz - 1) / noetig) / 10 + 'px';
}
addEventListener('resize', passeTitelAn);
aktualisiereTitelzeile();
setInterval(aktualisiereTitelzeile, 1000);

// Insider ist, wer die Seite ueber den Internetanschluss mit der hinterlegten IPv4-Adresse aufruft; dann steht der Stern in der Titelzeile.
// Nur Insider sehen die Fahrzeugliste sowie Wagennummern und Fahrzeug-IDs in den Popups;
// diese Angaben im Popup erscheinen ausserdem allen, die geortet sind und den Bus in der Naehe haben (naheUmkreis).
// Die eigene Adresse nennt der Dienst ipify.org. Hier steht nur ihr Pruefwert, damit sie nicht offen im Quelltext zu lesen ist (PBKDF2,
// SHA-256, INSIDER_SALZ, 200000 Runden). Aendert der Anbieter die Adresse, muss der Pruefwert neu berechnet werden
const INSIDER_ANSCHLUSS = 'ad32a3338e0080add3d91d9a27560bf856aaf0b806b07df54c68f37debb34088', INSIDER_SALZ = 'Busradar Muenster';
let insider = false, insiderGeprueft = -Infinity;
function setzeInsider(an) {
  insider = an;
  document.getElementById('insider-stern').toggleAttribute('hidden', !an);
  document.getElementById('tab-fahrzeuge').hidden = !an;
}
async function pruefeWert(text) {
  const bytes = new TextEncoder(), schluessel = await crypto.subtle.importKey('raw', bytes.encode(text), 'PBKDF2', false, ['deriveBits']);
  const wert = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes.encode(INSIDER_SALZ), iterations: 200000 }, schluessel, 256);
  return [...new Uint8Array(wert)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function pruefeInsider() {   // beim Start, bei neuer Verbindung und bei der Rueckkehr zur Seite
  if (performance.now() - insiderGeprueft < 30000) return;
  const vorher = insiderGeprueft;
  insiderGeprueft = performance.now();
  try {
    const antwort = await fetch('https://api.ipify.org/?format=json', { cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000) });
    if (!antwort.ok) throw new Error('HTTP ' + antwort.status);
    const an = await pruefeWert((await antwort.json()).ip) === INSIDER_ANSCHLUSS;
    if (an === insider) return;
    setzeInsider(an);
    if (!an && document.getElementById('tab-fahrzeuge').getAttribute('aria-selected') === 'true') waehleTab(document.getElementById('tab-linien'));
    zeichneLive();   // Nummern sofort zeigen oder ausblenden
    wendeFilterAn();
    if (gewaehlteHaltestelle) seiten.forEach(zeichneAbfahrten);
  } catch (e) {
    insiderGeprueft = vorher;   // beim naechsten Anlass noch einmal; bis dahin bleibt der Stand
    console.warn('Internetanschluss nicht feststellbar:', e);
  }
}
document.cookie = `busradar_insider=; path=${location.pathname.replace(/[^/]*$/, '')}; max-age=0`;   // frueher haengte der Status an diesem Cookie
setzeInsider(false);

// Vollbild-Taste, nur unter Android und ChromeOS (iOS kann Webseiten nicht ins Vollbild schalten)
if (/Android|CrOS/.test(navigator.userAgent) && document.fullscreenEnabled) {
  const taste = document.getElementById('vollbild');
  taste.hidden = false;
  passeTitelAn();
  taste.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch (e) { console.warn('Vollbild nicht möglich:', e); }
  });
  // auch wenn das Vollbild per Zurueck-Geste verlassen wird
  document.addEventListener('fullscreenchange', () => taste.setAttribute('aria-pressed', !!document.fullscreenElement));
}

const meldung = document.getElementById('meldung');
function zeigeMeldung(text) {
  meldung.textContent = text;
  meldung.hidden = false;
}

// MapLibre klappt die Datenquellen beim Start von selbst auf: zuklappen, bis jemand auf das "i" tippt
function quellenZugeklappt() {
  const el = document.querySelector('#karte .maplibregl-ctrl-attrib');
  if (!el) return;
  const zu = () => {
    if (el.classList.contains('maplibregl-compact-show')) el.classList.remove('maplibregl-compact-show');
    if (el.hasAttribute('open')) el.removeAttribute('open');
  };
  const waechter = new MutationObserver(zu);
  waechter.observe(el, { attributes: true, attributeFilter: ['class', 'open'] });
  el.addEventListener('click', () => waechter.disconnect(), { capture: true, once: true });
  zu();
}

function starteKarte() {
  if (!window.maplibregl) {
    zeigeMeldung('Die Kartenbibliothek konnte nicht geladen werden. Bitte Internetverbindung prüfen und neu laden.');
    return null;
  }
  try {
    const karte = new maplibregl.Map({
      container: 'karte',
      style: dunkel.matches ? CONFIG.stilDunkel : CONFIG.stil,
      center: CONFIG.zentrum,
      zoom: CONFIG.zoom,
      minZoom: CONFIG.minZoom,
      maxZoom: CONFIG.maxZoom,
      dragRotate: false,        // Norden bleibt oben
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: false,   // kommt gleich unten links dazu
      locale: {
        'AttributionControl.ToggleAttribution': 'Kartenquellen anzeigen'
      }
    });
    karte.touchZoomRotate.disableRotation();
    karte.keyboard.disableRotation();

    karte.addControl(new maplibregl.AttributionControl({
      compact: true, customAttribution: 'Fahrplan- und Livedaten: Stadtwerke Münster GmbH | '
        + 'Kontakt: Jan Steinberg, Bluesky <a href="https://bsky.app/profile/bakfiets.blog" target="_blank" rel="noopener">@bakfiets.blog</a>'
    }), 'bottom-left');
    quellenZugeklappt();

    let geladen = false;
    karte.on('load', () => { geladen = true; meldung.hidden = true; });
    karte.on('error', (e) => {
      console.error('Kartenfehler:', e.error);
      if (!geladen) zeigeMeldung('Die Kartendaten konnten nicht geladen werden. Bitte Internetverbindung prüfen und neu laden.');
    });
    return karte;
  } catch (fehler) {
    console.error(fehler);
    zeigeMeldung('Die Karte konnte nicht gestartet werden. Der Browser muss WebGL unterstützen.');
    return null;
  }
}

const karte = starteKarte();

// ---------------------------------------------------------------------------
// Fahrplan: GTFS-Datei der Stadtwerke lesen (läuft im Hintergrund als Worker)
// ---------------------------------------------------------------------------
function fahrplanWorker() {
  let zip = null;

  async function verzeichnis(blob) {
    const ende = new DataView(await blob.slice(Math.max(0, blob.size - 65557)).arrayBuffer());
    let p = ende.byteLength - 22;
    while (p >= 0 && ende.getUint32(p, true) !== 0x06054b50) p--;
    if (p < 0) throw new Error('Das ist keine gültige ZIP-Datei.');
    const anzahl = ende.getUint16(p + 10, true);
    const start = ende.getUint32(p + 16, true);
    const v = new DataView(await blob.slice(start, start + ende.getUint32(p + 12, true)).arrayBuffer());
    const dateien = {};
    for (let i = 0, o = 0; i < anzahl; i++) {
      const n = v.getUint16(o + 28, true);
      const name = new TextDecoder().decode(new Uint8Array(v.buffer, o + 46, n));
      dateien[name.split('/').pop()] = {
        methode: v.getUint16(o + 10, true), groesse: v.getUint32(o + 20, true), start: v.getUint32(o + 42, true)
      };
      o += 46 + n + v.getUint16(o + 30, true) + v.getUint16(o + 32, true);
    }
    return dateien;
  }

  function felder(zeile) {
    if (!zeile.includes('"')) return zeile.split(',');
    const aus = [];
    let feld = '', inText = false;
    for (let i = 0; i < zeile.length; i++) {
      const c = zeile[i];
      if (inText) {
        if (c !== '"') feld += c;
        else if (zeile[i + 1] === '"') { feld += '"'; i++; }
        else inText = false;
      } else if (c === '"') inText = true;
      else if (c === ',') { aus.push(feld); feld = ''; }
      else feld += c;
    }
    aus.push(feld);
    return aus;
  }

  // Ruft fuer jede Zeile verarbeite(f) auf; f('spalte') liefert den Wert
  async function lies(dateien, name, pflicht, verarbeite) {
    const d = dateien[name];
    if (!d) {
      if (pflicht) throw new Error('In der ZIP-Datei fehlt ' + name + '.');
      return;
    }
    const kopf = new DataView(await zip.slice(d.start, d.start + 30).arrayBuffer());
    const ab = d.start + 30 + kopf.getUint16(26, true) + kopf.getUint16(28, true);
    let strom = zip.slice(ab, ab + d.groesse).stream();
    if (d.methode === 8) strom = strom.pipeThrough(new DecompressionStream('deflate-raw'));
    const leser = strom.getReader(), dekoder = new TextDecoder();
    let rest = '', spalten = null, werte;
    const f = (s) => { const i = spalten.get(s); return i === undefined ? '' : (werte[i] || '').trim(); };
    const zeile = (z) => {
      if (z.endsWith('\r')) z = z.slice(0, -1);
      if (!z) return;
      werte = felder(z);
      if (!spalten) spalten = new Map(werte.map((s, i) => [s.trim(), i]));
      else verarbeite(f);
    };
    for (;;) {
      const { done, value } = await leser.read();
      rest += done ? dekoder.decode() : dekoder.decode(value, { stream: true });
      const zeilen = rest.split('\n');
      rest = zeilen.pop();
      zeilen.forEach(zeile);
      if (done) { zeile(rest); return; }
    }
  }

  const sekunden = (t) => {
    if (!t) return NaN;
    const [h, m, s] = t.split(':');
    return h * 3600 + m * 60 + (+s || 0);
  };
  const MX = 111320 * Math.cos(51.96 * Math.PI / 180), MY = 111250;   // Grad -> Meter bei Münster

  // Ordnet die Haltestellen der Reihe nach dem Linienweg zu (auch bei Ringlinien
  // und doppelt befahrenen Strassen). Ergebnis: Meter ab Start je Halt, sonst null.
  function haltAufWeg(halte, weg, meter) {
    const n = meter.length;
    let vorher = null;
    const stufen = [];
    for (const [lon, lat] of halte) {
      const alle = [];
      for (let i = 0; i + 1 < n; i++) {
        const ax = (weg[2 * i] - lon) * MX, ay = (weg[2 * i + 1] - lat) * MY;
        const dx = (weg[2 * i + 2] - weg[2 * i]) * MX, dy = (weg[2 * i + 3] - weg[2 * i + 1]) * MY;
        const l2 = dx * dx + dy * dy;
        const u = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
        alle.push({ abst: Math.hypot(ax + u * dx, ay + u * dy), pos: meter[i] + u * (meter[i + 1] - meter[i]) });
      }
      let best = Infinity;
      for (const k of alle) if (k.abst < best) best = k.abst;
      if (best > 300) return null;
      const grenze = best + 50;
      const kand = alle.filter((k, i) => k.abst <= grenze &&
        (i === 0 || alle[i - 1].abst >= k.abst) && (i === alle.length - 1 || alle[i + 1].abst >= k.abst));
      for (const k of kand) {
        k.kosten = k.abst * k.abst; k.von = null;
        if (vorher) {
          let min = null;
          for (const v of vorher) if (v.pos <= k.pos + 1 && (!min || v.kosten < min.kosten)) min = v;
          k.kosten += min ? min.kosten : Infinity;
          k.von = min;
        }
      }
      vorher = kand.filter((k) => k.kosten < Infinity);
      if (!vorher.length) return null;
      stufen.push(vorher);
    }
    let k = vorher.reduce((a, b) => (b.kosten < a.kosten ? b : a));
    const pos = [];
    while (k) { pos.push(k.pos); k = k.von; }
    pos.reverse();
    for (let i = 1; i < pos.length; i++) pos[i] = Math.max(pos[i], pos[i - 1]);
    return pos;
  }

  function wegMeter(weg) {
    const m = new Float64Array(weg.length / 2);
    for (let i = 1; i < m.length; i++) {
      m[i] = m[i - 1] + Math.hypot((weg[2 * i] - weg[2 * i - 2]) * MX, (weg[2 * i + 1] - weg[2 * i - 1]) * MY);
    }
    return m;
  }

  // Fahrplanzeiten sind oft auf Minuten gerundet: Halte mit gleicher Minute werden
  // nach Entfernung auf die Zeit bis zur naechsten Minute verteilt.
  function zeitWeg(halte, pos) {
    const n = halte.length, anker = [];
    for (let i = 0; i < n; i++) {
      const h = halte[i];
      if (isNaN(h.an) || isNaN(h.ab)) continue;
      const a = anker.length ? halte[anker[anker.length - 1]] : null;
      if (!a || h.ab > h.an || h.an > a.ab) anker.push(i);
    }
    if (!anker.length) return null;
    const l = halte[n - 1], letzter = anker[anker.length - 1];
    if (letzter !== n - 1 && anker.length > 1 && halte[letzter].an === halte[letzter].ab &&
        (l.an === halte[letzter].ab)) anker[anker.length - 1] = n - 1;
    const zeiten = [], wege = [];
    for (const i of anker) {
      zeiten.push(halte[i].an); wege.push(pos[i]);
      if (halte[i].ab > halte[i].an) { zeiten.push(halte[i].ab); wege.push(pos[i]); }
    }
    for (let i = 1; i < zeiten.length; i++) if (zeiten[i] < zeiten[i - 1]) return null;
    return { zeiten, wege };
  }

  // tage: [{ datum: 'JJJJMMTT', wochentag: 'monday', basis: ms }] (gestern und heute)
  async function berechne(tage) {
    const dateien = await verzeichnis(zip);
    const aktiv = tage.map(() => new Set());
    await lies(dateien, 'calendar.txt', false, (f) => tage.forEach((t, i) => {
      if (f(t.wochentag) === '1' && f('start_date') <= t.datum && t.datum <= f('end_date')) aktiv[i].add(f('service_id'));
    }));
    await lies(dateien, 'calendar_dates.txt', false, (f) => tage.forEach((t, i) => {
      if (f('date') !== t.datum) return;
      if (f('exception_type') === '1') aktiv[i].add(f('service_id'));
      else aktiv[i].delete(f('service_id'));
    }));

    const linien = new Map();
    await lies(dateien, 'routes.txt', true, (f) => linien.set(f('route_id'), f('route_short_name') || f('route_long_name')));
    const orte = new Map();
    await lies(dateien, 'stops.txt', true, (f) => orte.set(f('stop_id'), [+f('stop_lon'), +f('stop_lat')]));

    const fahrten = new Map(), formen = new Map();
    await lies(dateien, 'trips.txt', true, (f) => {
      const s = f('service_id');
      const an = tage.map((_, i) => i).filter((i) => aktiv[i].has(s));
      if (!an.length) return;
      const form = f('shape_id');
      if (form) formen.set(form, []);
      fahrten.set(f('trip_id'), { linie: linien.get(f('route_id')) || '?', ziel: f('trip_headsign'), tage: an, form, halte: [] });
    });
    await lies(dateien, 'stop_times.txt', true, (f) => {
      const fahrt = fahrten.get(f('trip_id'));
      const ort = fahrt && orte.get(f('stop_id'));
      if (!ort) return;
      const an = sekunden(f('arrival_time')), ab = sekunden(f('departure_time'));
      fahrt.halte.push({ nr: +f('stop_sequence'), id: f('stop_id'), ort, an: isNaN(an) ? ab : an, ab: isNaN(ab) ? an : ab });
    });
    await lies(dateien, 'shapes.txt', false, (f) => {
      const form = formen.get(f('shape_id'));
      if (form) form.push([+f('shape_pt_sequence'), +f('shape_pt_lon'), +f('shape_pt_lat')]);
    });

    const wege = [], muster = new Map(), ergebnis = [];
    let heute = 0;
    for (const fahrt of fahrten.values()) {
      const halte = fahrt.halte.sort((a, b) => a.nr - b.nr);
      if (halte.length < 2) continue;
      const schluessel = fahrt.form + '|' + halte.map((h) => h.id).join('|');
      let m = muster.get(schluessel);
      if (!m) {
        const punkte = halte.map((h) => h.ort);
        const form = (formen.get(fahrt.form) || []).sort((a, b) => a[0] - b[0]);
        let weg = Float64Array.from(form.flatMap((p) => [p[1], p[2]]));
        let meter = wegMeter(weg);
        let pos = form.length > 1 ? haltAufWeg(punkte, weg, meter) : null;
        if (!pos) {   // ohne passenden Linienweg: gerade Linien zwischen den Halten
          weg = Float64Array.from(punkte.flat());
          meter = wegMeter(weg);
          pos = Array.from(meter);
        }
        m = { weg: wege.push({ punkte: weg, meter }) - 1, pos };
        muster.set(schluessel, m);
      }
      const zw = zeitWeg(halte, m.pos);
      if (!zw) continue;
      for (const i of fahrt.tage) {
        if (i === tage.length - 1) heute++;
        ergebnis.push({ heute: i === tage.length - 1, linie: fahrt.linie, ziel: fahrt.ziel, basis: tage[i].basis, weg: m.weg, zeiten: zw.zeiten, wege: zw.wege });
      }
    }
    return { fahrten: ergebnis, wege, heute };
  }

  self.onmessage = async (e) => {
    if (e.data.zip) zip = e.data.zip;
    try {
      self.postMessage({ nr: e.data.nr, ...await berechne(e.data.tage) });
    } catch (fehler) {
      self.postMessage({ nr: e.data.nr, fehler: fehler.message || String(fehler) });
    }
  };
}

// ---------------------------------------------------------------------------
// Datum, Zwischenspeicher, Laden
// ---------------------------------------------------------------------------
const teileFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
});
function berlin(ms) {
  const t = {};
  for (const { type, value } of teileFormat.formatToParts(ms)) t[type] = +value;
  return t;
}
function betriebstag(versatz) {
  const h = berlin(Date.now());
  return tagAus(h.year, h.month, h.day + versatz);
}
function tagAus(jahr, monat, tag) {
  const mittag = Date.UTC(jahr, monat - 1, tag, 12);
  const d = new Date(mittag), b = berlin(mittag);
  const abweichung = Date.UTC(b.year, b.month - 1, b.day, b.hour, b.minute) - mittag;
  return {
    datum: d.toISOString().slice(0, 10).replaceAll('-', ''),
    wochentag: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][d.getUTCDay()],
    basis: mittag - abweichung - 12 * 3600 * 1000   // GTFS zaehlt ab "12 Uhr minus 12 Stunden"
  };
}

const speicher = {
  oeffne: () => new Promise((ok, nein) => {
    const a = indexedDB.open('busradarneo', 1);
    a.onupgradeneeded = () => a.result.createObjectStore('fahrplan');
    a.onsuccess = () => ok(a.result);
    a.onerror = () => nein(a.error);
  }),
  async zugriff(art, tu) {
    try {
      const db = await this.oeffne();
      return await new Promise((ok, nein) => {
        const a = tu(db.transaction('fahrplan', art).objectStore('fahrplan'));
        a.onsuccess = () => ok(a.result);
        a.onerror = () => nein(a.error);
      });
    } catch (e) { console.warn('Zwischenspeicher nicht verfügbar:', e); return null; }
  },
  lies() { return this.zugriff('readonly', (s) => s.get('gtfs')); },
  schreibe(daten) { return this.zugriff('readwrite', (s) => s.put({ daten, zeit: Date.now() }, 'gtfs')); }
};

const plan = { fahrten: [], wege: [], datum: null };
// Gesetzliche Feiertage in NRW
function istFeiertag(j, m, t) {
  const a = j % 19, b = Math.floor(j / 100), c = j % 100;   // Ostersonntag (gregorianische Formel)
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  const ostern = Date.UTC(j, Math.floor(n / 31) - 1, (n % 31) + 1);
  const abstand = Math.round((Date.UTC(j, m - 1, t) - ostern) / 864e5);
  // Karfreitag, Ostern, Himmelfahrt, Pfingsten, Fronleichnam
  return [-2, 0, 1, 39, 49, 50, 60].includes(abstand) || ['1.1', '1.5', '3.10', '1.11', '25.12', '26.12'].includes(`${t}.${m}`);
}
// z. B. { text: 'Samstag, den 26.12.2026', art: 'Feiertag' }; linien = Linien aller Fahrten des Tages
function beschreibeTag(datum, linien) {
  const [j, m, t] = [datum.slice(0, 4), datum.slice(4, 6), datum.slice(6)];
  const tag = new Date(Date.UTC(j, m - 1, t)), wt = tag.getUTCDay();
  const name = tag.toLocaleDateString('de-DE', { weekday: 'long', timeZone: 'UTC' });
  let art = '';
  if (istFeiertag(+j, +m, +t)) art = 'Feiertag';
  else if (m + t === '1224') art = 'Heiligabend';
  else if (m + t === '1231') art = 'Silvester';
  else if (wt > 0 && wt < 6 && linien.length) {   // E-Linien: an Schultagen rund 60 Fahrten, in den Ferien 15
    art = linien.filter((l) => l.startsWith('E')).length > 30 ? 'Werktag, Schulzeit' : 'Werktag, Ferien';
  }
  return { text: `${name}, den ${t}.${m}.${j}`, art };
}
// Zeile unter der Uhr: fuer welchen Tag die verwendeten Fahrplandaten gelten
function zeigeDatenstand() {
  const { text, art } = beschreibeTag(plan.datum, plan.fahrten.filter((f) => f.heute).map((f) => f.linie));
  document.getElementById('datenstand').textContent = `Fahrplandaten für ${text}${art ? ` (${art})` : ''}`;
}

const box = document.getElementById('fahrplan');
const boxText = document.getElementById('fahrplan-text');
const boxAuswahl = document.getElementById('fahrplan-auswahl');
document.getElementById('fahrplan-link').href = CONFIG.fahrplanUrl;
function status(text, auswahl = false) {
  if (auswahl) document.getElementById('datenstand').textContent = 'Keine gültigen Fahrplandaten für heute';
  box.hidden = !text;
  boxText.textContent = text || '';
  boxAuswahl.hidden = !auswahl;
}

const worker = new Worker(URL.createObjectURL(new Blob(['(' + fahrplanWorker + ')()'], { type: 'text/javascript' })));
const offen = new Map();
let auftragNr = 0, workerHatZip = false;
worker.onmessage = (e) => { offen.get(e.data.nr)(e.data); offen.delete(e.data.nr); };

async function berechnePlan(daten) {
  const tage = [betriebstag(-1), betriebstag(0)];
  const nr = ++auftragNr;
  const antwort = await new Promise((ok) => {
    offen.set(nr, ok);
    worker.postMessage({ nr, tage, zip: daten ? new Blob([daten]) : null });
  });
  if (nr !== auftragNr) return true;   // inzwischen durch neueren Auftrag ersetzt
  if (antwort.fehler) throw new Error(antwort.fehler);
  workerHatZip = true;
  plan.fahrten = antwort.fahrten;
  plan.wege = antwort.wege;
  plan.datum = tage[1].datum;
  zeigeDatenstand();
  zeichneBusse();
  return antwort.heute > 0;
}

// Fahrplan aus fahrplandaten.json (Zahlenreihen als Differenzen)
let planDatei = null;
async function ladePlanDatei() {
  const antwort = await fetch(CONFIG.planUrl, { cache: 'no-cache' });
  if (!antwort.ok) throw new Error('HTTP ' + antwort.status);
  const d = await antwort.json();
  const summe = (liste) => { let n = 0; return liste.map((v) => (n += v)); };
  d.plaene = d.plaene.map(summe);
  d.wege = d.wege.map((w) => {
    const punkte = new Float64Array(w.length), meter = new Float64Array(w.length / 2);
    const mx = 111320 * Math.cos(51.96 * Math.PI / 180), my = 111250;
    let x = 0, y = 0;
    for (let i = 0; i < meter.length; i++) {
      x += w[2 * i]; y += w[2 * i + 1];
      punkte[2 * i] = x / 1e5; punkte[2 * i + 1] = y / 1e5;
      if (i) meter[i] = meter[i - 1] + Math.hypot(w[2 * i] / 1e5 * mx, w[2 * i + 1] / 1e5 * my);
    }
    return { punkte, meter };
  });
  d.profile = d.profile.map(([weg, dauer, strecke]) => ({ weg, zeiten: summe([0, ...dauer]), wege: summe(strecke) }));
  return d;
}

// true, wenn fahrplandaten.json fuer heute gilt; laeuft beim Start und nach jedem Tageswechsel
async function nutzePlanDatei() {
  try { planDatei = await ladePlanDatei(); }
  catch (e) { console.error('fahrplandaten.json nicht lesbar:', e); }   // ggf. mit den bisherigen Daten weiter
  if (!planDatei) return false;
  const heute = betriebstag(0);
  if (!(heute.datum in planDatei.kal)) return false;
  const fahrten = [];
  for (const tag of [betriebstag(-1), heute]) {
    for (const i of planDatei.plaene[planDatei.kal[tag.datum]] || []) {
      const [linie, profil, start, ziel] = planDatei.fahrten[i], p = planDatei.profile[profil];
      fahrten.push({
        heute: tag === heute, linie: planDatei.linien[linie], ziel: planDatei.ziele[ziel], basis: tag.basis + start * 1000,
        weg: p.weg, zeiten: p.zeiten, wege: p.wege
      });
    }
  }
  plan.wege = planDatei.wege;
  plan.fahrten = fahrten;
  plan.datum = heute.datum;
  zeigeDatenstand();
  status('');
  zeichneBusse();
  return true;
}

async function ladeAusNetz() {
  const antwort = await fetch(CONFIG.fahrplanUrl);
  if (!antwort.ok) throw new Error('HTTP ' + antwort.status);
  return antwort.arrayBuffer();
}

async function starteFahrplan() {
  if (await nutzePlanDatei()) return;   // sonst: aktuelle Datei laden
  let nutzbar = false;
  const alt = await speicher.lies();
  if (alt) {
    status('Fahrplan wird gelesen …');
    try { nutzbar = await berechnePlan(alt.daten); } catch (e) { console.warn(e); }
    if (nutzbar) status('');
    if (nutzbar && Date.now() - alt.zeit < CONFIG.fahrplanMaxAlter) return;
  }
  if (!nutzbar) status('Fahrplan der Stadtwerke wird geladen …');
  let daten;
  try { daten = await ladeAusNetz(); } catch (e) {
    console.warn('Fahrplan nicht ladbar:', e);
    if (!nutzbar) status(alt
      ? 'Der gespeicherte Fahrplan gilt heute nicht mehr. Bitte die aktuelle Datei der Stadtwerke auswählen:'
      : 'fahrplandaten.json fehlt oder gilt heute nicht. Bitte die aktuelle Datei der Stadtwerke einmal auswählen:', true);
    return;
  }
  await uebernimm(daten);
}

async function uebernimm(daten) {
  status('Fahrplan wird gelesen …');
  try {
    if (await berechnePlan(daten)) {
      status('');
      await speicher.schreibe(daten);
    } else status('Diese Fahrplandatei enthält keine Fahrten für heute. Bitte eine aktuelle Datei auswählen:', true);
  } catch (e) {
    console.error(e);
    status('Der Fahrplan konnte nicht gelesen werden: ' + e.message, true);
  }
}
document.getElementById('fahrplan-datei').addEventListener('change', async (e) => {
  const datei = e.target.files[0];
  if (datei) await uebernimm(await datei.arrayBuffer());
  e.target.value = '';
});

// ---------------------------------------------------------------------------
// Busse auf der Karte
// ---------------------------------------------------------------------------
// Letzter Index mit liste[i] <= wert
function suche(liste, wert) {
  let a = 0, b = liste.length - 1;
  while (a < b) { const m = (a + b + 1) >> 1; if (liste[m] <= wert) a = m; else b = m - 1; }
  return a;
}
// Position [Länge, Breite] einer Fahrt, oder null, wenn sie gerade nicht unterwegs ist
// Mit klemmen: vor der Abfahrt die Start-, nach der Ankunft die Endhaltestelle
function position(fahrt, ms, klemmen = false) {
  const z = fahrt.zeiten, n = z.length;
  let t = (ms - fahrt.basis) / 1000;
  if (klemmen) t = Math.max(z[0], Math.min(z[n - 1] - 0.001, t));
  if (t < z[0] || t >= z[n - 1]) return null;
  const i = suche(z, t);
  const meter = fahrt.wege[i] + (fahrt.wege[i + 1] - fahrt.wege[i]) * (t - z[i]) / (z[i + 1] - z[i]);
  const w = plan.wege[fahrt.weg], p = w.punkte;
  const k = Math.min(suche(w.meter, meter), w.meter.length - 2);
  const l = w.meter[k + 1] - w.meter[k];
  const u = l ? Math.min(1, (meter - w.meter[k]) / l) : 0;
  return [p[2 * k] + u * (p[2 * k + 2] - p[2 * k]), p[2 * k + 1] + u * (p[2 * k + 3] - p[2 * k + 1])];
}

// Ueberschrift: Fahrziel, darunter weitere Zeilen
const BLATT = '<svg class="blatt" viewBox="0 0 24 24" role="img" aria-label="Elektrofahrzeug"><path class="flaeche" d="M20.5 3.5C11 3.5 4.5 7 4.5 13.5c0 4 2.8 6.5 6.5 6.5 7 0 9.5-7 9.5-16.5z"/><path class="ader" d="M3 21.5C6 16 10 12 15 9"/></svg>';
const MOTOR = '<svg class="motor" viewBox="0 0 24 24" role="img" aria-label="Dieselfahrzeug"><path class="flaeche" d="M7 8h7.5l2 2.2H18V13h1.5v-2.2H22v7.4h-2.5V16H18v1.8L15.8 20H9.5L7 17.5H5V10h2z"/><path class="ader" d="M10.5 8V5M7 5h7M2.5 10.5v6.5M2.5 13.800H5"/></svg>';
const SOLO_FORM = 'M2.5 1H23a2 2 0 0 1 2 2v9a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V2.5A1.5 1.5 0 0 1 2.5 1zM3 3.5v4h4v-4zM8.5 3.5v4h4v-4zM14 3.5v4h4v-4zM19.5 3.5v4h3.5v-4z';
const GELENK_FORM = 'M2.5 1H13v12H2a1 1 0 0 1-1-1V2.5A1.5 1.5 0 0 1 2.5 1zM3 3.5v4h3.5v-4zM8 3.5v4h3.5v-4zM14 2h1v10h-1zM16 2h1v10h-1zM18 2h1v10h-1zM20 1h19a2 2 0 0 1 2 2v9a1 1 0 0 1-1 1H20zM21.5 3.5v4H25v-4zM26.5 3.5v4H30v-4zM31.5 3.5v4H35v-4zM36.5 3.5v4H39v-4z';
// Bus oder Gelenkbus, grau; Elektrobusse gruen und mit einem Stecker, der hinten am Kabel baumelt; Dieselbusse mit einer kleinen Rauchwolke am Heck
function busSymbol(antrieb, gelenkbus) {
  const elektro = antrieb === 'Elektro', diesel = antrieb === 'Diesel', links = elektro || diesel ? 8 : 0, breite = (gelenkbus ? 42 : 26) + links, hoehe = elektro ? 21 : 16;
  const name = (elektro ? 'Elektro' : antrieb) + (gelenkbus ? (antrieb ? '-Gelenkbus' : 'Gelenkbus') : (antrieb ? 'bus' : 'Bus'));
  const raeder = (gelenkbus ? [7, 25, 36] : [7, 19]).map((x) => `<circle class="rad" cx="${x}" cy="12.8" r="2.6"/>`).join('');
  return `<svg class="bus-symbol${elektro ? ' elektro' : ''}" viewBox="0 0 ${breite} ${hoehe}" width="${breite}" height="${hoehe}" role="img" aria-label="${name}">`
    + (elektro ? '<path class="kabel" d="M10 9.5H7.5C4 9.5 3.6 11.2 3.6 14M2.2 17.5v2.6M5 17.5v2.6"/><path d="M1 13.6h5.2v2.9a1.4 1.4 0 0 1-1.4 1.4H2.4A1.4 1.4 0 0 1 1 16.5z"/>' : '')
    + (diesel ? '<g class="rauch"><circle cx="7.3" cy="11.8" r="1"/><circle cx="5" cy="9.9" r="1.5"/><circle cx="2.3" cy="6.6" r="1.8"/><circle cx="4.9" cy="6" r="2.1"/><circle cx="3.1" cy="4.2" r="1.8"/></g>' : '')
    + `<g transform="translate(${links} 0)"><path fill-rule="evenodd" d="${gelenkbus ? GELENK_FORM : SOLO_FORM}"/>${raeder}</g></svg>`;
}
// Fahrzeug mit hinterlegtem Foto: Bus-Symbol mit winzigem Fotoapparat an der rechten oberen Ecke, das Bild oeffnet sich in einem neuen Tab
const KAMERA = '<svg class="kamera" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path class="rand" d="M9 4h6l1.8 2.5H20a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.5a2 2 0 0 1 2-2h3.2z"/><circle class="linse" cx="12" cy="13" r="3.6"/></svg>';
function busMitFoto(url, name, symbol) {
  const link = document.createElement('a');
  link.className = 'mit-kamera';
  link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
  link.innerHTML = symbol + KAMERA;
  link.setAttribute('aria-label', `${link.querySelector('svg').getAttribute('aria-label')}, Foto von ${name} öffnen`);
  const beitrag = instagramBeitrag(url);
  if (beitrag) link.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;   // bewusst in neuem Tab oder Fenster
    e.preventDefault();
    zeigeInstagram(beitrag, name);
  });
  return link;
}

// Instagram-Beitraege erscheinen in einem Popup. Erst nach Zustimmung (gemerkt im Browser) wird etwas von Instagram geladen.
const instaPopup = document.getElementById('insta'), instaRahmen = document.getElementById('insta-rahmen'), instaHinweis = document.getElementById('insta-hinweis');
let instaBeitrag = '', instaErlaubt = false;
// Adresse des Beitrags ohne Anhaengsel, oder '' bei anderen Links: /p/..., /reel/..., /tv/..., auch mit Kontoname davor
function instagramBeitrag(url) {
  try {
    const { hostname, pathname } = new URL(url);
    if (!/^(www\.|m\.)?instagram\.com$/.test(hostname)) return '';
    const treffer = pathname.match(/^\/(?:[\w.]+\/)?(p|reel|reels|tv)\/([\w-]+)\/?/);
    return treffer ? `https://www.instagram.com/${treffer[1] === 'reels' ? 'reel' : treffer[1]}/${treffer[2]}/` : '';
  } catch { return ''; }
}
function ladeInstagram() {
  instaHinweis.hidden = true;
  const rahmen = document.createElement('iframe');
  rahmen.title = 'Instagram-Beitrag';
  rahmen.allow = 'encrypted-media; picture-in-picture; web-share';
  rahmen.src = instaBeitrag + 'embed/';
  instaRahmen.replaceChildren(rahmen);
}
function zeigeInstagram(beitrag, name) {
  instaBeitrag = beitrag;
  document.getElementById('insta-titel').textContent = name === 'diesem Bus' ? 'Foto' : name;
  instaRahmen.replaceChildren();
  let erlaubt = instaErlaubt;
  try { erlaubt ||= localStorage.getItem('busradar_instagram') === 'ja'; } catch { /* dann jedes Mal fragen */ }
  instaHinweis.hidden = erlaubt;
  instaPopup.showModal();
  if (erlaubt) ladeInstagram();
}
document.getElementById('insta-laden').addEventListener('click', () => {
  instaErlaubt = true;
  try { localStorage.setItem('busradar_instagram', 'ja'); } catch { /* gilt dann bis zum Neuladen */ }
  ladeInstagram();
});
document.getElementById('insta-zu').addEventListener('click', () => instaPopup.close());
instaPopup.addEventListener('close', () => instaRahmen.replaceChildren());   // beendet auch Videos
// Instagram meldet die Hoehe des Beitrags, damit nichts abgeschnitten wird
addEventListener('message', (e) => {
  const rahmen = instaRahmen.querySelector('iframe');
  if (!rahmen || e.origin !== 'https://www.instagram.com' || e.source !== rahmen.contentWindow) return;
  try {
    const { type, details } = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
    if (type === 'MEASURE' && details.height > 100) rahmen.style.height = Math.min(details.height, 3000) + 'px';
  } catch { /* andere Nachricht */ }
});

// Ziel, rechts oben das Bus-Symbol; darunter die naechste Haltestelle und die Zeilen
const NAECHSTE_SYMBOL = '<svg viewBox="0 0 32 16" role="img" aria-label="Nächste Haltestelle"><path class="pfeil" d="M1.5 8h9M7 4l4 4-4 4"/><circle cx="24" cy="8" r="7.2" fill="#ffd500" stroke="#00703c" stroke-width="1.6"/><path d="M20.8 4h1.9v3h2.6V4h1.9v8h-1.9V8.8h-2.6V12h-1.9z" fill="#00703c"/></svg>';
function fuelleInfo(info, ziel, zeilen = [], antrieb = '', gelenkbus = false, foto = '', naechste = '') {
  info.className = 'info';
  info.innerHTML = '<strong></strong>' + (foto ? '' : busSymbol(antrieb, gelenkbus));
  info.querySelector('strong').textContent = ziel;
  if (naechste) {
    const zeile = document.createElement('div');
    zeile.className = 'naechste';
    zeile.innerHTML = NAECHSTE_SYMBOL + '<b></b>';
    zeile.lastChild.textContent = naechste;
    info.append(zeile);
  }
  info.append(...zeilen.map((text) => {
    const zeile = document.createElement('span');
    zeile.textContent = text;
    return zeile;
  }));
  if (foto) info.append(busMitFoto(foto, zeilen[0] || 'diesem Bus', busSymbol(antrieb, gelenkbus)));
  return info;
}

// Ausgewaehlten Bus in der Mitte halten, solange sein Popup offen ist. Karte und Marker gleiten gemeinsam zwischen den
// sekuendlichen Positionen, der Bus steht dadurch ruhig. Verschieben der Karte beendet das bis zur naechsten Auswahl.
let folge = null, folgeBild = 0, beruehrt = false, folgeRuheBis = 0;
const wenigerBewegung = matchMedia('(prefers-reduced-motion: reduce)');
function folgeBus(m) {
  folge = { m, exakt: null, von: null, nach: null, hier: null, ab: 0, dauer: 0, versatz: null, versatzAb: 0 };
  cancelAnimationFrame(folgeBild);
  folgeBild = requestAnimationFrame(folgeSchritt);
}
function folgeSchritt() {
  const f = folge;
  if (!f) return;
  if (!f.m.getPopup().isOpen()) { folge = null; return; }
  folgeBild = requestAnimationFrame(folgeSchritt);
  const jetzt = performance.now(), exakt = f.m.busOrt;
  if (exakt !== f.exakt) {   // neue Position: von der gezeigten aus hingleiten
    f.von = f.hier || exakt; f.nach = f.exakt = exakt; f.ab = jetzt;
    f.dauer = umschaltAnteil < 1 || wenigerBewegung.matches ? 0 : 1000;
  }
  const u = f.dauer ? Math.min(1, (jetzt - f.ab) / f.dauer) : 1;
  f.hier = [f.von[0] + u * (f.nach[0] - f.von[0]), f.von[1] + u * (f.nach[1] - f.von[1])];
  f.m.setLngLat(f.hier);
  // Laufende Gesten und Kamerafahrten nicht abbrechen, danach sanft zur Mitte zurueck
  if (beruehrt || jetzt < folgeRuheBis || karte.isMoving()) { f.versatz = null; return; }
  const mitte = karte.getCenter();
  if (!f.versatz) { f.versatz = [mitte.lng - f.hier[0], mitte.lat - f.hier[1]]; f.versatzAb = jetzt; }
  const t = wenigerBewegung.matches ? 1 : Math.min(1, (jetzt - f.versatzAb) / 600), rest = 1 - easeInOut(t);
  const ziel = [f.hier[0] + rest * f.versatz[0], f.hier[1] + rest * f.versatz[1]];
  const p = karte.project(ziel), q = karte.project(mitte);
  if (Math.hypot(p.x - q.x, p.y - q.y) > .4) karte.jumpTo({ center: ziel });
}
if (karte) {
  // Schon ab der Beruehrung stillhalten, sonst erkennt MapLibre Wischen, Zoomen und Doppeltipp nicht mehr
  const flaeche = document.getElementById('karte');
  const los = () => { beruehrt = false; folgeRuheBis = performance.now() + 400; };
  flaeche.addEventListener('touchstart', () => { beruehrt = true; }, { capture: true, passive: true });
  flaeche.addEventListener('mousedown', () => { beruehrt = true; }, true);
  for (const art of ['touchend', 'touchcancel']) addEventListener(art, (e) => { if (beruehrt && !e.touches.length) los(); }, { capture: true, passive: true });
  addEventListener('mouseup', () => { if (beruehrt) los(); }, true);
  flaeche.addEventListener('wheel', () => { folgeRuheBis = performance.now() + 400; }, { capture: true, passive: true });
  karte.on('dragstart', (e) => { if (!(e.originalEvent?.touches?.length > 1)) folge = null; });   // Zoomen mit zwei Fingern zaehlt nicht
}

const marker = new Map();
let markerFahrten = null;
function zeichneBusse() {
  if (!karte) return;
  if (markerFahrten !== plan.fahrten) {
    marker.forEach((m) => m.remove());
    marker.clear();
    markerFahrten = plan.fahrten;
  }
  const jetzt = Date.now();
  for (const fahrt of plan.fahrten) {
    const ort = istLive(fahrt) ? null : position(fahrt, jetzt);   // live gefundene Busse erscheinen grün
    let m = marker.get(fahrt);
    if (!ort) {
      if (m) { m.remove(); marker.delete(fahrt); }
    } else if (m) { m.busOrt = ort; m.setLngLat(ort); }
    else {
      const el = document.createElement('div');
      el.className = 'bus';
      el.textContent = fahrt.linie;
      el.classList.toggle('lang', fahrt.linie.length > 2);
      const ziel = fahrt.ziel || 'unbekannt';
      const popup = new maplibregl.Popup({ closeButton: false, focusAfterOpen: false, offset: 13, maxWidth: 'calc(100vw - 20px)', className: 'klein' })
        .setDOMContent(fuelleInfo(document.createElement('div'), ziel, ['Fahrt ohne Live-Daten']));
      popup.on('open', () => folgeBus(marker.get(fahrt)));
      m = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(ort).setPopup(popup).addTo(karte);
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', `Linie ${fahrt.linie} nach ${ziel}, laut Fahrplan`);
      m.busOrt = ort;
      marker.set(fahrt, m);
    }
  }
  wendeFilterAn();
}

// ---------------------------------------------------------------------------
// Filter nach Linien, Betreibern und Antrieb
// ---------------------------------------------------------------------------
// Reihenfolge im Filter; welcher Wagen zu wem gehoert, steht in wagennummern.json. Weitere Namen von dort kommen hinten dazu
const BETREIBER = ['Stadtwerke', 'Westfalenbus', 'Erfmann', 'Schäpers', 'Weilke', 'Theos Reisen', 'Rohlmann', 'Bils'];
const OHNE_NUMMER = 'ohne Zuordnung', OHNE_LIVE = 'ohne Livedaten';
const betreiberVon = (id) => wagenBetreiber.get(id) || OHNE_NUMMER;

// Auswahl als Grundeinstellung plus Ausnahmen: neu startende Linien folgen der Grundeinstellung
class Auswahl {
  constructor() { this.alle = true; this.ausnahmen = new Set(); }
  hat(name) { return this.alle !== this.ausnahmen.has(name); }
  schalte(name) { if (!this.ausnahmen.delete(name)) this.ausnahmen.add(name); }
  kehreUm() { this.alle = !this.alle; }
  setzeZurueck() { this.alle = true; this.ausnahmen.clear(); }
  get vollstaendig() { return this.alle && !this.ausnahmen.size; }
}
const linienWahl = new Auswahl(), betreiberWahl = new Auswahl();
const ANTRIEBE = ['Alle', 'Diesel', 'Elektro'];   // Stellungen des Schiebers
let antriebWahl = 'Alle';   // Diesel und Elektro zeigen nur Fahrzeuge, deren Antrieb bekannt ist
const antriebPasst = (antrieb) => antriebWahl === 'Alle' || antriebWahl === antrieb;
const filterAnzahl = document.getElementById('filter-anzahl');
// Zahl der Busse schnell, aber sichtbar hoch- oder herunterzaehlen, hoechstens 0,7 Sekunden
let gezaehlt = 0, zaehlBild = 0;
function zaehleBis(ziel) {
  cancelAnimationFrame(zaehlBild);
  const von = gezaehlt, ab = performance.now(), dauer = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : Math.min(700, Math.abs(ziel - von) * 45);
  const schritt = (jetzt) => {
    const u = dauer ? Math.min(1, Math.max(0, jetzt - ab) / dauer) : 1;
    filterAnzahl.textContent = gezaehlt = Math.round(von + (ziel - von) * u);
    if (u < 1) zaehlBild = requestAnimationFrame(schritt);
  };
  schritt(ab);
}
const filterTaste = document.getElementById('filter-taste'), filterPopup = document.getElementById('filter');
const filterTabs = [...filterPopup.querySelectorAll('[role=tab]')];

// Alle Linien des Fahrplans, auch die, die gerade nicht fahren
function linienImFahrplan() {
  return planDatei && plan.datum in planDatei.kal ? planDatei.linien : plan.fahrten.map((f) => f.linie);
}

function wendeFilterAn() {
  const linien = new Map(linienImFahrplan().map((l) => [l, 0])), betreiber = new Map([...BETREIBER, ...wagenBetreiber.values(), OHNE_NUMMER, OHNE_LIVE].map((n) => [n, 0]));
  let gesamt = 0, sichtbar = 0;
  const pruefe = (linie, firma, antrieb, m) => {
    linien.set(linie, (linien.get(linie) || 0) + 1);
    betreiber.set(firma, betreiber.get(firma) + 1);
    const weg = !linienWahl.hat(linie) || !betreiberWahl.hat(firma) || !antriebPasst(antrieb);
    gesamt++;
    if (!weg) sichtbar++;
    m.getElement().classList.toggle('weg', weg);
    if (weg && m.getPopup().isOpen()) m.getPopup().remove();
  };
  marker.forEach((m, fahrt) => pruefe(fahrt.linie, OHNE_LIVE, '', m));
  liveMarker.forEach((l, id) => pruefe(l.linie, betreiberVon(id), antriebe.get(id), l.marker));
  const text = `${sichtbar} von ${gesamt}`;
  if (filterTaste.dataset.anzahl !== text) {
    filterTaste.dataset.anzahl = text;
    filterAnzahl.classList.toggle('auswahl', sichtbar < gesamt);
    zaehleBis(sichtbar);   // vorgelesen wird die Beschriftung der Taste
    filterTaste.setAttribute('aria-label', `Busse filtern, ${text} werden angezeigt`);
  }
  for (const l of CONFIG.nichtImFilter) linien.delete(l);
  filterTaste.classList.toggle('aktiv', [...linien.keys()].some((n) => !linienWahl.hat(n)) || [...betreiber.keys()].some((n) => !betreiberWahl.hat(n)) || antriebWahl !== 'Alle');
  if (!filterPopup.open) return;
  const sortiert = [...linien].sort((a, b) => vergleicheLinien(a[0], b[0])), istE = ([l]) => l.startsWith('E');
  zeichneRaster('raster-linien', sortiert.filter((l) => !istE(l)), linienWahl);
  zeichneRaster('raster-e-linien', sortiert.filter(istE), linienWahl, false);
  zeichneRaster('raster-betreiber', [...betreiber], betreiberWahl);
  zeichneSchieber();
  document.querySelector('#tab-inhalt-linien .zuruecksetzen').disabled = linienWahl.vollstaendig;
  document.querySelector('#tab-inhalt-betreiber .zuruecksetzen').disabled = betreiberWahl.vollstaendig && antriebWahl === 'Alle';
  zeichneFahrzeuge();
  zeichneFavoriten();
}

function zeichneRaster(id, eintraege, wahl, mitAnzahl = true) {
  const raster = document.getElementById(id), knoepfe = raster.children;
  if (eintraege.length !== knoepfe.length || eintraege.some(([n], i) => knoepfe[i].dataset.name !== n)) {
    raster.replaceChildren(...eintraege.map(([name]) => {
      const knopf = document.createElement('button');
      knopf.type = 'button';
      knopf.dataset.name = name;
      knopf.append(document.createElement('b'));
      if (mitAnzahl) knopf.append(document.createElement('small'));
      knopf.firstChild.textContent = name;
      knopf.addEventListener('click', () => { wahl.schalte(name); wendeFilterAn(); });
      return knopf;
    }));
  }
  eintraege.forEach(([name, n], i) => {
    knoepfe[i].setAttribute('aria-pressed', wahl.hat(name));
    if (!mitAnzahl) return;
    const text = n === 1 ? '1 Bus' : n + ' Busse';
    if (knoepfe[i].lastChild.textContent !== text) knoepfe[i].lastChild.textContent = text;
  });
}

// Schieber Alle / Diesel / Elektro: ziehen, eine Stellung antippen oder Pfeiltasten
const schieber = document.getElementById('antrieb-schieber'), schieberKnopf = schieber.querySelector('.knopf');
schieber.querySelector('[data-antrieb=Diesel]').insertAdjacentHTML('afterbegin', MOTOR);
schieber.querySelector('[data-antrieb=Elektro]').insertAdjacentHTML('afterbegin', BLATT);
let schieberZug = null;
function zeichneSchieber() {
  const stelle = ANTRIEBE.indexOf(antriebWahl);
  schieber.setAttribute('aria-valuenow', stelle);
  schieber.setAttribute('aria-valuetext', antriebWahl);
  for (const el of schieber.querySelectorAll('[data-antrieb]')) el.classList.toggle('an', el.dataset.antrieb === antriebWahl);
  if (!schieberZug) schieberKnopf.style.transform = `translateX(${stelle * 100}%)`;
}
function stelleSchieber(stelle) {
  const neu = ANTRIEBE[Math.max(0, Math.min(ANTRIEBE.length - 1, stelle))];
  if (neu === antriebWahl) return;
  antriebWahl = neu;
  wendeFilterAn();
}
schieber.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary || e.button !== 0) return;
  const breite = schieberKnopf.offsetWidth, links = schieber.getBoundingClientRect().left + schieber.clientLeft + schieberKnopf.offsetLeft;
  schieberZug = { x: e.clientX, breite, links, ab: ANTRIEBE.indexOf(antriebWahl) * breite, zieht: false };
  schieber.setPointerCapture(e.pointerId);
});
schieber.addEventListener('pointermove', (e) => {
  const z = schieberZug;
  if (!z || (!z.zieht && Math.abs(e.clientX - z.x) < 5)) return;
  z.zieht = true;
  schieber.classList.add('zieht');
  const ort = Math.max(0, Math.min((ANTRIEBE.length - 1) * z.breite, z.ab + e.clientX - z.x));
  schieberKnopf.style.transform = `translateX(${ort}px)`;
  stelleSchieber(Math.round(ort / z.breite));
});
const schieberLos = (e) => {
  const z = schieberZug;
  if (!z) return;
  schieberZug = null;
  schieber.classList.remove('zieht');
  if (e.type === 'pointerup' && !z.zieht) stelleSchieber(Math.floor((e.clientX - z.links) / z.breite));
  zeichneSchieber();   // rastet ein
};
for (const art of ['pointerup', 'pointercancel', 'lostpointercapture']) schieber.addEventListener(art, schieberLos);
schieber.addEventListener('keydown', (e) => {
  const jetzt = ANTRIEBE.indexOf(antriebWahl), neu = { ArrowRight: jetzt + 1, ArrowUp: jetzt + 1, ArrowLeft: jetzt - 1, ArrowDown: jetzt - 1, Home: 0, End: 2 }[e.key];
  if (neu === undefined) return;
  e.preventDefault();
  stelleSchieber(neu);
});

// Live gemeldete Fahrzeuge, die zur Auswahl von Linien und Betreibern passen
let fahrzeugeStand = '', fahrzeugGewaehlt = false;
function zeichneFahrzeuge() {
  if (!insider) return;   // der Tab ist dann ausgeblendet
  const liste = [...liveMarker].map(([id, l]) => ({ id, linie: l.linie, ziel: l.ziel, wagen: l.wagen, firma: betreiberVon(id), antrieb: antriebe.get(id) || '', gelenkbus: gelenkbusse.has(id), details: wagenDetails.get(id) || [], foto: wagenFotos.get(id) || '' }))
    .filter((f) => linienWahl.hat(f.linie) && betreiberWahl.hat(f.firma) && antriebPasst(f.antrieb))
    .sort((a, b) => !a.wagen - !b.wagen || (a.wagen || a.id).localeCompare(b.wagen || b.id));   // erst Wagennummern, dann IDs
  const stand = JSON.stringify(liste);
  if (stand === fahrzeugeStand) return;
  fahrzeugeStand = stand;
  const inhalt = document.getElementById('tab-inhalt-fahrzeuge');
  if (!liste.length) {
    const leer = document.createElement('p');
    leer.textContent = liveMarker.size ? 'Kein aktives Fahrzeug passt zur Auswahl.' : 'Zurzeit sind keine Fahrzeuge mit Livedaten unterwegs.';
    inhalt.replaceChildren(leer);
    return;
  }
  const ul = document.createElement('ul');
  ul.append(...liste.map((f) => {
    const li = document.createElement('li'), knopf = document.createElement('button');
    const nummer = document.createElement('span'), text = document.createElement('span');
    knopf.type = 'button';
    nummer.className = f.wagen ? 'wagen' : 'kennung';
    nummer.textContent = f.wagen || f.id;
    const fahrt = document.createElement('b');
    fahrt.textContent = `${f.linie}: ${f.ziel}`;
    const firma = document.createElement('span');
    firma.className = 'firma';
    firma.textContent = f.firma;
    text.append(fahrt, firma);
    for (const zeile of f.details) {
      const details = document.createElement('small');
      details.textContent = zeile;
      text.append(details);
    }
    knopf.setAttribute('aria-label', `${f.wagen ? 'Wagen' : 'Fahrzeug'} ${nummer.textContent}, Linie ${fahrt.textContent}, ${f.firma}, ${f.antrieb ? f.antrieb + ', ' : ''}${f.gelenkbus ? 'Gelenkbus, ' : ''}${f.details.map((d) => d + ', ').join('')}auf der Karte zeigen`);
    knopf.append(nummer, text);
    if (!f.foto) knopf.insertAdjacentHTML('beforeend', busSymbol(f.antrieb, f.gelenkbus));   // vorgelesen wird die Antriebsart ueber die Taste
    knopf.addEventListener('click', () => zeigeFahrzeug(f.id));
    beiLangemDruck(knopf, () => oeffneTermin(f.id));
    li.append(knopf);
    if (f.foto) { li.className = 'mit-foto'; li.append(busMitFoto(f.foto, `${f.wagen ? 'Wagen' : 'Fahrzeug'} ${nummer.textContent}`, busSymbol(f.antrieb, f.gelenkbus))); }
    return li;
  }));
  inhalt.replaceChildren(ul);
}

// Popup schliessen, Fahrzeug auf der Karte zentrieren und auswaehlen
function zeigeFahrzeug(id) {
  const l = liveMarker.get(id);
  if (!l) { wendeFilterAn(); return; }   // eben erst verschwunden
  fahrzeugGewaehlt = true;   // auf das Fahrzeug zentrieren statt auf die ganze Auswahl
  filterPopup.close();
  for (const m of [...marker.values(), ...[...liveMarker.values()].map((x) => x.marker)]) {
    if (m !== l.marker && m.getPopup().isOpen()) m.getPopup().remove();
  }
  if (!l.marker.getPopup().isOpen()) l.marker.togglePopup();
  karte.flyTo({ center: l.marker.getLngLat(), zoom: Math.max(karte.getZoom(), 15), duration: 1000 });
}

function waehleTab(tab) {
  for (const t of filterTabs) {
    t.setAttribute('aria-selected', t === tab);
    t.tabIndex = t === tab ? 0 : -1;
    document.getElementById(t.getAttribute('aria-controls')).hidden = t !== tab;
  }
}
filterTabs.forEach((tab) => {
  tab.addEventListener('click', () => waehleTab(tab));
  tab.addEventListener('keydown', (e) => {
    const schritt = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!schritt) return;
    const tabs = filterTabs.filter((t) => !t.hidden), neu = tabs[(tabs.indexOf(tab) + schritt + tabs.length) % tabs.length];
    waehleTab(neu);
    neu.focus();
  });
});
waehleTab(document.getElementById('tab-linien'));
for (const [id, wahl] of [['linien', linienWahl], ['betreiber', betreiberWahl]]) {
  document.querySelector(`#tab-inhalt-${id} .umkehren`).addEventListener('click', () => { wahl.kehreUm(); wendeFilterAn(); });
  document.querySelector(`#tab-inhalt-${id} .zuruecksetzen`).addEventListener('click', () => { wahl.setzeZurueck(); if (wahl === betreiberWahl) antriebWahl = 'Alle'; wendeFilterAn(); });
}
filterTaste.addEventListener('click', () => {
  filterPopup.showModal();
  filterPopup.focus({ preventScroll: true });   // sonst waehlt der Browser den ersten Tab aus (blauer Rand)
  wendeFilterAn();
});
document.getElementById('filter-zu').addEventListener('click', () => filterPopup.close());
// Egal wie das Popup geschlossen wird: Karte auf die ausgewaehlten Busse ausrichten
filterPopup.addEventListener('close', () => {
  if (!fahrzeugGewaehlt) zeigeAuswahl();
  fahrzeugGewaehlt = false;
});

// Rand um die Busse: gemessen an den Bedienelementen (samt Notch und Home-Leiste), dazu halber Marker und etwas Luft
function freierRand() {
  const luft = 35, kopf = document.getElementById('kopfleiste').getBoundingClientRect();
  const unten = ['#fussleiste', '#karte .maplibregl-ctrl-attrib', '#live-hinweis:not([hidden])'].map((s) => document.querySelector(s))
    .filter((el) => el && !el.classList.contains('maplibregl-compact-show')).map((el) => el.getBoundingClientRect().top);
  return {
    top: kopf.bottom + luft, bottom: innerHeight - Math.min(...unten) + luft,
    left: kopf.left + luft, right: innerWidth - kopf.right + luft
  };
}
function zeigeAuswahl(bewegung = { duration: 800 }) {   // liefert die Mitte der ausgewaehlten Busse
  let west = Infinity, sued = Infinity, ost = -Infinity, nord = -Infinity;
  for (const m of [...marker.values(), ...[...liveMarker.values()].map((l) => l.marker)]) {
    if (m.getElement().classList.contains('weg')) continue;
    const { lng, lat } = m.getLngLat();
    west = Math.min(west, lng); ost = Math.max(ost, lng);
    sued = Math.min(sued, lat); nord = Math.max(nord, lat);
  }
  if (west === Infinity || !karte) return null;   // kein Bus ausgewaehlt: Ausschnitt bleibt
  karte.fitBounds([[west, sued], [ost, nord]], {
    padding: freierRand(),
    maxZoom: 15, ...bewegung
  });
  return [(west + ost) / 2, (sued + nord) / 2];
}


// ---------------------------------------------------------------------------
// Livedaten: Abgleich mit dem Fahrplan
// ---------------------------------------------------------------------------
// Die Fahrtnummern beider Quellen passen nicht zusammen. Linie + Startzeit +
// Ankunftszeit laut Fahrplan sind dagegen eindeutig und dienen zur Zuordnung.
const live = {
  meldungen: new Map(),   // Fahrtbezeichner -> letzte Meldung
  fahrzeuge: new Map(),   // Fahrzeug-ID -> aktuelle Meldung
  fahrten: new Map(),     // Fahrtbezeichner -> letzte Meldung, auch schon beendete Fahrten
  socket: null
};
const TOLERANZ = 300;   // Sekunden: einzelne Ringfahrten enden live etwas anders als im Fahrplan
let zuordnung = new Map(), verzeichnis = new Map(), verzeichnisVon = null;
function ordneZu() {
  if (verzeichnisVon !== plan.fahrten) {
    verzeichnisVon = plan.fahrten;
    verzeichnis = new Map();
    for (const fahrt of plan.fahrten) {
      const z = fahrt.zeiten, b = fahrt.basis / 1000, k = `${fahrt.linie}|${b + z[0]}`;
      if (!verzeichnis.has(k)) verzeichnis.set(k, []);
      verzeichnis.get(k).push({ fahrt, ende: b + z[z.length - 1] });
    }
  }
  zuordnung = new Map();   // Fahrt laut Fahrplan -> Fahrzeug-ID
  for (const m of live.fahrten.values()) {
    let beste = null;
    m.fahrt = null;
    for (const k of verzeichnis.get(`${m.linie}|${m.start}`) || []) {
      const abw = Math.abs(k.ende - m.ende);
      if (abw <= TOLERANZ && (!beste || abw < beste.abw)) beste = { fahrt: k.fahrt, abw };
    }
    if (beste) m.fahrt = beste.fahrt;
    if (beste && (beste.abw === 0 || !zuordnung.has(beste.fahrt))) zuordnung.set(beste.fahrt, m.id);
  }
}
function istLive(fahrt) {
  if (verzeichnisVon !== plan.fahrten) ordneZu();
  return live.fahrzeuge.has(zuordnung.get(fahrt));
}

function uebernimmLive(features) {
  for (const f of features) {
    const p = f && f.properties, ort = f && f.geometry && f.geometry.coordinates;
    if (!p || !p.fahrtbezeichner) continue;
    if (p.operation === 'DELETE') { live.meldungen.delete(p.fahrtbezeichner); continue; }
    if (!p.fahrzeugid || !ort || !isFinite(ort[0]) || !isFinite(ort[1])) continue;
    live.meldungen.set(p.fahrtbezeichner, {
      id: String(p.fahrzeugid), linie: String(p.linientext || p.linienid || '?'), ziel: p.richtungstext || 'unbekannt',
      ort: [+ort[0], +ort[1]], zeit: +p.visfahrplanlagezst,
      delay: p.delay == null || p.delay === '' ? NaN : +p.delay,   // Sekunden, negativ = zu frueh
      start: +p.abfahrtstart, ende: +p.ankunftziel, naechste: String(p.nachhst || '')   // Kuerzel der naechsten Haltestelle, z. B. LUD_A
    });
  }
  werteLiveAus();
}

function werteLiveAus() {
  const jetzt = Date.now() / 1000;
  live.fahrzeuge.clear();
  for (const [nr, m] of live.meldungen) {
    if (!(jetzt - m.zeit < 3600)) { live.meldungen.delete(nr); continue; }
    live.fahrten.set(nr, m);
    if (jetzt - m.zeit > CONFIG.liveMaxAlter) continue;
    // Ein Bus kann mit beendeter, laufender und naechster Fahrt gemeldet sein: die neueste Meldung gilt
    const bisher = live.fahrzeuge.get(m.id);
    if (!bisher || m.zeit > bisher.zeit) live.fahrzeuge.set(m.id, m);
  }
  for (const [nr, m] of live.fahrten) if (jetzt - m.ende > 6 * 3600) live.fahrten.delete(nr);
  ordneZu();
  zeichneLive();
  zeichneBusse();
}

function liveHinweis(text) {
  const el = document.getElementById('live-hinweis');
  el.hidden = !text;
  el.textContent = text;
}

async function holeLive() {
  try {
    const antwort = await fetch(CONFIG.liveUrl, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!antwort.ok) throw new Error('HTTP ' + antwort.status);
    const daten = await antwort.json();
    if (!Array.isArray(daten.features)) throw new Error('Unerwartetes Format');
    if (live.socket) { live.socket.close(); live.socket = null; }
    live.meldungen.clear();   // Antwort enthaelt immer alle Fahrzeuge
    uebernimmLive(daten.features);
  } catch (e) {
    console.warn('Livedaten nicht abrufbar:', e);
    oeffneSocket();
    werteLiveAus();
  }
  liveHinweis(live.fahrzeuge.size ? '' : 'Zurzeit keine Livedaten – Busse laut Fahrplan');
}

function oeffneSocket() {
  if (live.socket) return;
  const socket = new WebSocket(CONFIG.liveSocket);
  live.socket = socket;
  socket.onmessage = (e) => {
    try {
      const d = JSON.parse(e.data);
      uebernimmLive(Array.isArray(d) ? d : d.features || [d]);
      if (live.fahrzeuge.size) liveHinweis('');
    } catch (fehler) { console.warn('Unlesbare Livemeldung:', fehler); }
  };
  socket.onclose = () => { if (live.socket === socket) live.socket = null; };
}

// Externe Datei: { "FAHRZEUG-ID": { "nummer": "1234", "betreiber": "Stadtwerke", "antrieb": "Diesel", "fahrzeugtyp": "Solowagen",
//   "hersteller": "", "modell": "", "kennzeichen": "", "baujahr": "", "foto": "" }, ... }
// fahrzeugtyp: "Gelenkbus" aendert das Symbol; antrieb: "Diesel", "Elektro" oder leer (unbekannt); leere Angaben werden nicht angezeigt.
// foto: Adresse eines Bildes (https://...), dann bekommt das Bus-Symbol einen Fotoapparat und diesen Link;
//   Instagram-Beitraege oeffnen sich in einem Popup, alles andere in einem neuen Tab.
// Die Kurzform "FAHRZEUG-ID": "1234" gilt weiterhin (ohne Betreiber und Antrieb); Eintraege ohne Nummer erscheinen mit ihrer Fahrzeug-ID.
let wagennummern = new Map(), wagenBetreiber = new Map(), antriebe = new Map(), gelenkbusse = new Set(), wagenDetails = new Map(), wagenFotos = new Map(), wagenAbruf = 0;
async function ladeWagennummern(erzwingen = false, was = 'Wagennummern') {
  const abruf = ++wagenAbruf;
  let ergebnis;
  try {
    // Erzwungen: auch Zwischenspeicher des Servers umgehen
    const url = CONFIG.wagenUrl + (erzwingen ? '?neu=' + Date.now() : '');
    const antwort = await fetch(url, { cache: erzwingen ? 'reload' : 'no-store' });
    if (!antwort.ok) throw new Error('HTTP ' + antwort.status);
    const neu = new Map(), neuAntriebe = new Map(), neuBetreiber = new Map(), neuGelenk = new Set(), neuDetails = new Map(), neuFotos = new Map();
    for (const [id, eintrag] of Object.entries(await antwort.json())) {
      const nr = eintrag && typeof eintrag === 'object' ? eintrag.nummer : eintrag;
      if (/gelenk/i.test(eintrag?.fahrzeugtyp)) neuGelenk.add(id.trim());   // Gelenkbus, Gelenkwagen
      const [hersteller, modell, kennzeichen, baujahr] = ['hersteller', 'modell', 'kennzeichen', 'baujahr'].map((feld) => String(eintrag?.[feld] ?? '').trim());
      const details = [[hersteller, modell].filter(Boolean).join(' '), [kennzeichen, baujahr && 'Baujahr ' + baujahr].filter(Boolean).join(', ')].filter(Boolean);
      if (details.length) neuDetails.set(id.trim(), details);   // bis zu zwei Zeilen
      const foto = String(eintrag?.foto ?? '').trim();
      if (foto) {
        let ziel = null;
        try { ziel = new URL(foto, location.href); } catch { /* wird unten gemeldet */ }
        if (ziel && /^https?:$/.test(ziel.protocol)) neuFotos.set(id.trim(), ziel.href);   // nur Webadressen
        else console.warn(`wagennummern.json: Foto "${foto}" bei ${id} ist keine Webadresse`);
      }
      const firma = String(eintrag?.betreiber ?? '').trim();
      if (firma) neuBetreiber.set(id.trim(), BETREIBER.find((n) => n.toLowerCase() === firma.toLowerCase()) || firma);
      const angabe = String(eintrag?.antrieb ?? '').trim(), antrieb = { diesel: 'Diesel', elektro: 'Elektro' }[angabe.toLowerCase()];
      if (antrieb) neuAntriebe.set(id.trim(), antrieb);
      else if (angabe) console.warn(`wagennummern.json: Antrieb "${angabe}" bei ${id} ist weder Diesel noch Elektro`);
      const wert = String(nr ?? '').trim();
      if (/^\d{4}$/.test(wert)) neu.set(id.trim(), wert);
      else if (wert) console.warn(`wagennummern.json: "${wert}" bei ${id} ist nicht vierstellig`);
    }
    if (abruf !== wagenAbruf) return;   // inzwischen neuer Abruf gestartet
    wagennummern = neu;
    antriebe = neuAntriebe;
    wagenBetreiber = neuBetreiber;
    gelenkbusse = neuGelenk;
    wagenDetails = neuDetails;
    wagenFotos = neuFotos;
    zeichneLive();
    wendeFilterAn();
    ergebnis = `${was} neu geladen (${neu.size} zugeordnet)`;
  } catch (e) {
    console.warn('wagennummern.json nicht lesbar:', e);
    ergebnis = e instanceof SyntaxError
      ? 'wagennummern.json enthält einen Schreibfehler, ' + (wagennummern.size ? 'bisherige Nummern bleiben' : 'keine Wagennummern geladen')
      : 'wagennummern.json konnte nicht geladen werden';
  }
  if (erzwingen && abruf === wagenAbruf) zeigeKurz(ergebnis);
}

const kurzmeldung = document.getElementById('kurzmeldung');
let kurzTimer = 0;
function zeigeKurz(text) {
  kurzmeldung.textContent = text;
  kurzmeldung.hidden = false;
  kurzmeldung.style.top = titelzeile.getBoundingClientRect().bottom + 8 + 'px';   // Titelzeile kann mehrzeilig sein
  clearTimeout(kurzTimer);
  kurzTimer = setTimeout(() => { kurzmeldung.hidden = true; }, 3500);
}

// ---------------------------------------------------------------------------
// Langer Druck auf die Titelzeile: alle Fahrten des Tages laut Fahrplan
// ---------------------------------------------------------------------------
const tagesliste = document.getElementById('tagesliste');
const listeInhalt = document.getElementById('liste-inhalt');
const listeDatum = document.getElementById('liste-datum');
const listeZurueck = document.getElementById('liste-zurueck'), listeVor = document.getElementById('liste-vor');
let listeZeilen = [], listeAbruf = 0;
const linienRang = (l) => [l.replace(/\d+$/, ''), +(l.match(/\d+$/) || [0])[0]];
function vergleicheLinien(a, b) {
  const [ta, na] = linienRang(a), [tb, nb] = linienRang(b);
  return ta < tb ? -1 : ta > tb ? 1 : na - nb;   // 1-34, dann E..., dann N...
}
const mitStrich = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
function nachbar(datum, versatz) {
  return tagAus(+datum.slice(0, 4), +datum.slice(4, 6), +datum.slice(6) + versatz).datum;
}

// Alle Fahrten eines Tages als [{ ab, an, linie, ziel }]
async function fahrtenAm(datum) {
  const zeile = (f) => ({
    ab: f.basis + f.zeiten[0] * 1000, an: f.basis + f.zeiten[f.zeiten.length - 1] * 1000, linie: f.linie, ziel: f.ziel || 'unbekannt'
  });
  const tag = tagAus(+datum.slice(0, 4), +datum.slice(4, 6), +datum.slice(6));
  if (planDatei && datum in planDatei.kal) {
    return planDatei.plaene[planDatei.kal[datum]].map((i) => {
      const [linie, profil, start, ziel] = planDatei.fahrten[i];
      return zeile({ basis: tag.basis + start * 1000, zeiten: planDatei.profile[profil].zeiten, linie: planDatei.linien[linie], ziel: planDatei.ziele[ziel] });
    });
  }
  if (datum === plan.datum) return plan.fahrten.filter((f) => f.heute).map(zeile);
  if (!workerHatZip) return [];
  const nr = 'liste' + listeAbruf;   // Fahrplan stammt aus der ZIP-Datei: Tag dort nachschlagen
  const antwort = await new Promise((ok) => { offen.set(nr, ok); worker.postMessage({ nr, tage: [tag] }); });
  return antwort.fehler ? [] : antwort.fahrten.map(zeile);
}

async function zeigeTag(datum) {
  const abruf = ++listeAbruf;
  const grenzen = planDatei && plan.datum in planDatei.kal ? [planDatei.gueltigVon, planDatei.gueltigBis] : null;
  listeDatum.min = grenzen ? mitStrich(grenzen[0]) : '';
  listeDatum.max = grenzen ? mitStrich(grenzen[1]) : '';
  listeDatum.value = mitStrich(datum);
  listeZurueck.disabled = !!grenzen && datum <= grenzen[0];
  listeVor.disabled = !!grenzen && datum >= grenzen[1];
  const zeilen = await fahrtenAm(datum);
  if (abruf !== listeAbruf) return;   // inzwischen anderer Tag gewaehlt
  listeZeilen = zeilen.sort((a, b) => a.ab - b.ab || vergleicheLinien(a.linie, b.linie) || a.an - b.an);
  document.getElementById('liste-zeilen').replaceChildren(...listeZeilen.map((z) => {
    z.tr = document.createElement('tr');
    for (const text of [zeitFormat.format(z.ab), zeitFormat.format(z.an), z.linie, z.ziel]) z.tr.insertCell().textContent = text;
    return z.tr;
  }));
  const { text, art } = beschreibeTag(datum, listeZeilen.map((z) => z.linie));
  document.getElementById('liste-titel').textContent = `Fahrten am ${text}`;
  listeZeilen.art = art;
  faerbeListe();
  // heute gleich zur aktuellen Uhrzeit springen, sonst zum Tagesanfang
  const naechste = datum === betriebstag(0).datum && listeZeilen.find((z) => !z.alt);
  listeInhalt.scrollTop = naechste ? Math.max(0, naechste.tr.offsetTop - 100) : 0;
}

// Nach Fahrplan: vorbei ab der Ankunft, laufend zwischen Abfahrt und Ankunft, sonst zukuenftig
function faerbeListe() {
  const jetzt = Date.now(), n = listeZeilen.length;
  let vorbei = 0;
  for (const z of listeZeilen) {
    const alt = z.an <= jetzt;
    if (alt) vorbei++;
    z.alt = alt;
    const stand = alt ? 'vorbei' : z.ab <= jetzt ? 'laufend' : '';
    if (z.tr.className !== stand) z.tr.className = stand;
  }
  document.getElementById('liste-stand').textContent = !n ? 'Für diesen Tag liegen keine Fahrplandaten vor'
    : (listeZeilen.art ? listeZeilen.art + ' · ' : '') + `${n} Fahrten` + (vorbei === n ? ', alle vorbei' : vorbei ? `, davon ${vorbei} vorbei` : '');
}
function oeffneListe() {
  if (tagesliste.open) return;
  tagesliste.showModal();
  listeInhalt.focus({ preventScroll: true });
  zeigeTag(betriebstag(0).datum);   // beginnt immer mit heute
}
const gewaehlterTag = () => listeDatum.value.replaceAll('-', '') || betriebstag(0).datum;
listeDatum.addEventListener('change', () => zeigeTag(gewaehlterTag()));
listeZurueck.addEventListener('click', () => zeigeTag(nachbar(gewaehlterTag(), -1)));
listeVor.addEventListener('click', () => zeigeTag(nachbar(gewaehlterTag(), 1)));
setInterval(() => { if (tagesliste.open) faerbeListe(); }, 5000);
document.getElementById('liste-zu').addEventListener('click', () => tagesliste.close());
// Tipp neben das Popup schliesst es, auch ein Tipp auf den Filter-Button darunter (nach Koordinaten, da iOS und Android Tipps am Rand verschieben)
const daneben = (e) => {
  const dialog = [...document.querySelectorAll('dialog[open]')].at(-1);   // oberstes Popup
  if (!dialog) return null;
  const r = dialog.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom ? dialog : null;
};
let druckAussen = null;
document.addEventListener('pointerdown', (e) => { druckAussen = daneben(e); });
document.addEventListener('click', (e) => { if (druckAussen && druckAussen === daneben(e)) druckAussen.close(); });

// Loslassen nach langem Druck zaehlt nirgends als Tipp, auch nicht auf Elementen, die inzwischen darunter erschienen sind
let klickSperre = false;
document.addEventListener('pointerdown', () => { klickSperre = false; }, true);
document.addEventListener('click', (e) => {
  if (!klickSperre) return;
  klickSperre = false;
  e.stopImmediatePropagation();
  e.preventDefault();
}, true);

// Bus-Popups haben kein X: Ein Tipp auf die Karte schliesst sie (MapLibre), ebenso ein Tipp auf andere Bedienelemente oder Escape.
// Nur der Umschalter Fahrplan/Live/GPS laesst sie offen, damit man die Positionen des Busses vergleichen kann
function schliesseBusPopups() {
  for (const m of [...marker.values(), ...[...liveMarker.values()].map((l) => l.marker)]) if (m.getPopup().isOpen()) m.getPopup().remove();
}
document.addEventListener('click', (e) => { if (!e.target.closest('#karte, #ansicht')) schliesseBusPopups(); }, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') schliesseBusPopups(); });
function beiLangemDruck(el, aktion, moeglich = () => true) {
  let timer = 0, ort = null;
  const ende = () => clearTimeout(timer);
  el.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    ort = [e.clientX, e.clientY];
    ende();
    timer = setTimeout(() => { if (moeglich()) { klickSperre = true; aktion(); } }, 550);
  });
  el.addEventListener('pointermove', (e) => { if (ort && Math.hypot(e.clientX - ort[0], e.clientY - ort[1]) > 10) ende(); });
  for (const art of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(art, ende);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
// Insider: langer Druck auf einen gruenen Bus kopiert Wagennummer oder ID. Kopiert wird erst beim Loslassen,
// denn nur dann erlauben Browser (vor allem Safari) den Zugriff auf die Zwischenablage
function kopiereBeiLangemDruck(el, nummer) {
  let text = null, ort = null;
  beiLangemDruck(el, () => {
    text = nummer();
    navigator.vibrate?.(20);
    zeigeKurz(`Loslassen kopiert ${text}`);
  }, () => insider);
  el.addEventListener('pointerdown', (e) => { text = null; ort = [e.clientX, e.clientY]; });
  el.addEventListener('pointermove', (e) => {
    if (text && Math.hypot(e.clientX - ort[0], e.clientY - ort[1]) > 25) { text = null; kurzmeldung.hidden = true; }   // doch Karte verschoben
  });
  for (const art of ['touchend', 'mouseup']) el.addEventListener(art, () => {
    if (!text) return;
    const t = text;
    text = null;
    kopiere(t).then((gut) => zeigeKurz(gut ? `${t} kopiert` : `Kopieren nicht möglich: ${t}`));
  });
}
async function kopiere(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {   // aeltere Browser
    const feld = document.createElement('textarea');
    feld.value = text;
    feld.readOnly = true;
    feld.style.cssText = 'position:fixed;top:0;opacity:0;font-size:16px';
    document.body.append(feld);
    feld.select();
    let gut = false;
    try { gut = document.execCommand('copy'); } catch (f) { /* bleibt false */ }
    feld.remove();
    return gut;
  }
}
beiLangemDruck(titelzeile, () => { letzterTipp = -Infinity; oeffneListe(); });
beiLangemDruck(filterTaste, () => {
  linienWahl.setzeZurueck();
  betreiberWahl.setzeZurueck();
  antriebWahl = 'Alle';
  wendeFilterAn();
  zeigeKurz('Alle Filter zurückgesetzt');
});

// ---------------------------------------------------------------------------
// Favoriten: gespeicherte Filtereinstellungen in einem Cookie
// ---------------------------------------------------------------------------
// Aufbau: Titel~Linien~Betreiber~Antrieb|Titel~... (Antrieb fehlt bei Alle); Auswahl: + (alle ausser) oder - (nur) und Namen, mit Punkt getrennt
const FAVORITEN_COOKIE = 'busradar_favoriten', COOKIE_MAX = 3900;   // Browser erlauben rund 4096 Zeichen
const kodiere = (t) => encodeURIComponent(t).replace(/[~.]/g, (z) => (z === '~' ? '%7E' : '%2E'));
const auswahlText = (w) => (w.alle ? '+' : '-') + [...w.ausnahmen].sort(vergleicheLinien).map(kodiere).join('.');
const favoritText = (f) => [kodiere(f.titel), f.linien, f.betreiber, ...(f.antrieb === 'Diesel' || f.antrieb === 'Elektro' ? [f.antrieb] : [])].join('~');
const jetzigeWahl = () => ({ linien: auswahlText(linienWahl), betreiber: auswahlText(betreiberWahl), antrieb: antriebWahl });

function liesFavoriten() {
  const roh = document.cookie.split('; ').find((c) => c.startsWith(FAVORITEN_COOKIE + '='));
  if (!roh) return [];
  return roh.slice(FAVORITEN_COOKIE.length + 1).split('|').filter(Boolean).flatMap((teil) => {
    try {
      let [titel, linien, betreiber, antrieb] = teil.split('~');
      // Zwischenzeitlich standen die Antriebsarten mit in der Betreiberauswahl
      const namen = betreiber.slice(1).split('.').filter(Boolean), alt = ['Diesel', 'Elektro', 'Antriebsart%20unbekannt'];
      if (namen.some((n) => alt.includes(n))) {
        const an = ['Diesel', 'Elektro'].filter((n) => (betreiber[0] === '+') !== namen.includes(n)), firmen = namen.filter((n) => !alt.includes(n));
        if (an.length === 1) antrieb = an[0];
        betreiber = (firmen.length ? betreiber[0] : '+') + firmen.join('.');
      }
      if (!ANTRIEBE.includes(antrieb)) antrieb = 'Alle';
      return /^[+-]/.test(linien) && /^[+-]/.test(betreiber) ? [{ titel: decodeURIComponent(titel), linien, betreiber, antrieb }] : [];
    } catch (e) { return []; }   // beschaedigter Eintrag
  });
}
// true, wenn der Browser das Cookie wirklich angenommen hat
function schreibeFavoriten(liste) {
  const wert = liste.map(favoritText).join('|');
  if (wert.length > COOKIE_MAX) return false;
  const pfad = location.pathname.replace(/[^/]*$/, '');
  document.cookie = `${FAVORITEN_COOKIE}=${wert}; path=${pfad}; max-age=${wert ? 400 * 24 * 3600 : 0}; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
  return liesFavoriten().map(favoritText).join('|') === wert;
}
let favoriten = liesFavoriten(), favoritenStand = '';
if (favoriten.length) {
  schreibeFavoriten(favoriten);   // Ablaufdatum bei jedem Start verlaengern
  waehleTab(document.getElementById('tab-favoriten'));   // ohne Favoriten oeffnet sich zuerst "Linien"
}

function stelleEin(wahl, text) {
  wahl.alle = text[0] === '+';
  wahl.ausnahmen = new Set(text.slice(1).split('.').filter(Boolean).map(decodeURIComponent));
}
function beschreibeAuswahl(text) {
  const namen = text.slice(1).split('.').filter(Boolean).map(decodeURIComponent).join(', ');
  return text[0] === '+' ? (namen ? 'alle außer ' + namen : 'alle') : (namen ? 'nur ' + namen : 'keine');
}
const beschreibeFavorit = (f) => `Linien: ${beschreibeAuswahl(f.linien)} · Betreiber: ${beschreibeAuswahl(f.betreiber)}${f.antrieb && f.antrieb !== 'Alle' ? ' · Antrieb: ' + f.antrieb : ''}`;

function zeichneFavoriten() {
  const wahl = jetzigeWahl(), stand = JSON.stringify([favoriten, wahl]);
  if (stand === favoritenStand) return;
  favoritenStand = stand;
  const hinweis = document.createElement('p'), ul = document.createElement('ul');
  hinweis.textContent = favoriten.length ? 'Antippen: anwenden · Zur Seite wischen: löschen · Am Griff ≡ ziehen: sortieren'
    : 'Noch keine Favoriten. Stelle unter „Linien“ und „Fahrzeuge“ einen Filter ein und tippe dort auf „Favorit hinzufügen“.';
  ul.append(...favoriten.map((f) => {
    const li = document.createElement('li'), knopf = document.createElement('button');
    const titel = document.createElement('b'), inhalt = document.createElement('small');
    const zeile = document.createElement('div'), griff = document.createElement('button');
    knopf.type = griff.type = 'button';
    knopf.className = 'favorit';
    knopf.setAttribute('aria-pressed', f.linien === wahl.linien && f.betreiber === wahl.betreiber && (f.antrieb || 'Alle') === wahl.antrieb);
    titel.textContent = f.titel;
    inhalt.textContent = beschreibeFavorit(f);
    knopf.append(titel, inhalt);
    knopf.addEventListener('click', () => {
      stelleEin(linienWahl, f.linien);
      stelleEin(betreiberWahl, f.betreiber);
      antriebWahl = f.antrieb || 'Alle';
      wendeFilterAn();
    });
    knopf.addEventListener('keydown', (e) => { if (e.key === 'Delete') loescheFavorit(f); });
    griff.className = 'griff';
    griff.textContent = '≡';
    griff.setAttribute('aria-label', `${f.titel} verschieben, auch mit den Pfeiltasten`);
    zeile.className = 'zeile';
    zeile.append(knopf, griff);
    li.append(zeile);
    favoritZu.set(li, f);
    wischbar(li, zeile, knopf, () => loescheFavorit(f));
    ziehbar(li, griff);
    return li;
  }));
  document.getElementById('tab-inhalt-favoriten').replaceChildren(ul, hinweis);
}
const favoritZu = new WeakMap();   // Listeneintrag -> Favorit

// Zeile nach links oder rechts wischen: ab einem Drittel der Breite (oder mit Schwung) wird geloescht
function wischbar(li, zeile, knopf, loesche) {
  let start = null, dx = 0, wischt = false;
  knopf.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    start = { x: e.clientX, y: e.clientY, zeit: e.timeStamp };
    dx = 0;
  });
  knopf.addEventListener('pointermove', (e) => {
    if (!start) return;
    dx = e.clientX - start.x;
    if (!wischt) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(e.clientY - start.y)) return;
      wischt = true;
      knopf.setPointerCapture(e.pointerId);
      li.classList.add('wischt');
      zeile.classList.remove('zurueck');
    }
    zeile.style.transform = `translateX(${dx}px)`;
  });
  const ende = (e) => {
    if (!start) return;
    const tempo = Math.abs(dx) / Math.max(1, e.timeStamp - start.zeit);   // Pixel je Millisekunde
    const weg = e.type === 'pointerup' && wischt && (Math.abs(dx) > li.offsetWidth / 3 || (Math.abs(dx) > 50 && tempo > 0.6));
    start = null;
    if (!wischt) return;
    wischt = false;
    klickSperre = true;   // das Loslassen ist kein Tipp auf den Favoriten
    setTimeout(() => { klickSperre = false; }, 300);
    zeile.classList.add('zurueck');
    zeile.style.transform = weg ? `translateX(${Math.sign(dx) * 110}%)` : '';
    setTimeout(() => {
      li.classList.remove('wischt');
      if (weg) { loesche(); zeile.style.transform = ''; }
    }, 180);
  };
  knopf.addEventListener('pointerup', ende);
  knopf.addEventListener('pointercancel', ende);
}

// Am Griff ziehen aendert die Reihenfolge; am Rand der Liste wird mitgescrollt
function ziehbar(li, griff) {
  let y0 = 0, y = 0, takt = 0;
  const lage = () => {
    const liste = document.getElementById('tab-inhalt-favoriten'), r = liste.getBoundingClientRect();
    const vorher = liste.scrollTop;
    if (y < r.top + 28) liste.scrollTop -= 6; else if (y > r.bottom - 28) liste.scrollTop += 6;
    y0 -= liste.scrollTop - vorher;
    const mitte = (el) => { const b = el.getBoundingClientRect(); return b.top + b.height / 2; };
    li.style.transform = `translateY(${y - y0}px)`;
    // Nachbarn ruecken um die gezogene Zeile herum, sie selbst bleibt im Dokument an ihrem Platz
    for (let n; (n = li.nextElementSibling) && mitte(li) > mitte(n);) { y0 += n.offsetHeight; li.before(n); li.style.transform = `translateY(${y - y0}px)`; }
    for (let n; (n = li.previousElementSibling) && mitte(li) < mitte(n);) { y0 -= n.offsetHeight; li.after(n); li.style.transform = `translateY(${y - y0}px)`; }
  };
  griff.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    e.preventDefault();
    griff.setPointerCapture(e.pointerId);
    y0 = y = e.clientY;
    li.classList.add('zieht');
    clearInterval(takt);
    takt = setInterval(lage, 16);
  });
  griff.addEventListener('pointermove', (e) => { if (takt) { y = e.clientY; lage(); } });
  const ende = () => {
    if (!takt) return;
    clearInterval(takt);
    takt = 0;
    li.classList.remove('zieht');
    li.style.transform = '';
    speichereReihenfolge();
  };
  griff.addEventListener('pointerup', ende);
  griff.addEventListener('pointercancel', ende);
  griff.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' && li.previousElementSibling) li.previousElementSibling.before(li);
    else if (e.key === 'ArrowDown' && li.nextElementSibling) li.nextElementSibling.after(li);
    else return;
    e.preventDefault();
    griff.focus();
    speichereReihenfolge();
  });
}
function speichereReihenfolge() {
  const neu = [...document.querySelectorAll('#tab-inhalt-favoriten li')].map((li) => favoritZu.get(li));
  if (schreibeFavoriten(neu)) favoriten = neu;
  else { zeigeKurz('Reihenfolge konnte nicht gespeichert werden'); favoritenStand = ''; zeichneFavoriten(); }
  favoritenStand = JSON.stringify([favoriten, jetzigeWahl()]);
}

function loescheFavorit(f) {
  const rest = favoriten.filter((x) => x !== f);
  if (!schreibeFavoriten(rest)) { zeigeKurz('Favorit konnte nicht gelöscht werden'); return; }
  favoriten = rest;
  zeichneFavoriten();
  zeigeKurz(`Favorit „${f.titel}“ gelöscht`);
}

const favoritDialog = document.getElementById('favorit-dialog'), favoritTitel = document.getElementById('favorit-titel');
const gleicherTitel = () => favoriten.findIndex((f) => f.titel.toLowerCase() === favoritTitel.value.trim().toLowerCase());
function pruefeTitel() {   // vorhandener Titel wird ersetzt, das steht dann auf der Taste
  favoritTitel.setCustomValidity(favoritTitel.value.trim() ? '' : 'Bitte einen Titel eingeben');
  document.getElementById('favorit-speichern').textContent = gleicherTitel() >= 0 ? 'Ersetzen' : 'Speichern';
}
for (const knopf of filterPopup.querySelectorAll('.merken')) {
  knopf.addEventListener('click', () => {
    favoritTitel.value = '';
    pruefeTitel();
    document.getElementById('favorit-inhalt').textContent = beschreibeFavorit(jetzigeWahl());
    favoritDialog.showModal();
    favoritTitel.focus();
  });
}
favoritTitel.addEventListener('input', pruefeTitel);
document.getElementById('favorit-abbrechen').addEventListener('click', () => favoritDialog.close());
favoritDialog.querySelector('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const neu = { titel: favoritTitel.value.trim(), ...jetzigeWahl() };
  const stelle = gleicherTitel(), liste = [...favoriten];
  if (stelle >= 0) liste[stelle] = neu; else liste.push(neu);
  if (!schreibeFavoriten(liste)) {
    schreibeFavoriten(favoriten);   // bisherigen Stand behalten
    document.getElementById('favorit-inhalt').textContent = liste.map(favoritText).join('|').length > COOKIE_MAX
      ? 'Kein Platz mehr im Cookie. Lösche zuerst einen anderen Favoriten.'
      : 'Der Browser hat das Cookie nicht gespeichert. Sind Cookies für diese Seite erlaubt?';
    return;
  }
  favoriten = liste;
  favoritDialog.close();
  waehleTab(document.getElementById('tab-favoriten'));   // zeigt den neuen Eintrag
  zeichneFavoriten();
});

// Doppeltipp auf die Titelzeile laedt die Seite samt Wagennummern neu
async function ladeAllesNeu() {
  zeigeKurz('Wird neu geladen …');
  try {
    if (location.protocol.startsWith('http')) {   // frische HTML-Datei holen, das ersetzt die zwischengespeicherte
      const seite = await fetch(location.href.split('#')[0], { cache: 'reload' });
      if (!seite.ok) throw new Error('HTTP ' + seite.status);
      // auch Programm und Gestaltung frisch holen, und zwar in der Fassung, die die neue Seite einbindet
      const neu = new DOMParser().parseFromString(await seite.text(), 'text/html');
      await Promise.all([...neu.querySelectorAll('script[src*="busradarneo.js"], link[href*="busradarneo.css"]')].map(async (el) => {
        const datei = await fetch(el.getAttribute('src') || el.getAttribute('href'), { cache: 'reload' });
        if (!datei.ok) throw new Error('HTTP ' + datei.status);
        await datei.text();
      }));
    }
  } catch (e) {   // z. B. offline: laufende Seite behalten, nur die Wagennummern versuchen
    console.warn('Seite nicht neu ladbar:', e);
    await ladeWagennummern(true);
    zeigeKurz('Seite nicht erreichbar. ' + kurzmeldung.textContent);
    return;
  }
  try { sessionStorage.setItem('neuGeladen', '1'); } catch (e) { /* nur fuer die Meldung nach dem Neustart */ }
  location.reload();
}
function wurdeNeuGeladen() {
  try {
    const ja = sessionStorage.getItem('neuGeladen') === '1';
    sessionStorage.removeItem('neuGeladen');
    return ja;
  } catch (e) { return false; }
}
let letzterTipp = -Infinity;
titelzeile.addEventListener('click', (e) => {
  if (e.timeStamp - letzterTipp < 450) {
    letzterTipp = -Infinity;
    ladeAllesNeu();
  } else letzterTipp = e.timeStamp;
});


// Ansichten der gruenen Marker:
//   fahrplan: planmaessige Position ohne Verspaetung
//   live:     planmaessige Position um die gemeldete Verspaetung verschoben (laeuft zwischen den Abfragen weiter)
//   gps:      zuletzt gemeldete Position
// Ohne passende Fahrt im Fahrplan gilt immer die gemeldete Position
let ansicht = 'fahrplan', umschaltAnteil = 1, umschaltBild = 0;
const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
const meterZwischen = (a, b) => Math.hypot((a[0] - b[0]) * 68600, (a[1] - b[1]) * 111250);
function setzeMarker(l) {
  const ziel = ansicht === 'gps' || !l.soll ? l.live : ansicht === 'live' ? l.prognose : l.soll;
  const a = l.abOrt && umschaltAnteil < 1 ? l.abOrt : null;   // waehrend des Umschaltens von dort unterwegs
  l.hier = a ? [a[0] + umschaltAnteil * (ziel[0] - a[0]), a[1] + umschaltAnteil * (ziel[1] - a[1])] : ziel;
  l.marker.busOrt = l.hier;
  l.marker.setLngLat(l.hier);
}
const ansichtTasten = [...document.querySelectorAll('#ansicht button')];
function waehleAnsicht(neu) {
  if (neu === ansicht) return;
  ansicht = neu;
  for (const t of ansichtTasten) {
    t.setAttribute('aria-checked', t.dataset.ansicht === neu);
    t.tabIndex = t.dataset.ansicht === neu ? 0 : -1;
  }
  cancelAnimationFrame(umschaltBild);
  liveMarker.forEach((l) => { l.abOrt = l.hier; });   // auch mitten in einer Bewegung ohne Sprung
  const dauer = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : CONFIG.umschaltDauer;
  let beginn = null;
  const bild = (zeit) => {
    beginn ??= zeit;
    const t = dauer ? Math.min(1, (zeit - beginn) / dauer) : 1;
    umschaltAnteil = easeInOut(t);
    liveMarker.forEach(setzeMarker);
    zeichneAuswahl();
    if (t < 1) umschaltBild = requestAnimationFrame(bild);
  };
  umschaltAnteil = 0;
  zeichneLive();   // Farben und Popups gehoeren zur Ansicht
  umschaltBild = requestAnimationFrame(bild);
}
ansichtTasten.forEach((taste, i) => {
  taste.addEventListener('click', () => waehleAnsicht(taste.dataset.ansicht));
  taste.addEventListener('keydown', (e) => {
    const schritt = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!schritt) return;
    const neu = ansichtTasten[(i + schritt + ansichtTasten.length) % ansichtTasten.length];
    waehleAnsicht(neu.dataset.ansicht);
    neu.focus();
  });
});

// Eigene Position: Der Standort wird erst nach dem ersten Tipp abgefragt und verlaesst das Geraet nicht.
// Danach laeuft der blaue Punkt mit, die Karte bleibt stehen. Naechster Tipp: zurueck zur eigenen Position,
// oder, wenn sie schon in der Mitte liegt, Punkt entfernen. Waehrend der Suche bricht ein Tipp sie ab.
const standortTaste = document.getElementById('standort');
let standortBeobachter = null, standortMarker = null, standortKreis = null, standortOrt = null, standortZentrieren = false;
// Kreis mit dem Umkreis fuer die Fahrzeugdetails; Durchmesser in Pixeln haengt von der Zoomstufe ab (Weltbreite 512 * 2^Zoom)
function bemisseKreis() {
  if (!standortKreis) return;
  const meterJePixel = 40075016.7 * Math.cos(standortOrt[1] * Math.PI / 180) / (512 * 2 ** karte.getZoom());
  standortKreis.getElement().style.width = standortKreis.getElement().style.height = 2 * CONFIG.naheUmkreis / meterJePixel + 'px';
}
if (karte) karte.on('zoom', bemisseKreis);
function zentriereStandort() {
  standortZentrieren = false;
  standortTaste.classList.remove('sucht');
  karte.flyTo({ center: standortOrt, zoom: Math.max(karte.getZoom(), 15), duration: 1000 });
}
function beobachteStandort() {
  if (standortBeobachter !== null) return;
  standortBeobachter = navigator.geolocation.watchPosition((p) => {
    standortOrt = [p.coords.longitude, p.coords.latitude];
    if (!standortMarker) {
      const kreis = document.createElement('div');
      kreis.className = 'eigener-kreis';
      standortKreis = new maplibregl.Marker({ element: kreis, anchor: 'center' }).setLngLat(standortOrt).addTo(karte);
      const el = document.createElement('div');
      el.className = 'eigener-punkt';
      standortMarker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(standortOrt).addTo(karte);
    } else { standortMarker.setLngLat(standortOrt); standortKreis.setLngLat(standortOrt); }
    bemisseKreis();
    standortTaste.classList.add('an');
    standortTaste.setAttribute('aria-pressed', 'true');
    if (standortZentrieren) zentriereStandort();
  }, (fehler) => {
    const verweigert = fehler.code === 1;
    if (!verweigert && !standortZentrieren) return;   // kurzer Aussetzer: Punkt bleibt an der letzten Stelle
    const gesucht = standortZentrieren;
    entferneStandort();
    if (gesucht) {
      zeigeKurz(verweigert ? 'Standort nicht freigegeben. Bitte in den Einstellungen des Browsers erlauben.' : 'Eigene Position konnte nicht ermittelt werden');
    }
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
}
function beendeStandort() {
  if (standortBeobachter !== null) navigator.geolocation.clearWatch(standortBeobachter);
  standortBeobachter = null;
}
function standortInMitte() {   // hoechstens 30 Pixel daneben, unabhaengig von der Zoomstufe
  const punkt = karte.project(standortOrt), mitte = karte.project(karte.getCenter());
  return Math.hypot(punkt.x - mitte.x, punkt.y - mitte.y) <= 30;
}
function entferneStandort() {
  beendeStandort();
  if (standortMarker) { standortMarker.remove(); standortKreis.remove(); standortMarker = standortKreis = null; }
  standortOrt = null;
  standortZentrieren = false;
  standortTaste.classList.remove('an', 'sucht');
  standortTaste.setAttribute('aria-pressed', 'false');
}
standortTaste.addEventListener('click', () => {
  if (!karte) return;
  if (!navigator.geolocation) { zeigeKurz('Dieser Browser kann die eigene Position nicht ermitteln'); return; }
  if (standortZentrieren) { entferneStandort(); return; }
  if (standortOrt) {
    if (standortInMitte()) entferneStandort(); else zentriereStandort();
    return;
  }
  standortZentrieren = true;
  standortTaste.classList.add('sucht');
  beobachteStandort();
});
document.addEventListener('visibilitychange', () => {   // im Hintergrund keinen Standort abfragen
  if (document.hidden) { if (standortOrt) beendeStandort(); } else if (standortOrt) beobachteStandort();
});

// Planmaessige Position, um die Verspaetung versetzt. Neue Verspaetungswerte gehen gleitend ein.
function prognose(l, m, jetzt) {
  const gemeldet = Math.min(m.delay, CONFIG.liveMaxVerspaetung);   // hoehere Werte zaehlen nur bis zur Obergrenze
  if (l.fahrt !== m.fahrt) { l.fahrt = m.fahrt; l.delayVon = l.delayNach = gemeldet; l.delayAb = jetzt; }
  const u = Math.min(1, (jetzt - l.delayAb) / (CONFIG.liveGleiten * 1000));
  const delay = isFinite(l.delayVon) ? l.delayVon + u * (l.delayNach - l.delayVon) : l.delayNach;
  if (isFinite(gemeldet) && gemeldet !== l.delayNach) { l.delayVon = delay; l.delayNach = gemeldet; l.delayAb = jetzt; }
  if (!isFinite(delay)) return l.soll;
  const abfahrt = m.fahrt.basis + m.fahrt.zeiten[0] * 1000;
  // vor der Abfahrt melden wartende Busse negative Werte: Sie bleiben an der Starthaltestelle
  return position(m.fahrt, jetzt < abfahrt ? Math.min(abfahrt, jetzt - delay * 1000) : jetzt - delay * 1000, true);
}

const liveMarker = new Map();
// Fahrzeug aus einem Google-Kalender hervorheben: Steht dort gerade ein Termin mit Wagennummer (oder Fahrzeug-ID) im Titel,
// bekommt dieser Bus fuer alle Besucher einen goldenen Rand. Kalender-ID und API-Schluessel stehen in kalender.json;
// der Kalender muss oeffentlich sein. Ohne Angaben dort passiert nichts.
let kalender = null, kalenderTermine = [];
async function ladeKalender() {
  try {
    kalender ??= await fetch('kalender.json', { cache: 'no-cache' }).then((a) => (a.ok ? a.json() : {}));
    const id = String(kalender.kalenderId ?? '').trim(), schluessel = String(kalender.schluessel ?? '').trim();
    if (!id || !schluessel) return;
    const jetzt = Date.now(), anfrage = new URLSearchParams({
      key: schluessel, singleEvents: 'true', timeMin: new Date(jetzt).toISOString(), timeMax: new Date(jetzt + 1000).toISOString(),
      fields: 'items(summary,end)'
    });
    const antwort = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(id)}/events?${anfrage}`, { cache: 'no-store' });
    if (!antwort.ok) {
      const grund = await antwort.json().then((a) => a.error?.message, () => '');
      throw new Error([`HTTP ${antwort.status}`, grund].filter(Boolean).join(': '));
    }
    kalenderTermine = ((await antwort.json()).items || []).map((t) => ({
      nummern: String(t.summary || '').toUpperCase().match(/[A-Z0-9]+/g) || [],
      bis: t.end?.dateTime ? Date.parse(t.end.dateTime) : Infinity   // ganztaegig: bis der Kalender ihn nicht mehr meldet
    }));
    zeichneLive();
  } catch (e) {   // z. B. offline: letzter Stand gilt bis zum Ende des Termins
    console.warn('Kalender:', e);
  }
}

// Langer Druck auf einen Bus in der Fahrzeugliste: Maske mit Beginn und Ende seiner Fahrt. Die Taste oeffnet den ausgefuellten
// Termin im Google Kalender des Geraets, gespeichert wird er erst dort. Schreibrechte braucht die App dafuer nicht.
const terminMaske = document.getElementById('termin'), terminVon = document.getElementById('termin-von'), terminBis = document.getElementById('termin-bis');
const terminFehler = document.getElementById('termin-fehler');
let terminTitel = '';
const alsEingabe = (ms) => {   // Ortszeit Muenster im Format der Eingabefelder
  const b = berlin(ms), z = (n) => String(n).padStart(2, '0');
  return `${b.year}-${z(b.month)}-${z(b.day)}T${z(b.hour)}:${z(b.minute)}`;
};
function oeffneTermin(id) {
  const m = live.fahrzeuge.get(id), wagen = liveMarker.get(id)?.wagen;
  if (!m || terminMaske.open) return;
  navigator.vibrate?.(20);
  terminTitel = `Wagen ${wagen || id}`;
  document.getElementById('termin-titel').textContent = terminTitel;
  document.getElementById('termin-fahrt').textContent = `${m.linie}: ${m.ziel}`;
  terminVon.value = alsEingabe(m.start * 1000);
  terminBis.value = alsEingabe(m.ende * 1000);
  terminFehler.textContent = '';
  terminMaske.showModal();
}
for (const feld of [terminVon, terminBis]) feld.addEventListener('input', () => { terminFehler.textContent = ''; });
document.getElementById('termin-zu').addEventListener('click', () => terminMaske.close());
document.getElementById('termin-hinzu').addEventListener('click', (e) => {
  const fehler = !terminVon.value || !terminBis.value ? 'Bitte Beginn und Ende angeben.' : terminBis.value <= terminVon.value ? 'Das Ende muss nach dem Beginn liegen.' : '';
  terminFehler.textContent = fehler;
  if (fehler) { e.preventDefault(); return; }
  const kurz = (wert) => wert.slice(0, 16).replace(/[-:]/g, '') + '00', angaben = new URLSearchParams({
    action: 'TEMPLATE', text: terminTitel, dates: `${kurz(terminVon.value)}/${kurz(terminBis.value)}`, ctz: 'Europe/Berlin'
  });
  const ziel = String(kalender?.kalenderId ?? '').trim();
  if (ziel) angaben.set('src', ziel);   // waehlt gleich den Kalender aus, der die Busse markiert
  e.currentTarget.href = `https://calendar.google.com/calendar/render?${angaben}`;
  setTimeout(() => terminMaske.close());
});

const haltNamen = new Map();   // Kuerzel -> Name ohne Steig, gefuellt von ladeHaltestellen
// Farbe nach der Verspaetung, die CSS-Datei blendet zwischen den Farben ueber. Ohne Angabe und in der Ansicht Fahrplan gruen
function faerbeNachVerspaetung(l, m) {
  const stufe = ansicht === 'fahrplan' ? 0 : CONFIG.verspaetungsStufen.filter((grenze) => m.delay > grenze).length;
  if (l.el.dataset.verspaetung !== String(stufe)) l.el.dataset.verspaetung = stufe;
  const name = `Linie ${m.linie} nach ${m.ziel}` + (stufe ? `, ${Math.round(m.delay / 60)} min Verspätung` : '');
  if (l.name !== name) { l.name = name; l.el.setAttribute('aria-label', name); }
}
function zeichneLive() {
  if (!karte) return;
  if (verzeichnisVon !== plan.fahrten) ordneZu();
  const jetzt = Date.now();
  for (const [id, l] of liveMarker) {
    if (!live.fahrzeuge.has(id)) { l.marker.remove(); liveMarker.delete(id); }
  }
  const markiert = new Set(kalenderTermine.filter((t) => t.bis > jetzt).flatMap((t) => t.nummern));
  for (const [id, m] of live.fahrzeuge) {
    let l = liveMarker.get(id);
    if (!l) {
      const el = document.createElement('div');
      el.className = 'bus live';
      const info = document.createElement('div');
      const popup = new maplibregl.Popup({ closeButton: false, focusAfterOpen: false, offset: 18, maxWidth: 'calc(100vw - 20px)' }).setDOMContent(info);
      popup.on('open', () => { if (!haltNamen.size) ladeHaltestellen(); ausgewaehlt = id; zeichneAuswahl(); folgeBus(l.marker); });
      popup.on('close', () => { if (ausgewaehlt === id) { ausgewaehlt = null; zeichneAuswahl(); } });
      l = { el, info, von: m.ort, nach: m.ort, ab: jetzt };
      l.marker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(m.ort).setPopup(popup).addTo(karte);
      el.setAttribute('role', 'button');
      liveMarker.set(id, l);
      kopiereBeiLangemDruck(el, () => liveMarker.get(id)?.wagen || id);
    }
    const wagen = wagennummern.get(id) || (/^\d{4}$/.test(id) ? id : '');
    if (l.linie !== m.linie || l.ziel !== m.ziel || l.wagen !== wagen) {
      l.linie = m.linie; l.ziel = m.ziel; l.wagen = wagen;
      l.el.textContent = m.linie;
      l.el.classList.toggle('lang', m.linie.length > 2);
      // Die Schnittstelle liefert derzeit einen Code statt der aufgedruckten Wagennummer
    }
    faerbeNachVerspaetung(l, m);
    const mein = markiert.has(id) || (!!wagen && markiert.has(wagen));
    l.el.classList.toggle('markiert', mein);
    l.info.toggleAttribute('data-markiert', mein);   // faerbt das ganze Popup
    const u = Math.min(1, (jetzt - l.ab) / (CONFIG.liveGleiten * 1000));
    const hier = [l.von[0] + u * (l.nach[0] - l.von[0]), l.von[1] + u * (l.nach[1] - l.von[1])];
    if (m.ort[0] !== l.nach[0] || m.ort[1] !== l.nach[1]) {   // sanft zur neuen Position gleiten
      const weit = Math.hypot((m.ort[0] - hier[0]) * 68600, (m.ort[1] - hier[1]) * 111250) > 1500;
      l.von = weit ? m.ort : hier; l.nach = m.ort; l.ab = jetzt;
      l.live = l.von;
    } else l.live = hier;
    l.soll = m.fahrt ? position(m.fahrt, jetzt, true) : null;
    l.prognose = m.fahrt ? prognose(l, m, jetzt) : null;
    l.abstand = l.soll ? meterZwischen(l.soll, l.live) : 0;
    setzeMarker(l);
    const nahe = !!standortOrt && meterZwischen(standortOrt, l.live) <= CONFIG.naheUmkreis;   // gemeldete Position des Busses
    const zeilen = insider || nahe ? [(wagen ? `Wagen ${wagen}` : `ID: ${id}`) + (wagenBetreiber.has(id) ? ` (${wagenBetreiber.get(id)})` : ''), ...(wagenDetails.get(id) || [])] : [];
    const antrieb = antriebe.get(id) || '', gelenkbus = gelenkbusse.has(id), foto = insider || nahe ? wagenFotos.get(id) || '' : '';
    const naechste = ansicht === 'fahrplan' ? '' : haltNamen.get(m.naechste) || '';   // beschreibt den tatsaechlichen Stand
    const stand = JSON.stringify([m.ziel, zeilen, antrieb, gelenkbus, foto, naechste]);
    if (l.stand !== stand) { l.stand = stand; fuelleInfo(l.info, m.ziel, zeilen, antrieb, gelenkbus, foto, naechste); }
  }
  zeichneAuswahl();
}

// Ausgewählter Bus: roter Punkt an der GPS-Position, gestrichelte Linie zum Marker (in der Ansicht GPS weder noch)
let ausgewaehlt = null, livePunkt = null, stilBereit = false;
function zeichneAuswahl() {
  const l = liveMarker.get(ausgewaehlt);
  const abstand = !l || !l.soll || ansicht === 'gps' ? 0 : ansicht === 'live' ? meterZwischen(l.prognose, l.live) : l.abstand;
  const zeigen = abstand > CONFIG.abweichungAb;
  if (zeigen) {
    if (!livePunkt) {
      const el = document.createElement('div');
      el.className = 'live-punkt';
      livePunkt = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(l.live).addTo(karte);
    } else livePunkt.setLngLat(l.live);
  } else if (livePunkt) { livePunkt.remove(); livePunkt = null; }
  if (!stilBereit) return;
  karte.getSource('auswahl').setData({
    type: 'FeatureCollection',
    features: zeigen ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [l.live, l.hier] } }] : []
  });
}
// Der dunkle Stil von OpenFreeMap ist fast schwarz auf schwarz: Strassen, Wasser und Namen aufhellen
const DUNKLE_KARTE = {
  background: { 'background-color': '#17191c' }, water: { 'fill-color': '#1d3044' }, waterway: { 'line-color': '#1d3044' },
  landuse_park: { 'fill-color': '#1c2a21' }, building: { 'fill-color': '#212529', 'fill-outline-color': '#2d3237' },
  highway_path: { 'line-color': '#3b4147' }, highway_minor: { 'line-color': '#383d43' },
  highway_major_casing: { 'line-color': '#23272b' }, highway_major_inner: { 'line-color': '#50575f' }, highway_major_subtle: { 'line-color': '#50575f' },
  highway_motorway_casing: { 'line-color': '#23272b' }, highway_motorway_inner: { 'line-color': '#6b6350' }, highway_motorway_subtle: { 'line-color': '#6b6350' },
  railway: { 'line-color': '#474d54' }, railway_dashline: { 'line-color': '#24272b' },
  water_name: { 'text-color': '#7fa3c7', 'text-halo-color': '#17191c' }
};
for (const id of ['highway_name_other', 'highway_name_motorway']) DUNKLE_KARTE[id] = { 'text-color': '#b4bbc3', 'text-halo-color': '#17191c' };
for (const id of ['other', 'suburb', 'village', 'town', 'city', 'city_large', 'state']) DUNKLE_KARTE['place_' + id] = { 'text-color': '#d5dae0', 'text-halo-color': '#17191c' };
function hellereKarte() {
  for (const [id, farben] of Object.entries(DUNKLE_KARTE)) {
    if (!karte.getLayer(id)) continue;   // Stil wurde geaendert
    for (const [name, wert] of Object.entries(farben)) karte.setPaintProperty(id, name, wert);
  }
}
// Nur Karte und Namen: Haltestellen, Bahnhoefe, Geschaefte, Ladestationen, Flughaefen und alle anderen Orte mit Symbol entfernen
function ohneOrte() {
  for (const ebene of karte.getStyle().layers) if (['poi', 'aerodrome_label'].includes(ebene['source-layer'])) karte.removeLayer(ebene.id);
}
function wechsleKartenstil() {
  if (!karte) return;
  stilBereit = false;   // bis der neue Stil geladen ist
  karte.setStyle(dunkel.matches ? CONFIG.stilDunkel : CONFIG.stil, { diff: false });
}
if (karte) karte.on('style.load', () => {
  if (dunkel.matches) hellereKarte();
  ohneOrte();
  karte.addSource('auswahl', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  karte.addLayer({
    id: 'auswahl', type: 'line', source: 'auswahl',
    paint: { 'line-color': dunkel.matches ? '#ff5a52' : '#d91e18', 'line-width': 3, 'line-dasharray': [2, 1.5] }
  });
  legeLinienAn();
  legeHaltestellenAn();
  stilBereit = true;
  zeichneStufen(true);
  zeichneAuswahl();
});

// ---------------------------------------------------------------------------
// Haltestellen: eigener Modus der Karte, ohne Busse und deren Bedienelemente
// ---------------------------------------------------------------------------
const kartenmodusTaste = document.getElementById('kartenmodus');
kartenmodusTaste.insertAdjacentHTML('beforeend', busSymbol('', false));
let haltestellenModus = false, haltestellen = null, haltestellenAbruf = null, gewaehlteHaltestelle = null;
// Beim Wechsel erscheinen und verschwinden die Haltestellen in Ringen von der Mitte nach aussen. Jeder Ring hat zwei Ebenen: das
// fertige Symbol und einen Kreis, der es waehrend der Bewegung vertritt (die Groesse eines Kreises laesst sich fluessig aendern)
const RINGE = 20, WECHSEL = { karte: 1400, erst: 0, dann: 450, verteilt: 650, einzeln: 300 };   // Millisekunden
const GROESSE = [[10, .3], [13, .65], [15, 1], [18, 1.3]];   // Zoomstufe, Groesse des Symbols
const stufen = Array(RINGE).fill(0), gezeichneteStufen = [];   // 0 = weg, 1 = ganz da, kurz darueber beim Aufpoppen
const symbolEbenen = stufen.map((_, k) => `haltestellen-${k}`);
let gruppe = [];   // alle Steige der ausgewaehlten Haltestelle, der angetippte eingeschlossen
const gruppenDaten = () => ({ type: 'FeatureCollection', features: gruppe });
const haltestellenDaten = () => haltestellen || { type: 'FeatureCollection', features: [] };

function haltestellenSymbol(masstab) {   // gelber Kreis mit gruenem Rand und H, 20 Pixel gross
  const n = 20 * masstab, flaeche = document.createElement('canvas');
  flaeche.width = flaeche.height = n;
  const c = flaeche.getContext('2d');
  c.scale(masstab, masstab);
  c.fillStyle = '#00703c'; c.beginPath(); c.arc(10, 10, 10, 0, 2 * Math.PI); c.fill();
  c.fillStyle = '#ffd500'; c.beginPath(); c.arc(10, 10, 8, 0, 2 * Math.PI); c.fill();
  c.fillStyle = '#00703c'; c.fillRect(6, 5, 2.4, 10); c.fillRect(11.6, 5, 2.4, 10); c.fillRect(7, 8.8, 6, 2.4);
  return c.getImageData(0, 0, n, n);
}
// Linienverlaeufe des Tagesnetzes unter den Haltestellen: je Strassenabschnitt liegen alle Linien nebeneinander, in den Farben der
// Stadtwerke, auf einem gemeinsamen Rand. Die Strassennamen bleiben darueber lesbar
const LINIEN_BREITE = [[10, 1.1], [13, 1.8], [15, 3], [18, 5]], LINIEN_LUECKE = .4;   // Zoomstufe, Pixel
let linienNetz = null, linienAbruf = null;
const linienDaten = () => linienNetz || { type: 'FeatureCollection', features: [] };
const jeZoom = (wert) => ['interpolate', ['linear'], ['zoom'], ...LINIEN_BREITE.flatMap(([zoom, breite]) => [zoom, wert(breite)])];
const linienDeckkraft = () => (haltestellenModus ? 1 : 0);
function legeLinienAn() {
  const ebenen = karte.getStyle().layers.filter((e) => e.id !== 'auswahl' && e['source-layer'] !== 'boundary');   // Grenzen liegen im dunklen Stil ueber den Strassennamen
  const unter = ebenen[ebenen.findLastIndex((e) => e.type !== 'symbol') + 1]?.id;   // erste der obersten Beschriftungen
  const blende = { duration: wenigerBewegung.matches ? 0 : 600, delay: 0 };
  karte.addSource('linien', { type: 'geojson', data: linienDaten() });
  karte.addLayer({
    id: 'linien-rand', type: 'line', source: 'linien', filter: ['has', 'n'], layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': dunkel.matches ? '#17191c' : '#ffffff', 'line-width': jeZoom((b) => ['+', ['*', ['get', 'n'], b + LINIEN_LUECKE], 2]),
      'line-opacity': linienDeckkraft(), 'line-opacity-transition': blende
    }
  }, unter);
  karte.addLayer({
    id: 'linien', type: 'line', source: 'linien', filter: ['has', 'versatz'], layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['get', 'farbe'], 'line-width': jeZoom((b) => b), 'line-offset': jeZoom((b) => ['*', ['get', 'versatz'], b + LINIEN_LUECKE]),
      'line-opacity': linienDeckkraft(), 'line-opacity-transition': blende
    }
  }, unter);
}
function blendeLinien() {   // beim Wechsel des Modus, zusammen mit den Haltestellen
  if (stilBereit) for (const id of ['linien-rand', 'linien']) karte.setPaintProperty(id, 'line-opacity', linienDeckkraft());
}
function ladeLinien() {
  linienAbruf ??= (async () => {
    try {
      const antwort = await fetch(CONFIG.linienUrl, { cache: 'no-cache', signal: AbortSignal.timeout(15000) });
      if (!antwort.ok) throw new Error('HTTP ' + antwort.status);
      const { farben, abschnitte } = await antwort.json(), features = [];
      for (const { linien, weg } of abschnitte) {
        const geometry = { type: 'LineString', coordinates: weg }, n = linien.length;
        features.push({ type: 'Feature', geometry, properties: { n } });
        linien.forEach((linie, i) => features.push({ type: 'Feature', geometry, properties: { linie, farbe: farben[linie] || '#5f6670', versatz: i - (n - 1) / 2 } }));
      }
      linienNetz = { type: 'FeatureCollection', features };
      if (stilBereit) karte.getSource('linien').setData(linienNetz);
    } catch (e) {
      console.warn('linien.json nicht lesbar:', e);
      linienAbruf = null;   // beim naechsten Wechsel noch einmal
    }
  })();
  return linienAbruf;
}
function legeHaltestellenAn() {   // nach jedem Laden des Kartenstils
  karte.addImage('haltestelle', haltestellenSymbol(4), { pixelRatio: 4 });
  karte.addSource('haltestellen', { type: 'geojson', data: haltestellenDaten() });
  const sofort = { duration: 0 };
  symbolEbenen.forEach((id, k) => {
    const filter = ['==', ['get', 'ring'], k];
    karte.addLayer({
      id: id + '-kreis', type: 'circle', source: 'haltestellen', filter,
      paint: {
        'circle-color': '#ffd500', 'circle-stroke-color': '#00703c', 'circle-radius': 0, 'circle-stroke-width': 0, 'circle-opacity': 0, 'circle-stroke-opacity': 0,
        'circle-radius-transition': sofort, 'circle-stroke-width-transition': sofort, 'circle-opacity-transition': sofort, 'circle-stroke-opacity-transition': sofort
      }
    });
  });
  symbolEbenen.forEach((id, k) => {
    karte.addLayer({
      id, type: 'symbol', source: 'haltestellen', filter: ['==', ['get', 'ring'], k],
      layout: {
        'icon-image': 'haltestelle', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
        'icon-size': ['interpolate', ['linear'], ['zoom'], ...GROESSE.flat()]
      },
      paint: { 'icon-opacity': 0, 'icon-opacity-transition': sofort }
    });
  });
  karte.addSource('steige', { type: 'geojson', data: gruppenDaten() });   // Steige der ausgewaehlten Haltestelle
  karte.addLayer({
    id: 'steige', type: 'symbol', source: 'steige',
    layout: {
      'icon-image': 'haltestelle', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
      'icon-size': ['interpolate', ['linear'], ['zoom'], ...GROESSE.flat()]
    },
    paint: { 'icon-opacity': 1, 'icon-opacity-transition': { duration: 300 } }
  });
}
function symbolGroesse(zoom) {
  if (zoom <= GROESSE[0][0]) return GROESSE[0][1];
  for (let i = 1; i < GROESSE.length; i++) {
    const [z0, g0] = GROESSE[i - 1], [z1, g1] = GROESSE[i];
    if (zoom <= z1) return g0 + (g1 - g0) * (zoom - z0) / (z1 - z0);
  }
  return GROESSE.at(-1)[1];
}
function zeichneStufen(alle = false) {
  if (!stilBereit) return;
  const g = symbolGroesse(karte.getZoom()), setze = (id, werte) => { for (const [name, wert] of Object.entries(werte)) karte.setPaintProperty(id, name, wert, { validate: false }); };
  stufen.forEach((s, k) => {
    if (!alle && gezeichneteStufen[k] === s) return;
    gezeichneteStufen[k] = s;
    const bewegt = s > 0 && s !== 1;
    setze(symbolEbenen[k], { 'icon-opacity': s >= 1 ? sichtbar : 0 });
    setze(symbolEbenen[k] + '-kreis', { 'circle-radius': 8 * g * s, 'circle-stroke-width': 2 * g * s, 'circle-opacity': bewegt ? sichtbar : 0, 'circle-stroke-opacity': bewegt ? sichtbar : 0 });
  });
}
// Solange eine Haltestelle ausgewaehlt ist, sind alle anderen ausgeblendet. Ihre Steige bleiben sichtbar, der angetippte steht als
// groesseres Symbol ueber der Karte
let sichtbar = 1, sichtbarBild = 0, gruppenTimer = 0;
function zeigeGruppe(steige) {
  clearTimeout(gruppenTimer);
  gruppe = steige;
  if (!stilBereit) return;
  karte.getSource('steige').setData(gruppenDaten());
  karte.setPaintProperty('steige', 'icon-opacity', 1);
}
function entferneGruppe(ausblenden) {   // sofort oder, beim Wechsel zu den Bussen, weich
  clearTimeout(gruppenTimer);
  if (ausblenden && stilBereit) karte.setPaintProperty('steige', 'icon-opacity', 0);
  gruppenTimer = setTimeout(() => zeigeGruppe([]), ausblenden ? 350 : 0);
}
function blendeHaltestellen(ziel) {
  cancelAnimationFrame(sichtbarBild);
  const start = sichtbar, ab = performance.now();
  const bild = () => {
    const u = wenigerBewegung.matches ? 1 : Math.min(1, (performance.now() - ab) / 300);
    sichtbar = start + (ziel - start) * u;
    zeichneStufen(true);
    if (u < 1) sichtbarBild = requestAnimationFrame(bild);
    else if (ziel === 1) entferneGruppe(false);
  };
  bild();
}
// Grosse Symbole: eines fuer den ausgewaehlten Steig, beim Wischen auch das des Nachbarn. Beide aendern ihre Groesse mit dem Finger
const kleineMarke = () => 20 * symbolGroesse(karte.getZoom()) / 48;   // so gross wie die uebrigen Symbole
let marken = new Map(), wuchs = 1, wuchsBild = 0;   // Seite -> Marker; wuchs: 0 bis 1 beim Oeffnen
function zeichneMarken() {
  for (const seite of seiten) {
    const s = seite === stelle ? 1 - Math.abs(anteil) : seite === nachbarseite ? Math.abs(anteil) : 0;
    let m = marken.get(seite);
    if (!s) { m?.remove(); marken.delete(seite); continue; }
    if (!m) {
      const el = document.createElement('div');
      el.className = 'haltestellen-marke';
      el.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="#ffd500" stroke="#00703c" stroke-width="2"/><path d="M6 5h2.4v3.8h3.2V5H14v10h-2.4v-3.8H8.4V15H6z" fill="#00703c"/></svg>';
      m = new maplibregl.Marker({ element: el }).setLngLat(seite.ort).addTo(karte);
      marken.set(seite, m);
    }
    const klein = kleineMarke(), el = m.getElement();
    el.style.zIndex = s >= .5 ? 2 : 1;
    el.firstChild.style.transform = `scale(${klein + (1 - klein) * s * wuchs})`;
  }
}
function lasseWachsen() {
  cancelAnimationFrame(wuchsBild);
  const ab = performance.now();
  const bild = () => {
    const u = wenigerBewegung.matches ? 1 : Math.min(1, (performance.now() - ab) / 500);
    wuchs = Math.max(0, aufpoppen(u));
    zeichneMarken();
    if (u < 1) wuchsBild = requestAnimationFrame(bild);
  };
  bild();
}
function entferneMarken(ganz) {   // schrumpfen auf die uebliche Groesse oder, beim Wechsel zu den Bussen, ganz weg
  cancelAnimationFrame(wuchsBild);
  for (const alte of marken.values()) {
    if (wenigerBewegung.matches) { alte.remove(); continue; }
    const svg = alte.getElement().firstChild;
    svg.animate([{ transform: getComputedStyle(svg).transform }, { transform: `scale(${ganz ? 0 : kleineMarke()})` }], { duration: 300, easing: 'ease-in', fill: 'forwards' }).onfinish = () => alte.remove();
  }
  marken = new Map();
}
let stufenBild = 0, busTimer = 0, busBewegungen = [];
const aufpoppen = (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;   // schiesst kurz ueber das Ziel hinaus
function bewegeHaltestellen(an, warten) {
  cancelAnimationFrame(stufenBild);
  const ab = performance.now() + warten, ziel = an ? 1 : 0;
  const bild = () => {
    let fertig = true;
    const vergangen = performance.now() - ab;
    stufen.forEach((s, k) => {
      const u = wenigerBewegung.matches ? 1 : Math.min(1, Math.max(0, (vergangen - k / (RINGE - 1) * WECHSEL.verteilt) / WECHSEL.einzeln));
      if (u < 1) fertig = false;
      if (s !== ziel) stufen[k] = u === 1 ? ziel : u === 0 ? 1 - ziel : an ? Math.max(0, aufpoppen(u)) : 1 - u * u;
      if (stufen[k] === 1 && u < 1 && an) stufen[k] = 1.0001;
    });
    zeichneStufen();
    if (!fertig) stufenBild = requestAnimationFrame(bild);
  };
  bild();
}
function bewegeBusse(an, warten, um) {   // einer nach dem anderen, von innen nach aussen um den angegebenen Ort
  clearTimeout(busTimer);
  busBewegungen.forEach((b) => b.cancel());
  busBewegungen = [];
  if (an) document.body.classList.remove('ohne-busse');
  if (wenigerBewegung.matches) { document.body.classList.toggle('ohne-busse', !an); return; }
  const mitte = karte.project(um), abstand = (m) => { const p = karte.project(m.getLngLat()); return Math.hypot(p.x - mitte.x, p.y - mitte.y); };
  const liste = [...marker.values(), ...[...liveMarker.values()].map((l) => l.marker)].filter((m) => !m.getElement().classList.contains('weg'))
    .map((m) => [abstand(m), m.getElement()]).sort((x, y) => x[0] - y[0]);
  const weg = { width: '0px', height: '0px', fontSize: '0px', borderWidth: '0px', boxShadow: '0 0 0 rgba(0, 0, 0, 0)' };
  busBewegungen = liste.map(([, el], i) => el.animate(an ? [weg, {}] : [{}, weg], {
    delay: warten + i / Math.max(1, liste.length - 1) * WECHSEL.verteilt, duration: WECHSEL.einzeln, fill: an ? 'backwards' : 'both',
    easing: an ? 'cubic-bezier(.3, 1.6, .6, 1)' : 'ease-in'
  }));
  if (!an) busTimer = setTimeout(() => {   // fertig: ganz ausblenden, auch Busse, die inzwischen dazugekommen sind
    document.body.classList.add('ohne-busse');
    busBewegungen.forEach((b) => b.cancel());
    busBewegungen = [];
  }, warten + WECHSEL.verteilt + WECHSEL.einzeln);
}
function ordneRinge() {   // um die Mitte des Ausschnitts, mit dem die Haltestellenansicht beginnt
  const { clientWidth, clientHeight } = document.getElementById('karte'), { lng, lat } = karte.getCenter();
  const rand = Math.hypot(clientWidth, clientHeight) / 2 * 48000 / 2 ** Math.max(karte.getZoom(), CONFIG.haltestellenAb);   // Meter von der Mitte bis in die Ecke
  for (const f of haltestellen.features) f.properties.ring = Math.min(RINGE - 1, Math.floor(meterZwischen(f.geometry.coordinates, [lng, lat]) / rand * RINGE));
  if (stilBereit) karte.getSource('haltestellen').setData(haltestellen);
}
async function ladeStadtbusHalte() {   // null, falls die Datei fehlt: dann erscheinen alle Haltestellen
  try {
    const antwort = await fetch(CONFIG.stadtbusHalteUrl, { cache: 'no-cache', signal: AbortSignal.timeout(10000) });
    if (!antwort.ok) throw new Error('HTTP ' + antwort.status);
    const { halte } = await antwort.json();
    if (!Array.isArray(halte) || !halte.length) throw new Error('Unerwartetes Format');
    return new Set(halte.map(String));
  } catch (e) {
    console.warn('haltestellen.json nicht lesbar:', e);
    return null;
  }
}
function ladeHaltestellen() {   // liefert true, sobald die Haltestellen da sind
  if (haltestellen) return Promise.resolve(true);
  return haltestellenAbruf ??= (async () => {
    try {
      const [antwort, stadtbus] = await Promise.all([fetch(CONFIG.haltestellenUrl, { signal: AbortSignal.timeout(15000) }), ladeStadtbusHalte()]);
      if (!antwort.ok) throw new Error('HTTP ' + antwort.status);
      const daten = await antwort.json();
      if (!Array.isArray(daten.features) || !daten.features.length) throw new Error('Unerwartetes Format');
      for (const { properties: p } of daten.features) if (p?.kbez && p.lbez) haltNamen.set(p.kbez, p.lbez.replace(/ [A-Z]\d?$/, ''));
      zeichneLive();   // naechste Haltestelle in den Popups
      haltestellen = {
        type: 'FeatureCollection', features: daten.features.filter((f) => f.geometry?.type === 'Point' && f.properties?.lbez && (!stadtbus || stadtbus.has(String(f.properties.nr))))
          .map((f) => ({ type: 'Feature', geometry: f.geometry, properties: { ...f.properties, ring: 0 } }))
      };
      ordneRinge();
      return true;
    } catch (e) {
      console.warn('Haltestellen nicht abrufbar:', e);
      return false;
    } finally { haltestellenAbruf = null; }
  })();
}
async function waehleKartenmodus(an) {
  haltestellenModus = an;
  document.body.classList.toggle('haltestellen', an);   // blendet die Bedienelemente der Busse aus
  kartenmodusTaste.setAttribute('aria-label', an ? 'Busse anzeigen' : 'Haltestellen anzeigen');
  kartenmodusTaste.title = an ? 'Busse' : 'Haltestellen';
  if (an) ladeLinien();
  blendeLinien();
  schliesseHaltestelle(true);
  folge = null;
  for (const m of [...marker.values(), ...[...liveMarker.values()].map((l) => l.marker)]) if (m.getPopup().isOpen()) m.togglePopup();
  karte.getCanvas().style.cursor = '';
  const hier = karte.getCenter();
  if (!an) {   // Karte auf die ausgewaehlten Busse ausrichten
    const ziel = zeigeAuswahl({ duration: WECHSEL.karte, easing: easeInOut });
    bewegeHaltestellen(false, WECHSEL.erst);
    bewegeBusse(true, WECHSEL.dann, ziel || hier);
    return;
  }
  karte.stop();   // der Ausschnitt bleibt, nur aus grosser Entfernung zoomt die Karte heran
  if (karte.getZoom() < CONFIG.haltestellenAb) karte.easeTo({ zoom: CONFIG.haltestellenAb, duration: WECHSEL.karte, easing: easeInOut });
  bewegeBusse(false, WECHSEL.erst, hier);
  const beginn = performance.now();
  if (!haltestellen) kartenmodusTaste.classList.add('sucht');
  const da = await ladeHaltestellen();
  kartenmodusTaste.classList.remove('sucht');
  if (!haltestellenModus) return;   // inzwischen zurueckgeschaltet
  if (da) ordneRinge();
  if (da) bewegeHaltestellen(true, Math.max(0, WECHSEL.dann - (performance.now() - beginn)));
  else { waehleKartenmodus(false); zeigeKurz('Haltestellen konnten nicht geladen werden'); }
}
// Popup einer Haltestelle: im Hochformat in den unteren, im Querformat in den rechten zwei Dritteln. Die Haltestelle steht im Drittel daneben
const haltestellenTafel = document.getElementById('haltestelle'), querformat = matchMedia('(orientation: landscape)');
function zentriereHaltestelle(dauer) {   // alle Steige zusammen; liegen sie weit auseinander, zoomt die Karte weniger nah heran
  const { clientWidth: breite, clientHeight: hoehe } = document.getElementById('karte');
  const kopf = document.getElementById('kopfleiste').getBoundingClientRect(), quer = querformat.matches;   // Titelzeile (hoch) und Notch (quer) verdecken einen Teil des Drittels
  const ziel = quer ? [(kopf.left - 10 + breite / 3) / 2, hoehe / 2] : [breite / 2, Math.max(hoehe / 6, (kopf.bottom + hoehe / 3) / 2)];
  const rand = 28;   // halbes grosses Symbol und etwas Luft
  const platz = quer ? [2 * (breite / 3 - ziel[0] - rand), 2 * (ziel[1] - kopf.bottom - rand)] : [breite - 2 * (kopf.left + rand), 2 * (hoehe / 3 - ziel[1] - rand)];
  // Weltkoordinaten der Mercator-Karte von 0 bis 1, die Welt ist bei Zoomstufe z 512 * 2^z Pixel breit
  const xs = gruppe.map((f) => f.geometry.coordinates[0] / 360), ys = gruppe.map((f) => Math.log(Math.tan(Math.PI / 4 + f.geometry.coordinates[1] * Math.PI / 360)) / (2 * Math.PI));
  const [west, ost, sued, nord] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const passt = Math.min(...[[platz[0], ost - west], [platz[1], nord - sued]].map(([pixel, welt]) => (welt > 0 ? Math.log2(Math.max(40, pixel) / 512 / welt) : Infinity)));
  const mitte = [(west + ost) / 2 * 360, (Math.atan(Math.exp((sued + nord) * Math.PI)) - Math.PI / 4) * 360 / Math.PI];
  karte.easeTo({
    center: mitte, zoom: Math.min(passt, Math.max(karte.getZoom(), CONFIG.haltestellenZoom)),
    offset: [ziel[0] - breite / 2, ziel[1] - hoehe / 2], duration: dauer, easing: easeInOut
  });
}
let tafelBewegung = null;
function bewegeTafel(auf, danach) {
  const vorher = tafelBewegung, lage = vorher ? getComputedStyle(haltestellenTafel).transform : null;   // mitten in der Gegenbewegung von dort weiter
  const draussen = querformat.matches ? 'translateX(105%)' : 'translateY(105%)';
  tafelBewegung = null;
  if (wenigerBewegung.matches) { vorher?.cancel(); danach(); return; }
  const bewegung = haltestellenTafel.animate(
    [{ transform: lage || (auf ? draussen : 'none') }, { transform: auf ? 'none' : draussen }],
    { duration: auf ? 450 : 300, easing: auf ? 'cubic-bezier(.2, .8, .3, 1)' : 'ease-in', fill: 'forwards' }
  );
  vorher?.cancel();
  tafelBewegung = bewegung;
  bewegung.onfinish = () => { tafelBewegung = null; danach(); bewegung.cancel(); };
}
// Das Popup hat eine Seite je Steig, sichtbar ist die ausgewaehlte und beim Wischen eine benachbarte. Nach der letzten folgt wieder die erste
const seitenFeld = document.getElementById('haltestelle-seiten');
let seiten = [], gewaehlteSeite = null;
let stelle = null, nachbarseite = null, anteil = 0, seitenBild = 0;   // anteil: 0 = stelle, 1 = nachbarseite rechts davon, -1 = links davon
function neueSeite(f) {
  const el = document.createElement('div');
  el.className = 'seite';
  el.innerHTML = '<header><h2></h2></header><div class="inhalt"></div>';
  el.querySelector('h2').textContent = f.properties.lbez;
  return { el, punkt: document.createElement('i'), inhalt: el.lastChild, name: f.properties.lbez, nr: String(f.properties.nr), ort: f.geometry.coordinates, abfahrten: null, fehler: false, abruf: 0, stand: '' };
}
const seiteNeben = (seite, schritt) => seiten[(seiten.indexOf(seite) + schritt + seiten.length) % seiten.length];
function zeichneSeiten() {
  for (const seite of seiten) {
    const s = seite === stelle ? 1 - Math.abs(anteil) : seite === nachbarseite ? Math.abs(anteil) : 0;   // Punkt: waechst und faerbt sich mit dem Finger
    seite.punkt.style.width = 7 + 11 * s + 'px';
    seite.punkt.style.opacity = .3 + .7 * s;
    const lage = seite === stelle ? -anteil : anteil && seite === nachbarseite ? Math.sign(anteil) - anteil : null;
    seite.el.style.visibility = lage === null ? 'hidden' : '';
    seite.el.style.transform = `translateX(${(lage || 0) * 100}%)`;
  }
  zeichneMarken();
}
const haltestelleZu = document.getElementById('haltestelle-zu');
const richteSchliessenAus = () => { haltestelleZu.style.height = gewaehlteSeite.el.firstChild.offsetHeight + 'px'; };   // mittig zum Namen, auch wenn er zwei Zeilen braucht
function waehleSeite(seite) {
  if (seite === gewaehlteSeite) return;
  gewaehlteSeite = seite;
  gewaehlteHaltestelle = seite.ort;
  for (const s of seiten) { s.el.classList.toggle('aktiv', s === seite); s.el.inert = s !== seite; }
  haltestellenTafel.setAttribute('aria-label', seite.name);
  if (!haltestellenTafel.hidden) richteSchliessenAus();
  starteAbfahrten();
}
function schiebeSeiten(neu) {   // folgt dem Finger
  neu = Math.max(-1, Math.min(1, neu));
  if (neu && Math.sign(neu) !== Math.sign(anteil)) nachbarseite = seiteNeben(stelle, Math.sign(neu));
  anteil = neu;
  zeichneSeiten();
}
function rasteSeiten(ziel) {   // gleitet zur Nachbarseite (1 oder -1) oder zurueck (0)
  cancelAnimationFrame(seitenBild);
  waehleSeite(ziel ? nachbarseite : stelle);
  const start = anteil, ab = performance.now(), dauer = 120 + 230 * Math.abs(ziel - start);
  const bild = () => {
    const u = wenigerBewegung.matches ? 1 : Math.min(1, (performance.now() - ab) / dauer);
    anteil = start + (ziel - start) * (1 - (1 - u) ** 3);
    if (u === 1) { if (ziel) stelle = nachbarseite; anteil = 0; }
    zeichneSeiten();
    if (u < 1) seitenBild = requestAnimationFrame(bild);
  };
  bild();
}
function wechsleSeite(seite, richtung) {   // Tipp auf einen anderen Steig oder Pfeiltaste, die Karte bleibt stehen
  if (seite === gewaehlteSeite) return;
  cancelAnimationFrame(seitenBild);
  stelle = gewaehlteSeite;
  nachbarseite = seite;
  if (!richtung) {   // kuerzester Weg
    const weg = (seiten.indexOf(seite) - seiten.indexOf(stelle) + seiten.length) % seiten.length;
    richtung = weg <= seiten.length / 2 ? 1 : -1;
  }
  anteil = richtung * 1e-4;
  rasteSeiten(richtung);
}
let zug = null, zugEnde = 0;
seitenFeld.addEventListener('pointerdown', (e) => {
  if (seiten.length < 2 || !gewaehlteHaltestelle || !e.isPrimary || e.button) return;
  cancelAnimationFrame(seitenBild);   // laufende Bewegung uebernehmen
  if (anteil && gewaehlteSeite === nachbarseite) { [stelle, nachbarseite] = [nachbarseite, stelle]; anteil -= Math.sign(anteil); }
  zug = { id: e.pointerId, x: e.clientX, y: e.clientY, basis: anteil, zieht: false, letztes: e.clientX, zeit: e.timeStamp, tempo: 0 };
});
seitenFeld.addEventListener('pointermove', (e) => {
  if (!zug || e.pointerId !== zug.id) return;
  if (!zug.zieht) {
    const dx = Math.abs(e.clientX - zug.x), dy = Math.abs(e.clientY - zug.y);
    if (dx < 8 && dy < 8) return;
    if (dx <= dy) { beendeZug(e); return; }   // senkrecht: die Liste rollt
    zug.zieht = true;
    zug.x = zug.letztes = e.clientX;
    zug.ab = e.timeStamp;
    seitenFeld.setPointerCapture(e.pointerId);
    seitenFeld.classList.add('zieht');
  }
  const dauer = e.timeStamp - zug.zeit;
  if (dauer > 0) { zug.tempo = .6 * (e.clientX - zug.letztes) / dauer + .4 * zug.tempo; zug.letztes = e.clientX; zug.zeit = e.timeStamp; }
  const rest = Math.max(0, 1 - (e.timeStamp - zug.ab) / 120);   // die uebernommene Bewegung laeuft nebenher aus, so zaehlt jeder schnelle Wischer
  schiebeSeiten(zug.basis * rest - (e.clientX - zug.x) / seitenFeld.clientWidth);
});
function beendeZug(e) {
  if (!zug || e.pointerId !== zug.id) return;
  const { zieht, tempo, zeit } = zug, richtung = Math.sign(anteil);
  zug = null;
  seitenFeld.classList.remove('zieht');
  if (zieht) zugEnde = performance.now();
  if (!gewaehlteHaltestelle || !anteil) return;
  const schwung = zieht && e.type === 'pointerup' && e.timeStamp - zeit < 80 && Math.abs(tempo) > .35;   // Pixel je Millisekunde
  rasteSeiten(schwung ? (Math.sign(tempo) === -richtung ? richtung : 0) : Math.abs(anteil) > .4 ? richtung : 0);
}
seitenFeld.addEventListener('pointerup', beendeZug);
seitenFeld.addEventListener('pointercancel', beendeZug);
seitenFeld.addEventListener('click', (e) => { if (performance.now() - zugEnde < 100) { e.preventDefault(); e.stopPropagation(); } }, true);   // Wischen ist kein Tipp auf ein Foto
seitenFeld.addEventListener('dragstart', (e) => e.preventDefault());

// Abfahrten eines Steigs: mit Minuten und Fahrzeug, wenn der Bus gerade Livedaten sendet (beide Quellen nennen
// dieselbe Fahrtkennung), sonst nur mit der Uhrzeit laut Fahrplan
let abfahrtenTakt = 0;
async function holeAbfahrten(seite) {
  const abruf = ++seite.abruf, gilt = () => abruf === seite.abruf && gewaehlteHaltestelle && seiten.includes(seite);
  try {
    const antwort = await fetch(`${CONFIG.haltestellenUrl}/${encodeURIComponent(seite.nr)}/abfahrten?sekunden=${CONFIG.abfahrtenVorschau}`, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!antwort.ok) throw new Error('HTTP ' + antwort.status);
    const daten = await antwort.json();
    if (!Array.isArray(daten)) throw new Error('Unerwartetes Format');
    if (!gilt()) return;
    seite.abfahrten = daten.filter((a) => a?.fahrtbezeichner && String(a.einsteigeverbot) !== 'true')
      .map((a) => ({ fahrt: a.fahrtbezeichner, linie: String(a.linientext || '?'), ziel: a.richtungstext || 'unbekannt', ab: +(a.tatsaechliche_abfahrtszeit || a.abfahrtszeit), plan: +(a.abfahrtszeit || a.tatsaechliche_abfahrtszeit) }))
      .filter((a) => a.ab > 0).sort((a, b) => a.ab - b.ab || vergleicheLinien(a.linie, b.linie));
    seite.fehler = false;
  } catch (e) {
    if (!gilt()) return;
    console.warn('Abfahrten nicht abrufbar:', e);
    seite.fehler = true;   // zuletzt geladene bleiben stehen
  }
  zeichneAbfahrten(seite);
}
function zeichneAbfahrten(seite) {
  const jetzt = Date.now() / 1000, zeilen = [];
  for (const a of seite.abfahrten || []) {
    const bus = live.meldungen.get(a.fahrt), rest = a.ab - jetzt;
    if (rest < -30) continue;
    if (!bus || jetzt - bus.zeit > CONFIG.liveMaxAlter) { zeilen.push({ linie: a.linie, ziel: a.ziel, uhrzeit: zeitFormat.format(a.plan * 1000) }); continue; }
    zeilen.push({
      linie: a.linie, ziel: a.ziel, min: Math.max(0, Math.floor(rest / 60)), bekannt: [wagennummern, antriebe, gelenkbusse, wagenDetails, wagenFotos].some((liste) => liste.has(bus.id)), antrieb: antriebe.get(bus.id) || '', gelenkbus: gelenkbusse.has(bus.id),
      foto: insider ? wagenFotos.get(bus.id) || '' : '', wagen: insider ? (wagennummern.has(bus.id) ? `Wagen ${wagennummern.get(bus.id)}` : `ID: ${bus.id}`) : ''
    });
  }
  const hinweis = zeilen.length ? '' : seite.abfahrten ? 'Keine Abfahrten in den nächsten zwei Stunden' : seite.fehler ? 'Abfahrten konnten nicht geladen werden' : 'Abfahrten werden geladen …';
  const stand = JSON.stringify([hinweis, zeilen]);
  if (stand === seite.stand) return;   // nichts Neues: Antippen und Vorlesen nicht stoeren
  seite.stand = stand;
  if (hinweis) {
    const p = document.createElement('p');
    p.textContent = hinweis;
    seite.inhalt.replaceChildren(p);
    return;
  }
  const ul = document.createElement('ul');
  ul.append(...zeilen.map((z) => {
    const li = document.createElement('li');
    li.innerHTML = '<b></b><span class="ziel"></span><span class="ab"><span class="min"></span><span class="fahrzeug"></span></span>';
    const [linie, ziel, ab] = li.children, [min, fahrzeug] = ab.children;
    linie.textContent = z.linie;
    ziel.textContent = z.ziel.replace(/\//g, '/\u200b');   // darf nach dem Schraegstrich umbrechen
    if (z.uhrzeit) {
      min.className = 'uhrzeit';
      min.textContent = z.uhrzeit;
      fahrzeug.remove();
      return li;
    }
    const symbol = busSymbol(z.antrieb, z.gelenkbus);
    if (z.wagen) {
      const wagen = document.createElement('small');
      wagen.textContent = z.wagen;
      ziel.append(wagen);
    }
    if (z.foto) fahrzeug.append(busMitFoto(z.foto, z.wagen, symbol)); else if (z.bekannt) fahrzeug.innerHTML = symbol;
    else fahrzeug.remove();   // nichts ueber das Fahrzeug bekannt
    min.textContent = z.min ? `${z.min} min` : 'jetzt';
    return li;
  }));
  seite.inhalt.replaceChildren(ul);
}
function starteAbfahrten() {
  holeAbfahrten(gewaehlteSeite);
  for (const seite of new Set([seiteNeben(gewaehlteSeite, 1), seiteNeben(gewaehlteSeite, -1)])) {   // schon bereit, wenn man wischt
    if (seite !== gewaehlteSeite && !seite.abfahrten) holeAbfahrten(seite);
  }
  clearInterval(abfahrtenTakt);
  let runde = 0;
  abfahrtenTakt = setInterval(() => { if (document.hidden) return; seiten.forEach(zeichneAbfahrten); if (++runde * 5 % CONFIG.liveTakt === 0) holeAbfahrten(gewaehlteSeite); }, 5000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && gewaehlteHaltestelle) holeAbfahrten(gewaehlteSeite); });
const stationVon = (f) => String(f.properties.nr).slice(0, -2);   // die letzten beiden Ziffern der Nummer zaehlen die Steige
let ansichtDavor = null, zurueckBis = 0;   // Ausschnitt, aus dem die Haltestelle angetippt wurde
function oeffneHaltestelle(f) {
  if (performance.now() >= zurueckBis) ansichtDavor = { center: karte.getCenter(), zoom: karte.getZoom() };   // sonst laeuft noch die Fahrt dorthin zurueck
  zeigeGruppe(haltestellen.features.filter((g) => stationVon(g) === stationVon(f))
    .sort((a, b) => a.properties.lbez.localeCompare(b.properties.lbez, 'de', { numeric: true }) || a.properties.nr - b.properties.nr));
  cancelAnimationFrame(seitenBild);
  seiten = gruppe.map(neueSeite);
  const punkte = document.createElement('div');
  punkte.className = 'punkte';
  punkte.setAttribute('aria-hidden', 'true');
  punkte.append(...seiten.map((seite) => seite.punkt));
  seitenFeld.replaceChildren(...seiten.map((seite) => seite.el), punkte);
  seitenFeld.classList.toggle('mehrere', seiten.length > 1);
  seiten.forEach(zeichneAbfahrten);
  stelle = seiten.find((seite) => seite.nr === String(f.properties.nr));
  nachbarseite = gewaehlteSeite = zug = null;
  anteil = 0;
  waehleSeite(stelle);
  zeichneSeiten();
  lasseWachsen();
  haltestellenTafel.hidden = false;
  richteSchliessenAus();
  if (!wenigerBewegung.matches) haltestelleZu.animate([{ opacity: 0 }, { opacity: 1 }], { delay: 350, duration: 350, easing: 'ease-in-out', fill: 'backwards' });   // erst wenn das Popup fast oben ist
  bewegeTafel(true, () => document.body.classList.add('haltestelle-offen'));
  haltestellenTafel.focus({ preventScroll: true });
  blendeHaltestellen(0);
  zentriereHaltestelle(1000);
}
function schliesseHaltestelle(moduswechsel = false) {
  if (!gewaehlteHaltestelle) return;
  gewaehlteHaltestelle = null;
  clearInterval(abfahrtenTakt);
  cancelAnimationFrame(seitenBild);
  document.body.classList.remove('haltestelle-offen');
  bewegeTafel(false, () => { haltestellenTafel.hidden = true; });
  entferneMarken(moduswechsel);
  if (moduswechsel) {   // die ausgeblendeten Haltestellen tauchen nicht noch einmal auf
    cancelAnimationFrame(sichtbarBild);
    stufen.fill(0);
    sichtbar = 1;
    zeichneStufen(true);
    entferneGruppe(true);
  } else {
    blendeHaltestellen(1);
    zurueckBis = performance.now() + 1000;
    karte.easeTo({ ...ansichtDavor, duration: 1000, easing: easeInOut });
  }
}
haltestelleZu.addEventListener('click', () => schliesseHaltestelle());
haltestellenTafel.addEventListener('keydown', (e) => {
  const schritt = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (schritt && seiten.length > 1 && gewaehlteHaltestelle) { e.preventDefault(); wechsleSeite(seiteNeben(gewaehlteSeite, schritt), schritt); }
});
addEventListener('keydown', (e) => { if (e.key === 'Escape' && gewaehlteHaltestelle && !document.querySelector('dialog[open]')) schliesseHaltestelle(); });

// naechste Haltestelle, hoechstens 16 Pixel neben dem Tipp
function haltestelleBei({ x, y }) {
  if (!haltestellenModus || !stilBereit || gewaehlteHaltestelle) return null;   // neben einer ausgewaehlten sind keine anderen zu sehen
  let beste = null, abstand = Infinity;
  for (const f of karte.queryRenderedFeatures([[x - 16, y - 16], [x + 16, y + 16]], { layers: symbolEbenen })) {
    const p = karte.project(f.geometry.coordinates), d = Math.hypot(p.x - x, p.y - y);
    if (d < abstand) { beste = f; abstand = d; }
  }
  return beste;
}
if (karte) {
  let gesperrt = 0;   // waehrend der Bewegung zaehlt kein weiterer Tipp
  kartenmodusTaste.addEventListener('click', () => {
    if (performance.now() < gesperrt) return;
    if (!wenigerBewegung.matches) gesperrt = performance.now() + WECHSEL.karte;
    waehleKartenmodus(!haltestellenModus);
  });
  karte.on('load', () => setTimeout(() => { ladeHaltestellen(); ladeLinien(); }, 2000));   // schon vorab, damit der erste Wechsel fluessig ist
  karte.on('click', (e) => {
    if (!haltestellenModus) return;
    if (gewaehlteHaltestelle) {   // Tipp auf einen anderen Steig wechselt, auf das grosse Symbol zaehlt nicht, daneben schliesst
      const abstand = (ort) => { const p = karte.project(ort); return Math.hypot(p.x - e.point.x, p.y - e.point.y); };
      const [naechste] = seiten.map((seite) => [seite, abstand(seite.ort)]).sort((a, b) => a[1] - b[1]);
      if (naechste[1] <= 20 && abstand(gewaehlteHaltestelle) > naechste[1]) wechsleSeite(naechste[0]);
      else if (abstand(gewaehlteHaltestelle) > 28) schliesseHaltestelle();
      return;
    }
    const f = haltestelleBei(e.point);
    if (f) oeffneHaltestelle(f);
  });
  karte.on('resize', () => { if (gewaehlteHaltestelle) { richteSchliessenAus(); zentriereHaltestelle(300); } });   // auch beim Drehen des Geraets
  karte.on('mousemove', (e) => { if (haltestellenModus) karte.getCanvas().style.cursor = haltestelleBei(e.point) ? 'pointer' : ''; });
}

if (karte) {
  starteFahrplan();
  ladeWagennummern(wurdeNeuGeladen(), 'Seite und Wagennummern');
  holeLive();
  setInterval(() => { if (!document.hidden) holeLive(); }, CONFIG.liveTakt * 1000);
  ladeKalender();
  setInterval(() => { if (!document.hidden) ladeKalender(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { ladeWagennummern(); holeLive(); ladeKalender(); } });
  let tag = betriebstag(0).datum;
  setInterval(() => {
    zeichneLive();
    zeichneBusse();
    const neu = betriebstag(0).datum;   // nach Mitternacht den neuen Tag berechnen
    if (neu !== tag) { tag = neu; starteFahrplan(); }
  }, 1000);
}

pruefeInsider();
addEventListener('online', () => { insiderGeprueft = -Infinity; pruefeInsider(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) pruefeInsider(); });
