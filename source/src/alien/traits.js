// Turns one "Alien breeds" row (witness wording) into numeric body parameters for the model builder.
// Rule: a trait the account states is used as stated; a trait it does not state falls back to the
// family's usual look and is listed in `filled`, so the game can always tell reported from assumed.

const COLOURS = {
  gray: [0.5, 0.52, 0.53], grey: [0.5, 0.52, 0.53], white: [0.9, 0.9, 0.88], pale: [0.86, 0.8, 0.74], fair: [0.9, 0.76, 0.66], tan: [0.72, 0.53, 0.38],
  green: [0.32, 0.5, 0.28], olive: [0.42, 0.44, 0.24], blue: [0.25, 0.4, 0.7], black: [0.04, 0.04, 0.05], dark: [0.12, 0.11, 0.1], brown: [0.36, 0.24, 0.15],
  red: [0.7, 0.14, 0.1], orange: [0.85, 0.42, 0.1], yellow: [0.85, 0.75, 0.25], silver: [0.72, 0.74, 0.76], metallic: [0.66, 0.68, 0.7], gold: [0.8, 0.62, 0.25], golden: [0.8, 0.62, 0.25],
  pink: [0.88, 0.6, 0.62], purple: [0.45, 0.25, 0.6], violet: [0.45, 0.25, 0.6], bronze: [0.6, 0.42, 0.24], copper: [0.65, 0.4, 0.25], blond: [0.85, 0.74, 0.45], bluish: [0.5, 0.6, 0.78],
  greenish: [0.5, 0.62, 0.45], reddish: [0.7, 0.35, 0.3], yellowish: [0.8, 0.74, 0.45], grayish: [0.56, 0.57, 0.57], whitish: [0.86, 0.86, 0.84], luminous: [0.95, 0.95, 0.85], glowing: [0.95, 0.95, 0.85],
  transparent: [0.8, 0.85, 0.9], 'see-through': [0.8, 0.85, 0.9], cream: [0.9, 0.85, 0.72], beige: [0.82, 0.74, 0.6], 'dark blue': [0.08, 0.12, 0.35],
};
/** First colour word found in a phrase -> { rgb, word } or null. */
export function parseColour(text) {
  if (!stated(text)) return null;
  const t = text.toLowerCase();
  let best = null;
  for (const k of Object.keys(COLOURS)) { const i = t.search(new RegExp(`\\b${k}\\b`)); if (i >= 0 && (!best || i < best.i || (i === best.i && k.length > best.k.length))) best = { i, k }; }
  return best ? { rgb: COLOURS[best.k], word: best.k } : null;
}
export const stated = (v) => v != null && String(v).trim() !== '' && !/^not stated$/i.test(String(v).trim());
const has = (v, re) => stated(v) && re.test(String(v).toLowerCase());
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const countWord = (v, noun) => { if (!stated(v)) return null; const m = String(v).toLowerCase().match(new RegExp(`\\b(one|two|three|four|five|six|seven|eight|\\d+)\\b[^,;]*\\b${noun}`)); return m ? (NUM[m[1]] ?? +m[1]) : null; };

// What each family usually looks like, used only for traits the account leaves out.
export const FAMILY_DEFAULTS = {
  'Gray': { head: 1.45, eyes: 1.9, eyeShape: 'almond', eyeColour: 'black', skin: 'gray', girth: 0.72, arm: 1.12, hair: 'none', nose: 'holes', mouth: 'slit', ears: 'holes', fingers: 4 },
  'Small being': { head: 1.25, eyes: 1.3, eyeShape: 'round', eyeColour: 'dark', skin: 'pale', girth: 0.9, arm: 1.05, hair: 'none', nose: 'small', mouth: 'small', ears: 'small', fingers: 5 },
  'Tiny being': { head: 1.3, eyes: 1.3, eyeShape: 'round', eyeColour: 'dark', skin: 'pale', girth: 0.9, arm: 1.0, hair: 'none', nose: 'small', mouth: 'small', ears: 'small', fingers: 5 },
  'Human-like': { head: 1.0, eyes: 1.0, eyeShape: 'human', eyeColour: 'brown', skin: 'tan', girth: 1.0, arm: 1.0, hair: 'short', nose: 'human', mouth: 'human', ears: 'human', fingers: 5 },
  'Nordic': { head: 1.0, eyes: 1.05, eyeShape: 'human', eyeColour: 'blue', skin: 'fair', girth: 1.0, arm: 1.0, hair: 'long', hairColour: 'blond', nose: 'human', mouth: 'human', ears: 'human', fingers: 5 },
  'Giant': { head: 1.0, eyes: 1.0, eyeShape: 'human', eyeColour: 'dark', skin: 'pale', girth: 1.1, arm: 1.05, hair: 'none', nose: 'human', mouth: 'human', ears: 'human', fingers: 5 },
  'Suited, face hidden': { head: 1.05, eyes: 0, eyeShape: 'hidden', eyeColour: 'black', skin: 'silver', girth: 1.05, arm: 1.0, hair: 'none', nose: 'none', mouth: 'none', ears: 'none', fingers: 5, suit: true, helmet: 'opaque' },
  'Hooded or shadowy': { head: 1.0, eyes: 0.8, eyeShape: 'round', eyeColour: 'glowing', skin: 'black', girth: 1.0, arm: 1.0, hair: 'none', nose: 'none', mouth: 'none', ears: 'none', fingers: 5, robe: true },
  'Robot-like': { head: 1.0, eyes: 1.0, eyeShape: 'round', eyeColour: 'red', skin: 'metallic', girth: 1.15, arm: 1.0, hair: 'none', nose: 'none', mouth: 'none', ears: 'none', fingers: 3, rigid: true },
  'Hairy': { head: 1.0, eyes: 1.0, eyeShape: 'round', eyeColour: 'red', skin: 'brown', girth: 1.2, arm: 1.2, hair: 'body', nose: 'flat', mouth: 'wide', ears: 'small', fingers: 5, fur: true },
  'Reptile-like': { head: 1.05, eyes: 1.2, eyeShape: 'slit', eyeColour: 'yellow', skin: 'green', girth: 1.1, arm: 1.05, hair: 'none', nose: 'holes', mouth: 'wide', ears: 'none', fingers: 4, scales: true },
  'Glowing or see-through': { head: 1.0, eyes: 0.9, eyeShape: 'round', eyeColour: 'glowing', skin: 'luminous', girth: 0.95, arm: 1.0, hair: 'none', nose: 'none', mouth: 'none', ears: 'none', fingers: 5, glow: true },
  'Unusual body': { head: 1.2, eyes: 1.3, eyeShape: 'round', eyeColour: 'dark', skin: 'gray', girth: 1.1, arm: 1.1, hair: 'none', nose: 'none', mouth: 'small', ears: 'none', fingers: 3 },
  'Insect-like': { head: 1.2, eyes: 2.0, eyeShape: 'compound', eyeColour: 'black', skin: 'green', girth: 0.65, arm: 1.3, hair: 'none', nose: 'none', mouth: 'small', ears: 'none', fingers: 3 },
  'Animal-like': { head: 1.1, eyes: 1.1, eyeShape: 'round', eyeColour: 'dark', skin: 'brown', girth: 1.1, arm: 1.0, hair: 'body', nose: 'flat', mouth: 'wide', ears: 'pointed', fingers: 4, fur: true },
  'Frog- or fish-like': { head: 1.25, eyes: 1.6, eyeShape: 'round', eyeColour: 'dark', skin: 'green', girth: 1.1, arm: 1.0, hair: 'none', nose: 'holes', mouth: 'wide', ears: 'none', fingers: 3, webbed: true, slimy: true },
  'Winged': { head: 1.0, eyes: 1.2, eyeShape: 'round', eyeColour: 'red', skin: 'dark', girth: 1.0, arm: 1.0, hair: 'none', nose: 'small', mouth: 'small', ears: 'pointed', fingers: 5, wings: true },
};

const ABILITY_KEYS = [
  [/telepath/, 'telepathy'], [/vanish|appearing|disappear/, 'vanish'], [/float|levitat|hover/, 'float'], [/unable to move|paraly/, 'paralyse'], [/shape/, 'shapeshift'],
  [/mind control|controlling emotions|control/, 'mindControl'], [/walls|through solid/, 'phase'], [/heal/, 'heal'], [/light beam|beam|ray/, 'beam'], [/fly|flying|flew/, 'fly'],
  [/invisible/, 'invisible'], [/strength|strong/, 'strength'], [/speed|fast/, 'speed'], [/glow/, 'glow'], [/size/, 'changeSize'],
];

/**
 * row: object keyed by the workbook's column titles. Returns { body, filled } where body holds
 * model parameters (sizes are multipliers on a human-proportioned mannequin of the given height).
 */
export function deriveBody(row) {
  const fam = FAMILY_DEFAULTS[row['Family']] || FAMILY_DEFAULTS['Human-like'], filled = [];
  const pick = (key, value, fallback) => { if (value == null) { filled.push(key); return fallback; } return value; };
  const heightIn = Number(row['Height (in)']) || 67;
  const b = { family: row['Family'], heightM: +(heightIn * 0.0254).toFixed(3), heightEstimated: /^est\./i.test(String(row['Height'] || '')) };
  if (b.heightEstimated) filled.push('height');

  const build = row['Build'];
  b.girth = pick('build', has(build, /thin|narrow|doll/) ? 0.74 : has(build, /stocky|muscular/) ? 1.25 : has(build, /well-proportioned/) ? 1.0 : stated(build) ? 1.0 : null, fam.girth);
  b.shoulders = has(build, /broad/) ? 1.25 : has(build, /narrow/) ? 0.8 : 1.0;

  const head = row['Head'];
  b.headScale = pick('head', has(head, /huge|enormous|oversized/) ? 1.65 : has(head, /large|big/) ? 1.38 : has(head, /small/) ? 0.85 : stated(head) ? 1.0 : null, fam.head);
  b.headShape = has(head, /pear|inverted|triang|pointed chin/) ? 'pear' : has(head, /egg|oval|elongat|long/) ? 'long' : has(head, /round/) ? 'round' : has(head, /square|box/) ? 'square' : has(head, /pointed|cone/) ? 'cone' : 'default';
  b.bald = has(head, /bald|hairless/) || has(row['Hair'], /^none|bald|hairless/);

  const eyes = row['Eyes'];
  b.eyeScale = pick('eyes', has(eyes, /huge|enormous/) ? 2.0 : has(eyes, /large|big|bulging/) ? 1.5 : has(eyes, /small|tiny|beady/) ? 0.65 : has(eyes, /none seen|no eyes/) ? 0 : stated(eyes) ? 1.0 : null, fam.eyes);
  b.eyeShape = has(eyes, /almond|slant|wrap/) ? 'almond' : has(eyes, /round|circular/) ? 'round' : has(eyes, /slit|cat/) ? 'slit' : has(eyes, /compound|insect/) ? 'compound' : fam.eyeShape;
  b.eyeCount = countWord(eyes, 'eye') ?? (has(eyes, /single|one eye|cyclop/) ? 1 : 2);
  const ec = parseColour(row['Eye color or glow']);
  b.eyeColour = pick('eyeColour', ec ? ec.rgb : null, COLOURS[fam.eyeColour] || COLOURS.dark);
  b.eyeGlow = has(row['Eye color or glow'], /glow|lumin|bright|shin|fier/) || fam.eyeColour === 'glowing' && !ec;

  const part = (key, v, map, fb) => { if (!stated(v)) { filled.push(key); return fb; } const t = String(v).toLowerCase(); for (const [re, val] of map) if (re.test(t)) return val; return fb; };
  b.nose = part('nose', row['Nose'], [[/none/, 'none'], [/hole|slit/, 'holes'], [/flat/, 'flat'], [/long|large|pointed/, 'long'], [/small|thin/, 'small'], [/human/, 'human']], fam.nose);
  b.mouth = part('mouth', row['Mouth'], [[/none/, 'none'], [/slit|lipless|thin/, 'slit'], [/wide|protrud/, 'wide'], [/small/, 'small']], fam.mouth);
  b.ears = part('ears', row['Ears'], [[/none/, 'none'], [/hole/, 'holes'], [/pointed/, 'pointed'], [/large/, 'large'], [/small/, 'small']], fam.ears);

  const hair = row['Hair'];
  b.hair = pick('hair', !stated(hair) ? null : has(hair, /^none|bald|hairless/) ? 'none' : has(hair, /long|shoulder/) ? 'long' : has(hair, /beard/) ? 'beard' : 'short', fam.hair);
  b.hairColour = (parseColour(hair) || {}).rgb || COLOURS[fam.hairColour || 'dark'];

  const sc = parseColour(row['Skin color']);
  b.skinColour = pick('skinColour', sc ? sc.rgb : null, COLOURS[fam.skin] || COLOURS.pale);
  const tex = row['Skin texture'];
  b.skinTexture = pick('skinTexture', !stated(tex) ? null : has(tex, /scal|reptil/) ? 'scaly' : has(tex, /hair|fur/) ? 'fur' : has(tex, /wrinkl/) ? 'wrinkled' : has(tex, /slim/) ? 'slimy' : has(tex, /leather|rough/) ? 'leathery'
    : has(tex, /metal/) ? 'metallic' : has(tex, /see-through|transparent/) ? 'translucent' : has(tex, /feather/) ? 'feathered' : has(tex, /insect/) ? 'chitin' : 'smooth',
    fam.scales ? 'scaly' : fam.fur ? 'fur' : fam.slimy ? 'slimy' : fam.rigid ? 'metallic' : fam.glow ? 'translucent' : 'smooth');

  const arms = row['Arms'];
  b.armLength = pick('arms', has(arms, /very long|knees|ground/) ? 1.42 : has(arms, /long/) ? 1.25 : has(arms, /short/) ? 0.8 : has(arms, /none/) ? 0 : stated(arms) ? 1.0 : null, fam.arm);
  b.armThin = has(arms, /thin|spind|stick/);
  b.armCount = countWord(arms, 'arm') ?? (has(row['Extra body parts'], /extra limb/) ? 4 : 2);
  const hands = row['Hands'];
  b.fingers = pick('hands', countWord(hands, 'finger') ?? (has(hands, /pincer|claws or pincers/) ? 2 : null), fam.fingers);
  b.claws = has(hands, /claw|pincer/); b.webbed = has(hands, /web/) || has(row['Legs and feet'], /web/) || !!fam.webbed && !stated(hands);
  b.gloves = has(hands, /glove/); b.handScale = has(hands, /large|long hands/) ? 1.3 : has(hands, /small/) ? 0.8 : 1.0; b.longFingers = has(hands, /long finger|thin finger/);
  const legs = row['Legs and feet'];
  b.legLength = has(legs, /short/) ? 0.82 : has(legs, /long/) ? 1.15 : 1.0; b.legThin = has(legs, /thin/); b.legThick = has(legs, /thick/);
  b.legCount = has(legs, /none seen/) ? 0 : (countWord(legs, 'leg') ?? 2);
  if (!stated(legs)) filled.push('legs');
  b.boots = has(legs, /boot|shoe/) ? ((parseColour(legs) || {}).rgb || [0.1, 0.1, 0.1]) : null;

  const extra = row['Extra body parts'];
  b.extras = ['antennae', 'fangs', 'horns', 'wings', 'tail', 'tentacles', 'hump'].filter((k) => has(extra, new RegExp(k.replace(/s$/, ''))) || (k === 'tentacles' && has(extra, /octopus/)));
  if (fam.wings && !b.extras.includes('wings')) b.extras.push('wings');

  const cl = row['Clothing'], cc = parseColour(row['Clothing color']);
  b.clothing = !stated(cl) ? (fam.suit ? 'suit' : fam.robe ? 'robe' : null) : has(cl, /robe|cloak|cape|gown|tunic/) ? 'robe' : has(cl, /suit|overall|coverall|uniform|jumpsuit|tight/) ? 'suit' : has(cl, /armor|armour|metal/) ? 'armour' : has(cl, /none|naked|unclothed/) ? null : 'clothes';
  if (!stated(cl)) filled.push('clothing');
  b.clothingTight = has(cl, /tight|one-piece|skin/); b.clothingColour = cc ? cc.rgb : (b.clothing ? [0.6, 0.62, 0.65] : null); b.clothingShiny = has(row['Clothing color'], /silver|metal|shin|gold/) || has(cl, /shin|metal|foil/);
  const hm = row['Helmet or headwear'];
  b.headwear = !stated(hm) ? (fam.helmet || null) : has(hm, /none/) ? null : has(hm, /transparent|glass|clear|bubble/) ? 'bubble' : has(hm, /helmet/) ? 'helmet' : has(hm, /hood/) ? 'hood' : has(hm, /mask|goggle|visor/) ? 'mask' : has(hm, /cap|hat/) ? 'cap' : 'helmet';
  b.headwearColour = (parseColour(hm) || {}).rgb || null;
  b.belt = has(row['Belt or emblem'], /belt/); b.emblem = has(row['Belt or emblem'], /emblem|symbol|insignia|badge/) ? String(row['Belt or emblem']) : null; b.pack = has(row['Belt or emblem'], /box|pack/);
  b.tool = stated(row['Tools carried']) ? String(row['Tools carried']) : null;
  const glow = row['Body glow'];
  b.glow = has(glow, /glowing body|^glowed/) ? 'body' : has(glow, /clothing|helmet/) ? 'clothing' : has(glow, /see-through|shadow/) ? 'shadow' : (fam.glow && !stated(glow) ? 'body' : null);

  const ab = String(row['Unusual abilities'] || '').toLowerCase();
  b.abilities = stated(row['Unusual abilities']) ? [...new Set(ABILITY_KEYS.filter(([re]) => re.test(ab)).map(([, k]) => k))] : [];
  b.movement = has(row['How they move'], /float|glid|hover|flew|fly/) ? 'float' : has(row['How they move'], /hop|jump|bounc/) ? 'hop' : has(row['How they move'], /stiff|mechan|robot/) ? 'stiff' : 'walk';
  // Pilot values the accounts never give; chosen from body type and always marked as assumed.
  b.pilot = { gTolerance: fam.rigid ? 40 : b.heightM < 1.3 ? 12 : b.heightM > 2.2 ? 7 : 9, eyeHeightM: +(b.heightM * 0.93).toFixed(3), reachM: +(b.heightM * 0.44 * b.armLength).toFixed(3), vision: b.eyeScale >= 1.5 ? 'lowlight' : fam.rigid ? 'thermal' : 'normal', assumed: true };
  return { body: b, filled: [...new Set(filled)] };
}
