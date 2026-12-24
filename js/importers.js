/* Turn exported files into activities. Every route is free:
   Apple Health (Apple Watch and Fitness), Strava's data export, and TCX or GPX from other watches. */
(function (root) {
'use strict';
const pad = n => String(n).padStart(2, '0');
const localDate = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
function sportOf(name) {
  const s = String(name || '').toLowerCase();
  if (/strength|training|yoga|pilates|core/.test(s)) return 'other';
  if (/run|jog|treadmill/.test(s)) return 'run';
  if (/rowing|^row|\brow\b|virtualrow|\berg/.test(s)) return 'row';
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
const METRES = { km: 1000, m: 1, mi: 1609.344, yd: 0.9144, ft: 0.3048 };
const human = s => String(s || '').replace(/^HKWorkoutActivityType/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim();

/* ---------- TCX and GPX ---------- */
function parseTcx(doc) {
  return all(doc, 'Activity').map(a => {
    let dist = 0, dur = 0;
    for (const l of all(a, 'Lap')) {                                     // direct children only: trackpoints repeat DistanceMeters
      for (const c of l.children) { if (c.localName === 'DistanceMeters') dist += +c.textContent || 0; if (c.localName === 'TotalTimeSeconds') dur += +c.textContent || 0; }
    }
    const hr = all(a, 'Trackpoint').map(p => all(p, 'HeartRateBpm')[0]).filter(Boolean).map(h => num(h, 'Value')).filter(x => x > 30);
    const id = all(a, 'Id')[0], start = id ? Date.parse(id.textContent.trim()) : NaN;
    return { sport: sportOf(a.getAttribute('Sport')), date: localDate(start), start, dist, dur, hr: avg(hr) };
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
    return { sport: sportOf(type ? type.textContent : name ? name.textContent : 'run'), date: localDate(first), start: first, dist, dur, hr: avg(hr) };
  });
}

/* ---------- Strava activities.csv ---------- */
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
    const d = parseFloat((r[dCol] || '').replace(/,/g, '')) || 0, hr = parseFloat(r[hCol]), start = Date.parse(r[col('Activity Date')] + ' UTC');
    return { sport: sportOf(r[col('Activity Type')]), date: localDate(start), start, dist: metres ? d : d * 1000, dur: parseFloat(r[tCol]) || 0, hr: hr > 30 ? Math.round(hr) : undefined, notes: (r[col('Activity Name')] || '').slice(0, 200) };
  });
}

/* ---------- text copied from Strava's "My Activities" page ----------
   A copied page is a loose run of cells and buttons, so rows are found by their dates, then read outwards:
   sport just before the date; title, moving time and distance after it. */
const WD = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return m >= 1 && m <= 12 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null; };
/* Every reading of a date cell that is possible, tagged by order, so 3/4 can be settled by its weekday or its neighbours. */
function dateReadings(cell, today) {
  const s = cell.toLowerCase().trim();
  if (/^today\b/.test(s)) return [{ date: today }];
  if (/^yesterday\b/.test(s)) return [{ date: new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10) }];
  const m = /^(?:(sun|mon|tue|wed|thu|fri|sat)[a-z]*\.?,?\s+)?(.+)$/.exec(s), wd = m[1] ? WD.indexOf(m[1]) : -1, b = m[2]; let out = [], n;
  const year = y => y < 100 ? 2000 + y : y;
  if ((n = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(b))) out = [{ date: iso(+n[1], +n[2], +n[3]) }];
  else if ((n = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d\d)$/.exec(b))) out = [{ order: 'mdy', date: iso(year(+n[3]), +n[1], +n[2]) }, { order: 'dmy', date: iso(year(+n[3]), +n[2], +n[1]) }];
  else if ((n = /^([a-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/.exec(b))) out = [{ date: iso(+n[3], MON.indexOf(n[1]) + 1, +n[2]) }];
  else if ((n = /^(\d{1,2}) ([a-z]{3})[a-z]*\.?,? (\d{4})$/.exec(b))) out = [{ date: iso(+n[3], MON.indexOf(n[2]) + 1, +n[1]) }];
  return out.filter(x => x.date && x.date <= today && (wd < 0 || new Date(x.date).getUTCDay() === wd));
}
const seconds = c => { let m; if (/^\d+(:\d\d){1,2}$/.test(c)) return c.split(':').reduce((a, b) => a * 60 + +b, 0); if (/\d\s*[hms]/i.test(c) && (m = /^(?:(\d+)\s*h\w*)?\s*(?:(\d+)\s*m(?:in\w*)?)?\s*(?:(\d+)\s*s\w*)?$/i.exec(c))) return (m[1] || 0) * 3600 + (m[2] || 0) * 60 + +(m[3] || 0); return 0; };
function metres(c) {
  const m = /^([\d.,\s]+?)\s*(km|mi|m|yd|yds)$/i.exec(c); if (!m) return null;
  let v = m[1].replace(/\s/g, ''); v = /\./.test(v) || /,\d{3}$/.test(v) ? v.replace(/,/g, '') : v.replace(',', '.');
  return parseFloat(v) * METRES[m[2].toLowerCase().replace('yds', 'yd')];
}
const SPORT_WORD = /^((virtual|trail|e-?bike|mountain bike|gravel|indoor|track|open water|pool|weight|alpine|nordic|backcountry|stair|inline|ice|stand up|roller)\s)?(run|ride|swim|rowing|row|walk|hike|workout|training|yoga|pilates|elliptical|crossfit|kayaking|canoeing|ski|skate|stepper|paddling|soccer|tennis|squash|badminton|pickleball|golf|snowboard|snowshoe|rock climb|hiit|high intensity interval training)$/i;
function parseStravaPage(text, today, preferDmy) {
  const cells = text.split(/[\t\r\n]+/).map(c => c.trim()).filter(Boolean), rows = [];
  cells.forEach((c, i) => { if (c.length < 32) { const r = dateReadings(c, today); if (r.length) rows.push({ i, r }); } });
  const vote = { mdy: 0, dmy: 0 };
  rows.forEach(({ r }) => { if (r.length === 1 && r[0].order) vote[r[0].order]++; });
  const order = vote.dmy === vote.mdy ? (preferDmy ? 'dmy' : 'mdy') : vote.dmy > vote.mdy ? 'dmy' : 'mdy';
  return clean(rows.map(({ i, r }, k) => {
    const end = k + 1 < rows.length ? rows[k + 1].i : cells.length, begin = k ? rows[k - 1].i + 1 : 0;
    let t = i + 1; while (t < end && !seconds(cells[t])) t++;
    if (t >= end) return null;
    let sport = null; for (let j = i - 1; j >= Math.max(begin, i - 3) && !sport; j--) if (SPORT_WORD.test(cells[j])) sport = cells[j];
    const title = t > i + 1 ? cells[i + 1] : '', kind = sport ? sportOf(sport) : sportOf(title);
    return { sport: kind, date: (r.find(x => x.order === order) || r[0]).date, dist: metres(cells[t + 1] || '') || 0, dur: seconds(cells[t]), notes: (title || sport || '').slice(0, 200) };
  }));
}

/* ---------- Apple Health export ---------- */
const decode = s => s.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" }[e]));
const attrs = tag => { const o = {}; for (const m of tag.matchAll(/([\w:]+)="([^"]*)"/g)) o[m[1]] = decode(m[2]); return o; };
const SECONDS = { min: 60, s: 1, sec: 1, hr: 3600, h: 3600 };
/* "2026-06-03 07:12:00 +0100": the date as the watch showed it, plus the instant. */
const appleTime = s => Date.parse(String(s).replace(/^(\S+) (\S+) ([+-]\d\d)(\d\d)$/, '$1T$2$3:$4'));
function appleWorkout(xml) {
  const a = attrs(xml.slice(0, xml.indexOf('>') + 1));
  let dist = (parseFloat(a.totalDistance) || 0) * (METRES[a.totalDistanceUnit] || 1000), hr;
  for (const m of xml.matchAll(/<WorkoutStatistics\s[^>]*>/g)) {         // iOS 16 and later keep totals here
    const w = attrs(m[0]);
    if (/IdentifierDistance/.test(w.type) && w.sum) dist = Math.max(dist, parseFloat(w.sum) * (METRES[w.unit] || 1000));
    if (w.type === 'HKQuantityTypeIdentifierHeartRate' && w.average) hr = Math.round(parseFloat(w.average));
  }
  const type = a.workoutActivityType || '', sport = sportOf(human(type)), out = { sport, date: (a.startDate || '').slice(0, 10), start: appleTime(a.startDate), dist, dur: (parseFloat(a.duration) || 0) * (SECONDS[a.durationUnit] || 60), hr };
  if (sport === 'other') { out.notes = human(type); if (/walk/i.test(type) && !hr) out.rpe = 2; }
  return out;
}
/* Reads the export as it streams past, so files of a gigabyte or more never sit in memory. */
function appleScanner() {
  let buf = '', age; const list = [], rest = [];
  const START = /<(?:Workout|Me|Record type="HKQuantityTypeIdentifierRestingHeartRate")\s/g;
  return {
    push(text) {
      buf += text; let pos = 0;
      for (;;) {
        START.lastIndex = pos; const m = START.exec(buf);
        if (!m) { pos = Math.max(pos, buf.length - 80); break; }
        const end = buf.indexOf('>', m.index);
        if (end < 0) { pos = m.index; break; }
        if (m[0].startsWith('<Workout') && buf[end - 1] !== '/') {
          const close = buf.indexOf('</Workout>', end);
          if (close < 0) { pos = m.index; break; }
          list.push(appleWorkout(buf.slice(m.index, close))); pos = close + 10; continue;
        }
        const tag = buf.slice(m.index, end + 1);
        if (m[0].startsWith('<Workout')) list.push(appleWorkout(tag));
        else if (m[0].startsWith('<Me')) { const b = attrs(tag).HKCharacteristicTypeIdentifierDateOfBirth; if (/^\d{4}-/.test(b)) age = Math.floor((Date.now() - Date.parse(b)) / 31557600000); }
        else { const a = attrs(tag); rest.push([a.startDate || '', parseFloat(a.value)]); }
        pos = end + 1;
      }
      buf = buf.slice(pos);
    },
    result() { const r = rest.filter(x => x[1] > 25).sort((a, b) => a[0] < b[0] ? 1 : -1).slice(0, 14); return { list, age, restHr: avg(r.map(x => x[1])) }; }
  };
}
/* Finds the largest file matching `want` inside a zip and returns it as a stream, or null. */
async function unzip(file, want) {
  const tail = new DataView(await file.slice(Math.max(0, file.size - 65557)).arrayBuffer());
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip');
  const size = tail.getUint32(e + 12, true), offset = tail.getUint32(e + 16, true);
  const bytes = await file.slice(offset, offset + size).arrayBuffer(), dir = new DataView(bytes); let best = null;
  for (let p = 0; p + 46 <= dir.byteLength && dir.getUint32(p, true) === 0x02014b50;) {
    const n = dir.getUint16(p + 28, true), name = new TextDecoder().decode(new Uint8Array(bytes, p + 46, n)), packed = dir.getUint32(p + 20, true);
    if (want(name) && (!best || packed > best.packed)) best = { packed, method: dir.getUint16(p + 10, true), at: dir.getUint32(p + 42, true) };
    p += 46 + n + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  if (!best) return null;
  const head = new DataView(await file.slice(best.at, best.at + 30).arrayBuffer()), from = best.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const raw = file.slice(from, from + best.packed);
  return { total: best.packed, open: count => { const s = raw.stream().pipeThrough(count); return best.method === 8 ? s.pipeThrough(new DecompressionStream('deflate-raw')) : s; } };
}
async function parseApple(file, onProgress) {
  const zip = /\.zip$/i.test(file.name) ? await unzip(file, n => /\.xml$/i.test(n) && !/cda/i.test(n)) : { total: file.size, open: count => file.stream().pipeThrough(count) };
  if (!zip) throw new Error('no health data inside');
  let seen = 0;
  const count = new TransformStream({ transform(c, ctl) { seen += c.byteLength; if (onProgress) onProgress(Math.min(1, seen / zip.total)); ctl.enqueue(c); } });
  const reader = zip.open(count).pipeThrough(new TextDecoderStream()).getReader(), scan = appleScanner();
  let first = true;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    if (first && value.length > 200) { if (!/HealthData/.test(value.slice(0, 20000))) throw new Error('not a Health export'); first = false; }
    scan.push(value);
  }
  const r = scan.result(); return { ...r, list: clean(r.list) };
}

/* ---------- workouts sent in the address by an iPhone Shortcut ----------
   One workout per line: type | start | duration | distance | heart rate. The third part can instead be the time it
   ended, which is all the built-in actions on older iPhones can give. Shortcuts words these differently by
   iOS version and region, so units are read when present and worked out when not. `sure` is false when anything
   was worked out or is missing, and the app then asks before saving. */
function parseShared(text, now) {
  const num = s => { const m = /\d[\d.,]*/.exec(s || ''); if (!m) return 0; let v = m[0].replace(/[.,]$/, ''); v = /,\d{3}(\D|$)/.test(v) || /\./.test(v) ? v.replace(/,/g, '') : v.replace(',', '.'); return parseFloat(v) || 0; };
  const ISO = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/, stamp = s => ISO.test(s) ? Date.parse(s.replace(' ', 'T').replace(/ /g, '').replace(/([+-]\d\d)(\d\d)$/, '$1:$2')) : NaN;
  return text.replace(/[\r\n]+\s*\|/g, ' |').split(/[\r\n]+/).filter(l => l.trim()).slice(0, 50).map(line => {
    let [type = '', when = '', time = '', far = '', beat = ''] = line.split('|').map(x => x.replace(/[\u00a0\u202f]/g, ' ').trim());
    const sport = sportOf(type); let sure = !!type && !!time;
    let dist = 0, du = (/[a-z]+\.?$/i.exec(far) || [''])[0].toLowerCase();
    if (far) {
      const unit = /^(km|kilomet)/.test(du) ? 1000 : /^mi/.test(du) ? 1609.344 : /^(m$|met)/.test(du) ? 1 : /^(yd|yard)/.test(du) ? 0.9144 : 0, v = num(far);
      dist = v * (unit || (v >= 100 ? 1 : 1000)); if (!unit && v) sure = false;
    }
    const ended = stamp(time);
    if (ended && sport !== 'run' && !/walk|hik/i.test(type)) dist = 0;      // that route only measures distance on foot
    let dur = 0; const words = time.toLowerCase().replace(/,\s+|\band\b/g, ' '), parts = [...words.matchAll(/(\d[\d.,]*)\s*(h|m|s)[a-z]*\.?/g)];
    if (ended) {                                                           // over 6 hours means the start was never noted, so an old one was used
      dur = (ended - stamp(when)) / 1000; if (!(dur > 0 && dur <= 21600)) { dur = 0; when = ''; sure = false; }
    } else if (/^\d+(:\d\d){1,2}([.,]\d+)?$/.test(words)) dur = words.replace(/[.,]\d+$/, '').split(':').reduce((a, b) => a * 60 + +b, 0);
    else if (parts.length) dur = parts.reduce((t, m) => t + num(m[1]) * { h: 3600, m: 60, s: 1 }[m[2]], 0);
    else if (num(words)) {                                                 // a bare number: seconds if the speed is then believable, else minutes
      const v = num(words), top = { run: 6.5, row: 6.5, swim: 2.2, bike: 20 }[sport]; sure = false;
      dur = (dist && top ? dist / v <= top : v >= 300) ? v : v * 60;
    }
    const iso = ISO.test(when); let start = stamp(when);
    let date = iso ? when.slice(0, 10) : '';
    if (!iso || !Number.isFinite(start) || start > now + 60000) { start = undefined; date = localDate(now - dur * 1000); if (when) sure = false; }
    const hr = Math.round(num(beat)), speed = dur ? dist / dur : 0;
    if ((!dist && ['run', 'row', 'bike', 'swim'].includes(sport)) || speed > { run: 7, row: 7, swim: 2.5, bike: 22, other: 22 }[sport] || dur < 60 || dur >= 172800) sure = false;
    if (ended && sport === 'run' && (speed > 5 || speed < 1.3)) sure = false;  // phone and watch both counted, or a start left from earlier
    const a = { sport, date, dist: Math.round(dist), dur: Math.round(dur), notes: type.slice(0, 80) };
    if (start) a.start = start; if (hr >= 40 && hr <= 230) a.hr = hr;
    return { a, sure };
  });
}

/* A zip is either Strava's export, which holds activities.csv, or Apple Health's. */
async function parseZip(file, onProgress) {
  const csv = await unzip(file, n => /(^|\/)activities\.csv$/i.test(n));
  if (!csv) return parseApple(file, onProgress);
  return { list: clean(parseStravaCsv(await new Response(csv.open(new TransformStream())).text())) };
}

/* ---------- shared ---------- */
const clean = list => list.filter(a => a && /^\d{4}-\d\d-\d\d$/.test(a.date) && a.dur >= 60 && a.dur < 172800).map(a => {
  const o = { ...a, dist: Math.round(a.dist) || 0, dur: Math.round(a.dur) };
  if (!Number.isFinite(o.start)) delete o.start;
  Object.keys(o).forEach(k => o[k] === undefined && delete o[k]);
  return o;
});
function parseFile(name, text) {
  if (/\.csv$/i.test(name)) return clean(parseStravaCsv(text));
  const doc = new DOMParser().parseFromString(text.trim(), 'text/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('This file could not be read.');
  return clean(all(doc, 'TrainingCenterDatabase').length ? parseTcx(doc) : parseGpx(doc));
}
/* The same workout often arrives twice, from the watch, Strava and by hand. A shared start time settles it;
   without one, the same sport and day with similar distance and time counts as the same. */
/* `src` holds what an activity said when it was imported, so correcting it later does not make the import look new. */
const isDuplicate = (a, b) => b.src ? (a.start && b.src.start ? same(a, b.src) : same(a, b.src) || same(a, b)) : same(a, b);
function same(a, b) {
  if (a.sport !== b.sport) return false;
  if (a.start && b.start) return Math.abs(a.start - b.start) < 180000;
  return a.date === b.date && Math.abs(a.dur - b.dur) <= 0.1 * b.dur + 30 && Math.abs((a.dist || 0) - (b.dist || 0)) <= 0.06 * (b.dist || 0) + 50;
}
const api = { parseFile, parseApple, parseZip, parseStravaPage, parseShared, appleScanner, isDuplicate, sportOf, clean };
root.Importers = api;
if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
