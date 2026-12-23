/* Turn exported files into activities. TCX and GPX (Garmin, Polar, Coros, Suunto...) and Strava's activities.csv. */
(function (root) {
'use strict';
const localDate = t => { const d = new Date(t), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
function sportOf(name) {
  const s = (name || '').toLowerCase();
  if (/run|jog|treadmill/.test(s)) return 'run';
  if (/row|erg/.test(s)) return 'row';
  if (/ride|bik|cycl/.test(s)) return 'bike';
  if (/swim/.test(s)) return 'swim';
  return 'other';
}
function haversine(a, b) {
  const r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
}
const all = (el, tag) => [...el.getElementsByTagNameNS('*', tag)];
const num = (el, tag) => { const n = all(el, tag)[0]; return n ? parseFloat(n.textContent) : NaN; };
const avg = xs => xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : undefined;

function parseTcx(doc) {
  return all(doc, 'Activity').map(a => {
    let dist = 0, dur = 0;
    for (const l of all(a, 'Lap')) {                                     // direct children only: trackpoints repeat DistanceMeters
      for (const c of l.children) { if (c.localName === 'DistanceMeters') dist += +c.textContent || 0; if (c.localName === 'TotalTimeSeconds') dur += +c.textContent || 0; }
    }
    const hr = all(a, 'Trackpoint').map(p => all(p, 'HeartRateBpm')[0]).filter(Boolean).map(h => num(h, 'Value')).filter(x => x > 30);
    const id = all(a, 'Id')[0];
    return { sport: sportOf(a.getAttribute('Sport')), date: localDate(id ? id.textContent.trim() : NaN), dist, dur, hr: avg(hr) };
  });
}
function parseGpx(doc) {
  return all(doc, 'trk').map(t => {
    let dist = 0, dur = 0, first = null; const hr = [];
    for (const seg of all(t, 'trkseg')) {
      let prev = null;
      for (const p of all(seg, 'trkpt')) {
        const at = [parseFloat(p.getAttribute('lat')), parseFloat(p.getAttribute('lon'))], te = all(p, 'time')[0], time = te ? Date.parse(te.textContent) : NaN;
        if (!first && time) first = time;
        const h = num(p, 'hr'); if (h > 30) hr.push(h);
        if (prev) {
          const d = haversine(prev.at, at), dt = (time - prev.time) / 1000;
          dist += d;
          if (dt > 0 && !(dt > 30 && d / dt < 0.5)) dur += dt;           // leave out long pauses
        }
        prev = { at, time };
      }
    }
    const type = all(t, 'type')[0], name = all(t, 'name')[0];
    return { sport: sportOf(type ? type.textContent : name ? name.textContent : 'run'), date: localDate(first), dist, dur, hr: avg(hr) };
  });
}
function csvRows(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
function parseStravaCsv(text) {
  const rows = csvRows(text.replace(/^\uFEFF/, '')), head = rows[0].map(h => h.trim());
  const col = n => head.indexOf(n), last = n => head.lastIndexOf(n);
  if (col('Activity Date') < 0 || col('Activity Type') < 0) throw new Error('This CSV is not a Strava activities.csv export.');
  // Strava repeats "Distance": the first is a display value, the last is metres.
  const dCol = last('Distance'), metres = col('Distance') !== dCol, tCol = col('Moving Time') >= 0 ? col('Moving Time') : last('Elapsed Time'), hCol = last('Average Heart Rate');
  return rows.slice(1).filter(r => r.length > 3).map(r => {
    const d = parseFloat((r[dCol] || '').replace(/,/g, '')) || 0, hr = parseFloat(r[hCol]);
    return { sport: sportOf(r[col('Activity Type')]), date: localDate(Date.parse(r[col('Activity Date')] + ' UTC')), dist: metres ? d : d * 1000, dur: parseFloat(r[tCol]) || 0, hr: hr > 30 ? Math.round(hr) : undefined, notes: (r[col('Activity Name')] || '').slice(0, 200) };
  });
}
function parseFile(name, text) {
  let list;
  if (/\.csv$/i.test(name)) list = parseStravaCsv(text);
  else {
    const doc = new DOMParser().parseFromString(text.trim(), 'text/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('This file could not be read.');
    list = all(doc, 'TrainingCenterDatabase').length ? parseTcx(doc) : parseGpx(doc);
  }
  return list.filter(a => /^\d{4}-\d\d-\d\d$/.test(a.date) && a.dur >= 60).map(a => ({ ...a, dist: Math.round(a.dist), dur: Math.round(a.dur) }));
}
/* Same sport and day, with distance and time within 2%, is the same activity. */
const isDuplicate = (a, b) => a.sport === b.sport && a.date === b.date && Math.abs(a.dur - b.dur) <= 0.02 * b.dur + 5 && Math.abs((a.dist || 0) - (b.dist || 0)) <= 0.02 * (b.dist || 0) + 20;
const api = { parseFile, parseStravaCsv, isDuplicate, sportOf };
root.Importers = api;
if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
