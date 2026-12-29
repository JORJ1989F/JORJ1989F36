// Builds one square of terrain as plain number arrays. No renderer here, so it runs equally well in a background thread.
export const FACES = [   // origin + u axis + v axis for each cube face
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];
export const DETAIL_PERIOD = 16384, FINE_PERIOD = 256, HEIGHT_PERIOD = 256;
const Q = Math.PI / 4;
export function patchDir(face, u, v, out, o = 0) {
  const F = FACES[face], a = Math.tan(u * Q), b = Math.tan(v * Q), x = F[0][0] + F[1][0] * a + F[2][0] * b, y = F[0][1] + F[1][1] * a + F[2][1] * b, z = F[0][2] + F[1][2] * a + F[2][2] * b, l = 1 / Math.sqrt(x * x + y * y + z * z);
  out[o] = x * l; out[o + 1] = y * l; out[o + 2] = z * l; return out;
}
/** q: { face, u0, v0, size, N, R, edge, sea (or null), centreDir: [x,y,z] }; height(x, y, z, cell) in metres. */
export function buildPatchArrays(q, height) {
  const { face, u0, v0, size, N, R, edge, sea, centreDir } = q, M = N + 3, cell = edge / N, pos = new Float64Array(M * M * 3), hs = new Float32Array(M * M), dirs = new Float32Array(M * M * 3), d = [0, 0, 0];
  let hmin = Infinity, hmax = -Infinity;
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    patchDir(face, u0 + ((i - 1) / N) * size, v0 + ((j - 1) / N) * size, d); const h = height(d[0], d[1], d[2], cell), k = j * M + i, r = R + h;
    pos[k * 3] = d[0] * r; pos[k * 3 + 1] = d[1] * r; pos[k * 3 + 2] = d[2] * r; hs[k] = h; dirs[k * 3] = d[0]; dirs[k * 3 + 1] = d[1]; dirs[k * 3 + 2] = d[2]; if (h < hmin) hmin = h; if (h > hmax) hmax = h;
  }
  const cH = hs[Math.floor(M / 2) * M + Math.floor(M / 2)], c = [centreDir[0] * (R + cH), centreDir[1] * (R + cH), centreDir[2] * (R + cH)], V = (N + 1) * (N + 1), S = 4 * (N + 1);
  const p = new Float32Array((V + S) * 3), n = new Float32Array((V + S) * 3), dr = new Float32Array((V + S) * 3), det = new Float32Array((V + S) * 2), fine = new Float32Array((V + S) * 3), hh = new Float32Array(V + S);
  const a = face * 977 + u0 * Q * R, b = v0 * Q * R, baseA = Math.floor(a / DETAIL_PERIOD) * DETAIL_PERIOD, baseB = Math.floor(b / DETAIL_PERIOD) * DETAIL_PERIOD, fA = Math.floor(a / FINE_PERIOD) * FINE_PERIOD, fB = Math.floor(b / FINE_PERIOD) * FINE_PERIOD, fH = Math.floor(hmin / HEIGHT_PERIOD) * HEIGHT_PERIOD;
  const flatten = Math.min(1, Math.max(0, (Math.log2(cell) - 10.5) / 4)) * 0.92;      // coarse squares sample the ground too sparsely for honest slopes: ease their normals toward the sphere's
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const k = (j + 1) * M + (i + 1), o = j * (N + 1) + i, l = (k - 1) * 3, r = (k + 1) * 3, dn = (k - M) * 3, up = (k + M) * 3, k3 = k * 3, o3 = o * 3;
    for (let x = 0; x < 3; x++) { p[o3 + x] = pos[k3 + x] - c[x]; dr[o3 + x] = dirs[k3 + x]; }
    const ax = pos[r] - pos[l], ay = pos[r + 1] - pos[l + 1], az = pos[r + 2] - pos[l + 2], bx = pos[up] - pos[dn], by = pos[up + 1] - pos[dn + 1], bz = pos[up + 2] - pos[dn + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, q1 = 1 / Math.hypot(nx, ny, nz); const X = dirs[k3], Y = dirs[k3 + 1], Z = dirs[k3 + 2]; if (nx * X + ny * Y + nz * Z < 0) q1 = -q1; nx *= q1; ny *= q1; nz *= q1;
    if (flatten > 0) { nx += (X - nx) * flatten; ny += (Y - ny) * flatten; nz += (Z - nz) * flatten; q1 = 1 / Math.hypot(nx, ny, nz); nx *= q1; ny *= q1; nz *= q1; }
    n[o3] = nx; n[o3 + 1] = ny; n[o3 + 2] = nz; hh[o] = hs[k]; const A = face * 977 + (u0 + (i / N) * size) * Q * R, B = (v0 + (j / N) * size) * Q * R;
    det[o * 2] = A - baseA; det[o * 2 + 1] = B - baseB; fine[o3] = A - fA; fine[o3 + 1] = B - fB; fine[o3 + 2] = hs[k] - fH;
  }
  // skirts hide the hairline gaps between neighbouring squares of different detail
  const drop = Math.max(edge * 0.06, (hmax - hmin) * 0.25 + 2); let s = V;
  for (let e = 0; e < 4; e++) for (let i = 0; i <= N; i++, s++) {
    const o = e === 0 ? i : e === 1 ? N * (N + 1) + i : e === 2 ? i * (N + 1) : i * (N + 1) + N, da = e === 2 ? -drop : e === 3 ? drop : 0, db = e === 0 ? -drop : e === 1 ? drop : 0;
    for (let x = 0; x < 3; x++) { p[s * 3 + x] = p[o * 3 + x] - dr[o * 3 + x] * drop; n[s * 3 + x] = n[o * 3 + x]; dr[s * 3 + x] = dr[o * 3 + x]; }
    det[s * 2] = det[o * 2] + da; det[s * 2 + 1] = det[o * 2 + 1] + db; fine[s * 3] = fine[o * 3] + da; fine[s * 3 + 1] = fine[o * 3 + 1] + db; fine[s * 3 + 2] = fine[o * 3 + 2] - drop; hh[s] = hh[o];
  }
  let wp = null; if (sea !== null && sea !== undefined && hmin < sea) { wp = new Float32Array(p.length); for (let o = 0; o < V + S; o++) { const r = R + sea - (o >= V ? drop : 0); for (let x = 0; x < 3; x++) wp[o * 3 + x] = dr[o * 3 + x] * r - c[x]; } }
  return { p, n, dr, det, fine, hh, wp, c, cH, hmin, hmax, drop };
}
/** Triangle list shared by every square of the same resolution. */
export function patchIndex(N) {
  const V = (N + 1) * (N + 1), idx = []; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = j * (N + 1) + i; idx.push(q, q + 1, q + N + 1, q + 1, q + N + 2, q + N + 1); }
  const at = [(i) => i, (i) => N * (N + 1) + i, (i) => i * (N + 1), (i) => i * (N + 1) + N]; let s = V;
  for (let e = 0; e < 4; e++) for (let i = 0; i <= N; i++, s++) if (i < N) { const o = at[e](i), o2 = at[e](i + 1); if (e === 0 || e === 3) idx.push(o, s, o2, o2, s, s + 1); else idx.push(o, o2, s, o2, s + 1, s); }
  return new Uint16Array(idx);
}
