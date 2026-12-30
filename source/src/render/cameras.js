// Every camera Just Watch can look through. Each entry says how that kind of camera records: how fine the picture is, how many a second, how far it
// zooms, what its color, noise and compression look like, and how it is held. These are imitations of the look, tuned by eye from published figures.
// fov: how tall the view is, in degrees. wide = zoomed out, opt = as far in as the glass goes, tele = as far in as it goes at all (digital zoom).
const DEF = { kind: 0, fps: 30, asp: 0, lines: 1080, cap: 720, grain: 1, soft: 1.1, sat: 1, con: 1, tint: [1, 1, 1], lift: 0, sharp: 0.55, block: 0.5, noise: 1, chroma: 1, hdr: 0, inter: 0, levels: 0, mono: 0, barrel: 0, ca: 0, dof: 0, streak: 0, halo: 0, jello: 0.55, vig: 0.2, pix: 0, seam: 0, log: 0, night: 1, bleed: 1, track: 1, wide: 40, opt: 8, tele: 4, k: 1, mount: 'hand', shake: 1, osd: 'none', mic: 'phone' };
const list = [], add = (id, name, year, group, note, o) => { const c = { ...DEF, ...o, id, name, year, group, note }; c.cap = o.cap || (c.lines <= 480 ? 640 : c.lines <= 1100 ? 900 : 1300); list.push(c); return c; };

// ------------------------------------------------------------------ 1990s
const G0 = '1990s', G1 = '2000s', G2 = '2010s', G3 = '2020s', TAPE = { kind: 1, asp: 4 / 3, soft: 1.5, wide: 38, osd: 'tape', mic: 'tape' };
add('palmcorder', 'Panasonic Palmcorder (VHS-C)', 1990, G0, 'Small tapes that played in a home VCR with an adapter.', { ...TAPE, lines: 300, bleed: 1.45, track: 1.5, grain: 1.25, sat: 0.92, con: 0.95, opt: 4, tele: 4, tint: [1.04, 1.0, 0.95], shake: 1.15 });
add('viewcam', 'Sharp ViewCam', 1992, G0, 'A big viewing screen instead of only an eyepiece.', { ...TAPE, lines: 340, bleed: 1.15, track: 0.8, grain: 1.05, sat: 1.08, con: 0.92, opt: 5, tele: 5, tint: [0.97, 1.0, 1.05], shake: 1.35, osd: 'viewcam' });
add('hi8', 'Sony Handycam TR (Hi8)', 1993, G0, 'Palm-size, with a sharper picture than VHS.', { ...TAPE, lines: 430, bleed: 0.75, track: 0.55, grain: 0.8, sat: 1.04, con: 1.04, opt: 4, tele: 4, osd: 'hi8' });
add('quickcam', 'Connectix QuickCam', 1994, G0, 'A grayscale ball-shaped camera that plugged into a computer.', { lines: 240, fps: 12, asp: 4 / 3, mono: 1, levels: 16, pix: 1, block: 0, sharp: 0.2, noise: 1.5, chroma: 0, con: 1.1, wide: 44, opt: 44, tele: 44, mount: 'desk', osd: 'webcam', soft: 1.0, vig: 0.3, jello: 0, mic: 'none' });
add('vx1000', 'Sony DCR-VX1000 (MiniDV)', 1995, G0, 'Brought digital video to consumers and became a skate-video classic.', { lines: 480, asp: 4 / 3, inter: 1, sharp: 1.15, block: 0.35, sat: 1.16, con: 1.08, noise: 0.95, chroma: 1.2, streak: 0.9, barrel: 0.16, opt: 4, tele: 4, tint: [1.0, 1.0, 1.05], pix: 0.35, osd: 'dv', mic: 'tape', jello: 0 });
// ------------------------------------------------------------------ 2000s
add('dzmv100', 'Hitachi DZ-MV100 (DVD)', 2000, G1, 'Recorded straight to small discs.', { lines: 480, asp: 4 / 3, inter: 0.8, sharp: 0.7, block: 1.5, sat: 0.95, noise: 0.9, chroma: 1.3, streak: 0.6, opt: 3.6, tele: 3.6, pix: 0.35, osd: 'dvd', mic: 'tape', jello: 0, soft: 1.3 });
add('dvx100', 'Panasonic AG-DVX100 (24p MiniDV)', 2002, G1, 'Gave low-budget filmmakers a film-like frame rate.', { lines: 480, fps: 24, asp: 4 / 3, sharp: 0.45, block: 0.35, sat: 1.05, con: 0.97, noise: 0.8, chroma: 0.8, streak: 0.5, opt: 4, tele: 4, tint: [1.05, 1.0, 0.92], pix: 0.3, shake: 0.55, mount: 'shoulder', osd: 'dvpro', mic: 'tape', jello: 0, halo: 0.15 });
add('fx1', 'Sony HDR-FX1 (HDV)', 2004, G1, 'Recorded high definition on MiniDV-size tape.', { lines: 1080, inter: 0.8, sharp: 0.75, block: 0.9, sat: 1.04, con: 1.02, noise: 0.7, streak: 0.5, opt: 3.4, tele: 3.4, tint: [0.99, 1.0, 1.04], shake: 0.6, mount: 'shoulder', osd: 'hdv', mic: 'tape', jello: 0, soft: 1.25 });
add('flip', 'Flip Video', 2006, G1, 'A simple point-and-record camera with a built-in USB plug.', { lines: 480, asp: 4 / 3, sharp: 0.9, block: 1.35, sat: 1.12, con: 1.12, noise: 1.35, chroma: 1.5, wide: 36, opt: 36, tele: 18, pix: 0.45, shake: 1.3, night: 1.7, osd: 'flip', jello: 0.8 });
add('5d2', 'Canon EOS 5D Mark II', 2008, G1, 'Brought blurry-background, full-frame HD video to a stills camera.', { lines: 1080, dof: 1, sharp: 0.45, block: 0.4, sat: 1.12, con: 1.12, tint: [1.04, 1.0, 0.95], noise: 0.45, wide: 26, opt: 6, tele: 6, jello: 1.3, vig: 0.42, shake: 0.7, mount: 'shoulder', night: 0.6, osd: 'dslr' });
// ------------------------------------------------------------------ 2010s
add('alexa', 'ARRI Alexa', 2010, G2, 'Helped move Hollywood from film to digital.', { lines: 1500, fps: 24, asp: 2.39, dof: 0.85, sharp: 0.1, block: 0, sat: 0.94, con: 1.04, tint: [1.05, 1.0, 0.93], lift: 0.012, halo: 0.7, noise: 0.35, chroma: 0.3, wide: 26, opt: 4.5, tele: 4.5, jello: 0.2, vig: 0.34, mount: 'tripod', shake: 0.12, night: 0.5, osd: 'cine', soft: 1.25, mic: 'none' });
add('gopro', 'GoPro HD Hero', 2010, G2, 'A tiny, wide-angle camera that mounted to helmets and boards.', { lines: 1080, barrel: 0.42, wide: 94, opt: 94, tele: 94, sharp: 1.1, block: 1.05, sat: 1.12, con: 1.14, noise: 1.1, jello: 1.6, vig: 0.4, ca: 0.6, mount: 'head', shake: 1.6, night: 1.5, osd: 'action', k: 1.25 });
add('phantom', 'DJI Phantom', 2013, G2, 'Made aerial shots affordable, at first by carrying a GoPro.', { lines: 1080, barrel: 0.34, wide: 80, opt: 80, tele: 80, sharp: 0.95, block: 0.95, sat: 1.06, con: 1.08, noise: 0.9, jello: 2.2, vig: 0.34, ca: 0.5, mount: 'drone', shake: 0.5, osd: 'drone', mic: 'drone', k: 1.1 });
add('gh4', 'Panasonic GH4', 2014, G2, 'Recorded 4K internally in a small body.', { lines: 2160, fps: 24, dof: 0.4, sharp: 0.8, block: 0.3, sat: 1.0, con: 1.05, noise: 0.5, wide: 30, opt: 4, tele: 4, jello: 0.9, shake: 0.6, mount: 'shoulder', night: 1.1, osd: 'dslr' });
add('gear360', 'Samsung Gear 360', 2016, G2, 'Two fisheye lenses filmed in every direction at once.', { lines: 700, barrel: 0.75, seam: 1, wide: 108, opt: 108, tele: 108, sharp: 0.7, block: 1.2, sat: 1.05, con: 1.02, noise: 1.0, ca: 1.0, vig: 0.1, jello: 0.4, mount: 'gimbal', shake: 0.5, osd: 'sphere', k: 1.35 });
// ------------------------------------------------------------------ 2020s
add('fx3', 'Sony FX3', 2021, G3, 'A cinema camera small enough for one person, strong in low light.', { lines: 2160, fps: 24, dof: 0.9, sharp: 0.3, block: 0, sat: 1.0, con: 1.0, tint: [1.03, 1.0, 0.96], lift: 0.008, halo: 0.3, noise: 0.25, chroma: 0.25, wide: 26, opt: 4, tele: 4, jello: 0.35, vig: 0.28, mount: 'gimbal', shake: 0.45, night: 0.22, osd: 'cine' });
add('avata', 'DJI Avata (FPV drone)', 2022, G3, 'Flown through goggles for fast, swooping shots.', { lines: 2160, fps: 60, barrel: 0.40, wide: 92, opt: 92, tele: 92, sharp: 0.85, block: 0.4, sat: 1.1, con: 1.08, noise: 0.6, jello: 0.25, vig: 0.3, ca: 0.4, mount: 'fpv', shake: 0.35, osd: 'fpv', mic: 'fpv', k: 1.5 });
add('pocket3', 'DJI Osmo Pocket 3', 2023, G3, 'A 1-inch sensor on a tiny motorized stabilizer.', { lines: 2160, fps: 60, dof: 0.2, sharp: 0.7, block: 0.2, sat: 1.08, con: 1.03, noise: 0.35, wide: 54, opt: 27, tele: 13, jello: 0.2, mount: 'gimbal', shake: 0.3, night: 0.6, hdr: 0.3, osd: 'gimbal' });
// ------------------------------------------------------------------ phones. l = lines, f = pictures a second, o and z = how many times closer the glass, then software, brings it (1 = no zoom)
const phone = (group, id, name, year, l, f, o, z, note, x = {}) => { const age = Math.min(Math.max((year - 2008) / 18, 0), 1), base = x.wide || 36; add(id, name, year, group, note, { lines: l, fps: f, wide: base, opt: base / o, tele: base / Math.max(z, 1), noise: 1.6 - 1.25 * age, chroma: 1.7 - 1.4 * age, block: 1.5 - 1.25 * age, sharp: 0.9 - 0.1 * age, hdr: year < 2016 ? 0 : Math.min((year - 2015) / 9, 1), sat: 1.02 + 0.06 * age, con: 1.12 - 0.08 * age, night: 2.0 - 1.55 * age, jello: 1.6 - 1.4 * age, shake: 1.25 - 0.85 * age, pix: l <= 480 ? 0.5 : 0, vig: 0.26 - 0.12 * age, osd: 'phone', soft: 1.15 - 0.1 * age, ...x }); };
const I = (...a) => phone('iPhone', ...a), A = (...a) => phone('Android', ...a), WARM = [1.025, 1.0, 0.965], COOL = [0.985, 1.0, 1.02];
I('ip3gs', 'iPhone 3GS', 2009, 480, 30, 1, 1, 'The first iPhone that recorded video, at 480p.', { asp: 4 / 3, tint: COOL });
I('ip4', 'iPhone 4', 2010, 720, 30, 1, 1, '720p, with a light for filming at night.', { tint: WARM });
I('ip4s', 'iPhone 4S', 2011, 1080, 30, 1, 1, '1080p with electronic steadying.', { tint: WARM });
I('ip5', 'iPhone 5', 2012, 1080, 30, 1, 1, '1080p with better steadying and face detection.', { tint: WARM });
I('ip5s', 'iPhone 5s', 2013, 1080, 30, 1, 3, '1080p with a zoom while filming, and slow motion.', { tint: WARM });
I('ip6', 'iPhone 6', 2014, 1080, 60, 1, 3, '1080p at 60 pictures a second, with focus that follows.', { tint: WARM });
I('ip6s', 'iPhone 6s', 2015, 2160, 30, 1, 3, 'The first iPhone with 4K video.', { tint: WARM });
I('ipse', 'iPhone SE', 2016, 2160, 30, 1, 3, 'The 6s camera in a small body.', { tint: WARM });
I('ip7p', 'iPhone 7 Plus', 2016, 2160, 30, 2, 6, 'A second lens that sees twice as close.', { tint: WARM });
I('ip8', 'iPhone 8', 2017, 2160, 60, 1, 3, '4K at 60 pictures a second.', { tint: WARM });
I('ipx', 'iPhone X', 2017, 2160, 60, 2, 6, '4K at 60, with both lenses steadied.', { tint: WARM });
I('ipxs', 'iPhone XS', 2018, 2160, 60, 2, 6, 'Wider range between dark and bright at 30 pictures a second.', { tint: WARM });
I('ip11', 'iPhone 11', 2019, 2160, 60, 1, 3, 'Added an ultra-wide lens.', { tint: WARM, wide: 60 });
I('ip11p', 'iPhone 11 Pro', 2019, 2160, 60, 2, 6, 'Three lenses, all of them 4K at 60.', { tint: WARM, wide: 60, opt: 18, tele: 6 });
I('ip12', 'iPhone 12', 2020, 2160, 60, 1, 3, 'The first phones to film in Dolby Vision HDR.', { tint: WARM, wide: 60, opt: 36, tele: 12 });
I('ip12p', 'iPhone 12 Pro Max', 2020, 2160, 60, 2.5, 7, 'A bigger sensor that moves to stay steady.', { tint: WARM, wide: 60, opt: 14.4, tele: 5.1 });
I('ip13', 'iPhone 13', 2021, 2160, 60, 1, 3, 'Cinematic mode blurs the background as it films.', { wide: 60, opt: 36, tele: 12, dof: 0.35 });
I('ip13p', 'iPhone 13 Pro', 2021, 2160, 60, 3, 9, 'A three-times lens and ProRes recording.', { wide: 60, opt: 12, tele: 4, dof: 0.35 });
I('ip14', 'iPhone 14', 2022, 2160, 60, 1, 3, 'Action mode steadies a running camera.', { wide: 60, opt: 36, tele: 12, shake: 0.35 });
I('ip14p', 'iPhone 14 Pro', 2022, 2160, 60, 3, 9, 'A 48-megapixel main camera and Action mode.', { wide: 60, opt: 12, tele: 4, shake: 0.35 });
I('ip15', 'iPhone 15', 2023, 2160, 60, 2, 6, 'A 48-megapixel main camera on the standard model.', { wide: 60, opt: 18, tele: 6 });
I('ip15p', 'iPhone 15 Pro (Log)', 2023, 2160, 24, 5, 15, 'Records Log video, which allows film-style color grading. You see the flat Log picture first, then the grade.', { wide: 60, opt: 7.2, tele: 2.6, log: 1, tint: [1.04, 1.0, 0.94], sat: 1.02, con: 1.05, halo: 0.2, sharp: 0.4, shake: 0.4 });
I('ip16', 'iPhone 16', 2024, 2160, 60, 2, 6, 'A camera button on the side, and spatial video.', { wide: 60, opt: 18, tele: 6 });
I('ip16p', 'iPhone 16 Pro', 2024, 2160, 60, 5, 15, '4K at up to 120 pictures a second.', { wide: 60, opt: 7.2, tele: 2.6 });
I('ipair', 'iPhone Air', 2025, 2160, 60, 2, 6, 'One camera in a very thin phone.', { wide: 36, opt: 18, tele: 6 });
I('ip17', 'iPhone 17', 2025, 2160, 60, 2, 6, 'Two 48-megapixel cameras.', { wide: 60, opt: 18, tele: 6 });
I('ip17p', 'iPhone 17 Pro', 2025, 2160, 60, 8, 15, 'A longer lens, and ProRes RAW for film crews.', { wide: 60, opt: 5, tele: 2.6 });
I('ip17e', 'iPhone 17e', 2026, 2160, 60, 2, 6, 'The simpler 2026 model, with a single 48-megapixel camera.', { wide: 36, opt: 18, tele: 6 });
I('ipduo', 'iPhone Duo', 2026, 2160, 60, 2, 6, 'The first folding iPhone.', { wide: 60, opt: 18, tele: 6 });
I('ip18p', 'iPhone 18 Pro', 2026, 2160, 60, 8, 15, 'The newest: an opening in the main lens that really changes size, from f/1.48 to f/4.', { wide: 60, opt: 5, tele: 2.6, dof: 0.3, night: 0.35 });
A('g1', 'T-Mobile G1', 2008, 288, 15, 1, 1, 'The first Android phone. Video came later, by update, and very small.', { asp: 11 / 9, tint: COOL, pix: 0.9, sat: 0.85 });
A('droid', 'Motorola Droid', 2009, 480, 24, 1, 1, 'DVD-size video at about 24 pictures a second.', { asp: 3 / 2, tint: COOL });
A('nexusone', 'Nexus One', 2010, 480, 20, 1, 2, 'The first phone sold by Google.', { asp: 3 / 2, tint: WARM });
A('gs1', 'Samsung Galaxy S', 2010, 720, 30, 1, 1, 'The first Galaxy S: 720p.', { sat: 1.2 });
A('gs2', 'Samsung Galaxy S II', 2011, 1080, 30, 1, 4, '1080p on a very thin phone.', { sat: 1.2 });
A('gs3', 'Samsung Galaxy S III', 2012, 1080, 30, 1, 4, 'Stills while filming in 1080p.', { sat: 1.18 });
A('m7', 'HTC One (M7)', 2013, 1080, 30, 1, 4, 'Fewer, larger pixels and a lens that steadies itself.', { sat: 1.08, shake: 0.8, night: 1.2 });
A('note3', 'Samsung Galaxy Note 3', 2013, 2160, 30, 1, 4, 'One of the first phones with 4K video.', { sat: 1.16 });
A('nexus5', 'Nexus 5', 2013, 1080, 30, 1, 4, 'Plain Android, with a steadied lens.', { sat: 0.98 });
A('gs5', 'Samsung Galaxy S5', 2014, 2160, 30, 1, 4, '4K, and very fast focus.', { sat: 1.16 });
A('gs7', 'Samsung Galaxy S7', 2016, 2160, 30, 1, 8, 'A brighter lens and focus that uses every pixel.', { sat: 1.14, night: 0.9 });
A('pixel1', 'Google Pixel', 2016, 2160, 30, 1, 7, 'Steadied by software so strongly that it seems to float.', { tint: COOL, shake: 0.4 });
A('gs8', 'Samsung Galaxy S8', 2017, 2160, 30, 1, 8, '4K with electronic and optical steadying.', { sat: 1.12 });
A('pixel2', 'Google Pixel 2', 2017, 2160, 30, 1, 7, 'Optical and electronic steadying together.', { tint: COOL, shake: 0.35 });
A('gs9', 'Samsung Galaxy S9', 2018, 2160, 60, 1, 8, 'A lens opening that switches between two sizes.', { sat: 1.12, night: 0.75 });
A('p20pro', 'Huawei P20 Pro', 2018, 2160, 30, 3, 10, 'Three cameras, one of them a three-times lens.', { sat: 1.08, night: 0.7 });
A('gs10', 'Samsung Galaxy S10+', 2019, 2160, 60, 2, 10, 'Ultra-wide, main and twice-as-close lenses.', { sat: 1.1, wide: 60 });
A('p30pro', 'Huawei P30 Pro', 2019, 2160, 30, 5, 10, 'A folded lens that sees five times closer.', { sat: 1.08, night: 0.5, wide: 60, opt: 7.2, tele: 3.6 });
A('s20u', 'Samsung Galaxy S20 Ultra', 2020, 4320, 24, 4, 20, 'The first Galaxy that films in 8K.', { sat: 1.1, wide: 60, opt: 9, tele: 1.8 });
A('s21u', 'Samsung Galaxy S21 Ultra', 2021, 2160, 60, 10, 20, 'Two long lenses, three and ten times closer.', { sat: 1.09, wide: 60, opt: 3.6, tele: 1.8 });
A('px6p', 'Google Pixel 6 Pro', 2021, 2160, 60, 4, 20, 'A four-times lens and live HDR.', { tint: COOL, wide: 60, opt: 9, tele: 1.8 });
A('s22u', 'Samsung Galaxy S22 Ultra', 2022, 2160, 60, 10, 20, 'Built for night filming.', { sat: 1.08, wide: 60, opt: 3.6, tele: 1.8, night: 0.5 });
A('px7p', 'Google Pixel 7 Pro', 2022, 2160, 60, 5, 20, 'A five-times lens and background blur.', { tint: COOL, wide: 60, opt: 7.2, tele: 1.8 });
A('s23u', 'Samsung Galaxy S23 Ultra', 2023, 4320, 30, 10, 20, 'A 200-megapixel sensor, and 8K at 30.', { sat: 1.07, wide: 60, opt: 3.6, tele: 1.8 });
A('px8p', 'Google Pixel 8 Pro', 2023, 2160, 60, 5, 20, 'Video Boost brightens night video after filming.', { tint: COOL, wide: 60, opt: 7.2, tele: 1.8, night: 0.4 });
A('x14u', 'Xiaomi 14 Ultra', 2024, 2160, 60, 5, 20, 'A 1-inch main sensor with lenses tuned by Leica.', { sat: 1.0, con: 1.08, wide: 60, opt: 7.2, tele: 1.8, dof: 0.3, vig: 0.3 });
A('s24u', 'Samsung Galaxy S24 Ultra', 2024, 2160, 60, 5, 20, 'A 50-megapixel five-times lens.', { sat: 1.06, wide: 60, opt: 7.2, tele: 1.8 });
A('px9p', 'Google Pixel 9 Pro', 2024, 2160, 60, 5, 20, '8K by way of Video Boost.', { tint: COOL, wide: 60, opt: 7.2, tele: 1.8 });
A('s25u', 'Samsung Galaxy S25 Ultra', 2025, 2160, 60, 5, 20, 'Cleaner night video, and Log.', { sat: 1.05, wide: 60, opt: 7.2, tele: 1.8, night: 0.42 });
A('px10p', 'Google Pixel 10 Pro', 2025, 2160, 60, 5, 20, 'A five-times lens on a small phone.', { tint: COOL, wide: 60, opt: 7.2, tele: 1.8 });
A('x300u', 'vivo X300 Ultra', 2026, 2160, 60, 3.5, 20, 'A long lens made for filming from the crowd.', { sat: 1.03, wide: 60, opt: 10, tele: 1.8, dof: 0.25 });
A('s26u', 'Samsung Galaxy S26 Ultra', 2026, 4320, 30, 5, 20, '8K at 30, and a lock that keeps the horizon level however you turn it.', { sat: 1.05, wide: 60, opt: 7.2, tele: 1.8, shake: 0.25, night: 0.38 });
A('px11p', 'Google Pixel 11 Pro', 2026, 2160, 60, 5, 20, 'New main and five-times cameras.', { tint: COOL, wide: 60, opt: 7.2, tele: 1.8, night: 0.36 });
A('x10pm', 'OPPO Find X10 Pro Max', 2026, 2160, 60, 3, 20, 'Three 200-megapixel cameras, and a video mode with very wide range.', { sat: 1.03, wide: 62, opt: 11, tele: 1.8, hdr: 1.15, night: 0.34 });
// ------------------------------------------------------------------ last of the twenty, and the plain kinds
add('rayban', 'Ray-Ban Meta glasses', 2023, G3, 'Films hands-free from eye level.', { lines: 1400, asp: 0.75, wide: 84, opt: 84, tele: 84, barrel: 0.2, sharp: 0.8, block: 0.6, sat: 1.05, con: 1.04, noise: 0.8, hdr: 0.5, jello: 0.7, mount: 'glasses', shake: 0.8, osd: 'none', k: 1.15, night: 1.2 });
{ const j = list.findIndex((c) => c.id === 'rayban'), i = list.findIndex((c) => c.id === 'pocket3'), [r] = list.splice(j, 1); list.splice(i + 1, 0, r); }
const S = 'Film and sensors';
add('film', '8 mm home movie film', 1965, S, 'Color film, a little too warm, with dust and scratches.', { kind: 2, fps: 24, asp: 4 / 3, lines: 520, soft: 1.35, wide: 40, opt: 5, tele: 5, osd: 'none', mic: 'film', cap: 720 });
add('film-bw', '16 mm black and white film', 1947, S, 'The newsreel look.', { kind: 3, fps: 24, asp: 4 / 3, lines: 440, grain: 0.8, soft: 1.35, wide: 40, opt: 5, tele: 5, osd: 'none', mic: 'film', cap: 720 });
add('nvg', 'Night-vision goggles', 2005, S, 'Green, grainy and very sensitive.', { kind: 5, asp: 4 / 3, lines: 520, soft: 1.5, wide: 40, opt: 6, tele: 6, osd: 'none', mic: 'nvg', cap: 720 });
export const CAMERA_LIST = list, CAMERA = new Map(list.map((c) => [c.id, c])), CAMERA_GROUPS = [...new Set(list.map((c) => c.group))];
/** What Automatic uses: the kind of camera people had in that year. */
export const PLAIN = { phone: { ...DEF, id: 'phone', lines: 620, cap: 720, soft: 1.15, wide: 58, opt: 2, tele: 0.35 }, tape: { ...DEF, id: 'tape', kind: 1, asp: 4 / 3, lines: 400, cap: 720, soft: 1.5, wide: 58, opt: 0.35, tele: 0.35, osd: 'date', mic: 'tape' }, film: { ...DEF, id: 'film', kind: 2, fps: 24, asp: 4 / 3, lines: 520, cap: 720, soft: 1.35, wide: 58, opt: 0.35, tele: 0.35, mic: 'film' }, 'film-bw': { ...DEF, id: 'film-bw', kind: 3, fps: 24, asp: 4 / 3, lines: 440, cap: 720, grain: 0.8, soft: 1.35, wide: 58, opt: 0.35, tele: 0.35, mic: 'film' }, ir: { ...DEF, id: 'ir', kind: 4, asp: 4 / 3, lines: 480, cap: 720, soft: 1.45, mic: 'ir' }, nvg: { ...DEF, id: 'nvg', kind: 5, asp: 4 / 3, lines: 520, cap: 720, soft: 1.5, wide: 58, opt: 0.35, tele: 0.35, mic: 'nvg' }, swir: { ...DEF, id: 'swir', kind: 6, asp: 4 / 3, lines: 500, cap: 720, grain: 0.9, soft: 1.35, mic: 'ir' } };
