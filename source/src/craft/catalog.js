// Craft catalogue: turns the workbook's "Object types" + "Flight and steering" rows into craft specs
// the flight engine and hull kit can use. Every number comes from the workbook; this file only adds
// (a) SI unit conversion and (b) which hull shape and which flight class reproduces the row.
export const MPH = 0.44704, FT = 0.3048, LB = 0.45359237, G0 = 9.80665, FPM = 0.00508;

// Hull shape + flight class per object type. Sizes are the workbook's "Build concept" sizes, in metres.
export const TYPE_SIM = {
  'Solid orb or sphere': { id: 'orb', shape: 'sphere', size: { diameter: 4 * FT }, flightClass: 'omni', finish: 'white-ceramic', sensorLook: 'cold' },
  'Glowing orb or light': { id: 'glow-orb', shape: 'glow-sphere', size: { diameter: 3 * FT }, flightClass: 'lta', finish: 'translucent-lit', lights: ['red', 'orange', 'white'], canSplit: true },
  'Tic Tac or cigar': { id: 'tic-tac', shape: 'capsule', size: { length: 40 * FT, diameter: 12 * FT }, flightClass: 'field', finish: 'white-ceramic' },
  'Diamond or teardrop with a tail': { id: 'diamond', shape: 'diamond-mast', size: { body: 3 * FT, mast: 6 * FT }, flightClass: 'vectored', finish: 'coated', sensorLook: 'swir-glow' },
  'Disc or saucer': { id: 'disc', shape: 'disc', size: { diameter: 50 * FT, height: 9 * FT }, flightClass: 'disc', finish: 'composite', crew: 2 },
  'Triangle': { id: 'triangle', shape: 'quad-drone', size: { span: 0.3 }, flightClass: 'multirotor', finish: 'plastic', lights: ['green'], lensEffect: 'triangle-bokeh' },
  'Star or spiked shape': { id: 'star', shape: 'star-arms', size: { span: 6 * FT, arms: 8 }, flightClass: 'multirotor', finish: 'carbon', lensEffect: 'star-flare', sensorLook: 'hot-hub' },
  'Rectangle': { id: 'rectangle', shape: 'box-wing', size: { span: 4 * FT, chord: 2.2 * FT }, flightClass: 'wing', finish: 'matte' },
  'Balloon or lantern': { id: 'balloon', shape: 'balloon', size: { diameter: 12 * FT }, flightClass: 'balloon', finish: 'foil' },
  'Birds': { id: 'birds', shape: 'bird', size: { span: 4 * FT }, flightClass: 'flock', members: 5, finish: 'feather', sensorLook: 'pulse' },
  'Aircraft, drone or missile': { id: 'aircraft', shape: 'jet', size: { length: 66 * FT, span: 62 * FT }, flightClass: 'wing', finish: 'painted-metal' },
  'Group or formation, shape unclear': { id: 'formation', shape: 'small-drone', size: { span: 5 * FT }, flightClass: 'swarm', members: 10, finish: 'film' },
  'Glare or light patch': { id: 'glare', shape: 'none', size: {}, flightClass: 'none', lensEffect: 'glare' },
  'Object venting a plume': { id: 'plume', shape: 'twin-prop', size: { length: 65 * FT, span: 94 * FT }, flightClass: 'wing', finish: 'painted-metal', crew: 2, emitter: 'vapor-plume' },
  'Single heat spot, shape unclear': { id: 'heat-spot', shape: 'jet-drone', size: { span: 6 * FT, length: 7 * FT }, flightClass: 'wing', finish: 'composite', sensorLook: 'hot-dot' },
  'Spiral or glowing plume': { id: 'spiral', shape: 'rocket', size: { length: 230 * FT, diameter: 12 * FT }, flightClass: 'rocket', finish: 'painted-metal', emitter: 'spiral-plume' },
  'Cube or pyramid': { id: 'cube', shape: 'cube', size: { edge: 10 * FT }, flightClass: 'multirotor', finish: 'mirror-panels', lights: ['white'] },
  'Jellyfish or irregular shape': { id: 'jellyfish', shape: 'jellyfish', size: { diameter: 6.2 * FT, tendrils: 5 * FT }, flightClass: 'lta', finish: 'foil' },
};

const num = (v) => (typeof v === 'number' && isFinite(v) ? v : (typeof v === 'string' && /^-?[\d.]+$/.test(v.trim()) ? +v : null));
const conv = (v, k) => { const n = num(v); return n == null ? null : n * k; };

/**
 * typeRow: row of "Object types" keyed by column title; flightRow: matching row of "Flight and steering".
 * Returns the craft spec. `flight` holds SI numbers (null where the workbook has words such as "Wind only").
 */
export function craftFromWorkbook(typeRow, flightRow = {}) {
  const name = typeRow['Object type'], sim = TYPE_SIM[name] || { id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), shape: 'sphere', size: {}, flightClass: 'omni', unmapped: true };
  const f = flightRow;
  const flight = {
    cruise: conv(f['Cruise speed (mph)'], MPH), top: conv(f['Top speed (mph)'], MPH), min: conv(f['Slowest speed (mph, 0 = hovers)'], MPH), mach: num(f['Top speed (Mach)']),
    accel: conv(f['Speeding up and braking (g)'], G0), turn: conv(f['Sideways pull in turns (g)'], G0),
    timeToCruise: num(f['Time to cruise speed (sec)']), stopDistance: conv(f['Distance to slow right down (ft)'], FT), turnRadius: conv(f['Turn radius at cruise (ft)'], FT), turnAround: num(f['Time to turn around (sec)']),
    climb: conv(f['Climb rate (ft/min)'], FPM), ceiling: conv(f['Ceiling (ft)'], FT), endurance: conv(f['Flight time (hours)'], 3600), range: conv(f['Range (miles)'], 1609.344),
    mass: conv(f['Weight at takeoff (lb, each)'], LB), cruisePowerW: conv(f['Power to beat drag at cruise (kW)'], 1000), maxWind: conv(f['Strongest takeoff wind (mph)'], MPH),
    hovers: num(f['Slowest speed (mph, 0 = hovers)']) === 0,
  };
  const drag = { frontalArea: conv(typeRow['Frontal area (sq ft)'], FT * FT), cd: num(typeRow['Drag coefficient (assumed)']), topAirspeed: conv(typeRow['Top airspeed (mph)'], MPH), powerW: conv(typeRow['Power to beat drag (kW)'], 1000) };
  return { id: sim.id, name, ...sim, flight, drag, sheet: { type: typeRow, flight: flightRow } };
}

/** Catalogue with lookups; craft = array of specs from craftFromWorkbook (or loaded JSON). */
export class CraftCatalog {
  constructor(craft = []) { this.list = craft; this.byId = new Map(craft.map((c) => [c.id, c])); this.byName = new Map(craft.map((c) => [c.name, c])); }
  get(idOrName) { return this.byId.get(idOrName) || this.byName.get(idOrName); }
  flyable() { return this.list.filter((c) => c.flightClass !== 'none'); }
}
