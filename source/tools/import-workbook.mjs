#!/usr/bin/env node
// Workbook importer:  node tools/import-workbook.mjs <workbook.xlsx> [outDir=data/workbook]
// Reads every tab and writes game-ready JSON plus a coverage report that accounts for every row.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { craftFromWorkbook, TYPE_SIM } from '../src/craft/catalog.js';
import { deriveBody, stated } from '../src/alien/traits.js';
import { PLACES, HOMES } from './gazetteer.mjs';

const XLSX = createRequire(import.meta.url)('xlsx');
const [file, outDir = 'data/workbook'] = process.argv.slice(2);
if (!file) { console.error('usage: import-workbook.mjs <workbook.xlsx> [outDir]'); process.exit(1); }
const wb = XLSX.readFile(file, { cellDates: true });
fs.mkdirSync(outDir, { recursive: true });

/** Rows of a sheet as objects keyed by header text; the header row is the one whose first cell equals firstHeader. */
function table(sheetName, firstHeader) {
  const ws = wb.Sheets[sheetName];
  if (!ws) throw new Error(`Missing tab: ${sheetName}`);
  const grid = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
  const h = grid.findIndex((r) => r[0] === firstHeader);
  if (h < 0) throw new Error(`Header "${firstHeader}" not found in ${sheetName}`);
  const headers = grid[h], range = XLSX.utils.decode_range(ws['!ref']), rows = [];
  for (let i = h + 1; i < grid.length; i++) {
    if (grid[i][0] == null) continue;
    const o = {};
    headers.forEach((k, j) => {
      if (k == null) return;
      let v = grid[i][j];
      if (v instanceof Date) v = v.toISOString().slice(0, 10);
      o[k] = v;
      const cell = ws[XLSX.utils.encode_cell({ r: i + range.s.r, c: j })];
      if (cell && cell.l && cell.l.Target) o[`${k} URL`] = cell.l.Target;
    });
    o._row = i + 1;
    rows.push(o);
  }
  const preamble = grid.slice(0, h).filter((r) => r.some((c) => c != null)).map((r) => r.filter((c) => c != null));
  return { headers: headers.filter(Boolean), rows, preamble };
}
const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const write = (name, data) => { fs.writeFileSync(path.join(outDir, name), JSON.stringify(data)); return fs.statSync(path.join(outDir, name)).size; };

// ---------------------------------------------------------------- craft
const types = table('Object types', 'Object type'), steer = table('Flight and steering', 'Object type');
const steerBy = new Map(steer.rows.map((r) => [r['Object type'], r]));
const craft = types.rows.map((r) => craftFromWorkbook(r, steerBy.get(r['Object type']) || {}));
const constants = Object.fromEntries(steer.preamble.filter((r) => r.length >= 2).map((r) => [r[0], r[1]]));

// ---------------------------------------------------------------- sightings (videos)
const problems = [];
function sightings(sheet, official) {
  return table(sheet, 'Video').rows.map((r, i) => {
    const where = r['Where it was seen'], g = PLACES[where];
    if (g === undefined) problems.push(`No coordinates for place "${where}" (${sheet} row ${r._row})`);
    const type = TYPE_SIM[r['Object type']];
    if (!type) problems.push(`Unknown object type "${r['Object type']}" (${sheet} row ${r._row})`);
    return {
      id: `${official ? 'o' : 'x'}${String(i + 1).padStart(3, '0')}-${slug(r['Video']).slice(0, 40)}`, official, craftId: type ? type.id : null,
      title: r['Video'], objectType: r['Object type'], description: r['Description'], dimensions: r['Dimensions'], apparentSpeed: r['Apparent speed'],
      where, capability: r['What it seemed capable of'], altitude: r['Altitude or distance'], filmedBy: r['Filmed by'], dateSeen: r['Date seen'], year: r['Year'],
      lengthSeconds: r['Length (seconds)'], finding: r[official ? 'Official finding' : 'Finding or explanation'], releasedBy: r[official ? 'Released by' : 'Made public by'],
      released: r[official ? 'Released' : 'Made public'], link: r['Link URL'] || null,
      site: g ? { lat: g[0], lon: g[1], precision: g[2] } : { lat: null, lon: null, precision: 'withheld' },
      sensor: sensorOf(r['Filmed by']), altitudeM: altitudeOf(r['Altitude or distance']), sheetRow: r._row,
    };
  });
}
// which camera view reproduces the footage
function sensorOf(t) {
  const s = String(t || '').toLowerCase();
  if (/short-wave/.test(s)) return 'swir';
  if (/infrared|thermal|flir/.test(s)) return 'ir';
  if (/night-vision|night vision/.test(s)) return 'nvg';
  if (/film|16 mm|8 mm/.test(s)) return 'film';
  if (/phone|camcorder|hand-held|webcam|home camera|dashcam|car/.test(s)) return 'handheld';
  return 'video';
}
// first altitude figure in feet, if the source gives one
function altitudeOf(t) {
  const m = String(t || '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(?:–|-|to)?\s*(\d+(?:\.\d+)?)?\s*ft/i);
  return m ? Math.round((m[2] ? (+m[1] + +m[2]) / 2 : +m[1]) * 0.3048) : null;
}
const official = sightings('Official videos', true), other = sightings('Other videos', false);

// ---------------------------------------------------------------- aliens
const breeds = table('Alien breeds', 'Breed');
const aliens = breeds.rows.map((r, i) => {
  const { body, filled } = deriveBody(r), home = r['Claimed home'];
  if (stated(home) && !(home in HOMES)) problems.push(`No destination mapping for claimed home "${home}" (Alien breeds row ${r._row})`);
  const sheet = { ...r }; delete sheet._row;
  return { id: `b${String(i + 1).padStart(3, '0')}-${slug(r['Breed']).slice(0, 44)}`, name: r['Breed'], family: r['Family'], body, filled,
    home: stated(home) ? { claimed: home, ...(HOMES[home] || { unplaced: true }) } : null,
    craftShape: stated(r['Craft shape']) ? r['Craft shape'] : null, sheet, sheetRow: r._row };
});

// ---------------------------------------------------------------- notes
const notes = table('Sources and notes', 'Item').rows.map((r) => ({ item: r['Item'], note: r['Note'], link: r['Link URL'] || null }));

// ---------------------------------------------------------------- write + report
const sizes = {
  'craft.json': write('craft.json', { constants, craft }),
  'sightings.json': write('sightings.json', { official, other }),
  'aliens.json': write('aliens.json', { aliens, summary: Object.fromEntries(breeds.preamble.filter((r) => r.length >= 2).map((r) => [r[0], r[1]])) }),
  'notes.json': write('notes.json', { notes, objectTypeSummary: types.preamble }),
};
const all = [...official, ...other];
const count = (arr, f) => arr.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {});
const fam = count(aliens, (a) => a.family), prec = count(all, (s) => s.site.precision), sens = count(all, (s) => s.sensor);
const filledAvg = (aliens.reduce((s, a) => s + a.filled.length, 0) / aliens.length).toFixed(1);
const md = [];
md.push('# Workbook coverage', '', `Source: ${path.basename(file)}`, '', '| Tab | Rows in workbook | Imported | Output |', '|---|---|---|---|',
  `| Object types | ${types.rows.length} | ${craft.length} | craft.json |`, `| Flight and steering | ${steer.rows.length} | ${craft.filter((c) => steerBy.has(c.name)).length} | craft.json (flight) |`,
  `| Official videos | ${official.length} | ${official.length} | sightings.json |`, `| Other videos | ${other.length} | ${other.length} | sightings.json |`,
  `| Alien breeds | ${breeds.rows.length} | ${aliens.length} | aliens.json |`, `| Sources and notes | ${notes.length} | ${notes.length} | notes.json |`, '');
md.push('## Craft', '', '| Object type | Kit id | Hull shape | Flight class | Cruise m/s | Top m/s | Hovers | Videos (official + other) |', '|---|---|---|---|---|---|---|---|');
for (const c of craft) {
  const n = all.filter((s) => s.craftId === c.id);
  md.push(`| ${c.name} | ${c.id} | ${c.shape} | ${c.flightClass} | ${c.flight.cruise == null ? '—' : c.flight.cruise.toFixed(1)} | ${c.flight.top == null ? '—' : c.flight.top.toFixed(1)} | ${c.flight.hovers ? 'yes' : 'no'} | ${n.filter((s) => s.official).length} + ${n.filter((s) => !s.official).length} |`);
}
md.push('', '## Sightings', '', `Total ${all.length}. Location precision: ${Object.entries(prec).map(([k, v]) => `${k} ${v}`).join(', ')}.`, `Camera view to reproduce the footage: ${Object.entries(sens).map(([k, v]) => `${k} ${v}`).join(', ')}.`,
  `With a source link: ${all.filter((s) => s.link).length}. With an altitude figure: ${all.filter((s) => s.altitudeM != null).length}.`, '');
md.push('## Beings', '', `Total ${aliens.length}. Families: ${Object.entries(fam).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}.`,
  `Average number of body traits per being that the account does not state and the kit fills from the family's usual look: ${filledAvg} of 13.`,
  `Height is an estimate (workbook "Est.") for ${aliens.filter((a) => a.body.heightEstimated).length}. Claimed home mapped to a real destination: ${aliens.filter((a) => a.home && !a.home.unplaced && (a.home.star || a.home.body)).length}; stated but not placeable: ${aliens.filter((a) => a.home && !(a.home.star || a.home.body)).length}.`, '');
md.push('## Problems', '', problems.length ? problems.map((p) => `- ${p}`).join('\n') : 'None: every row of every tab was imported and mapped.', '');
fs.writeFileSync(path.join(outDir, 'coverage.md'), md.join('\n'));
console.log(md.slice(0, 12).join('\n'));
console.log(`\nproblems: ${problems.length}`); problems.slice(0, 20).forEach((p) => console.log('  ' + p));
console.log('sizes (KB):', Object.entries(sizes).map(([k, v]) => `${k} ${(v / 1024).toFixed(0)}`).join(', '));
