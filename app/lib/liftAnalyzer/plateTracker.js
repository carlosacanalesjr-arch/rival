// Finds and follows the plate (and so the bar) through the video, from the point the member taps.
// Works on grayscale frames (Float32Array, row by row). Pure functions, no browser APIs.
import { TRACK_MIN_MATCH, TRACK_SEARCH_RADIUS } from "@/app/lib/liftAnalyzer/liftConfig";

// RGBA pixels (from a canvas) -> grayscale.
export function toGray(rgba, width, height) {
  const gray = new Float32Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) gray[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  return gray;
}

function sample(gray, w, h, x, y) {
  const xi = Math.min(w - 1, Math.max(0, Math.round(x)));
  const yi = Math.min(h - 1, Math.max(0, Math.round(y)));
  return gray[yi * w + xi];
}

// The plate's radius in pixels around a tapped center. Along rays outward, every strong edge is a
// candidate; circles centred on the tap (the hub and the rim) show up on most rays at the same
// radius, while edges of the floor or the lifter don't. The rim is the outermost such circle.
// Returns null if nothing stands out.
export function detectPlateRadius(gray, w, h, cx, cy) {
  const minR = Math.max(6, Math.round(Math.min(w, h) * 0.02));
  const maxR = Math.round(Math.min(w, h) * 0.4);
  const rays = 48;
  const BIN = 3;
  const support = new Map(); // radius bin -> rays with an edge there
  const edges = []; // every candidate edge radius, for the final measurement
  for (let k = 0; k < rays; k++) {
    const a = (k / rays) * Math.PI * 2;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const grads = [];
    for (let r = minR; r <= maxR; r++) {
      const x = cx + dx * r;
      const y = cy + dy * r;
      if (x < 2 || y < 2 || x > w - 3 || y > h - 3) break;
      grads.push(Math.abs(sample(gray, w, h, x + dx, y + dy) - sample(gray, w, h, x - dx, y - dy)));
    }
    const top = Math.max(0, ...grads);
    if (top < 12) continue;
    const bins = new Set();
    for (let i = 1; i < grads.length - 1; i++) {
      if (grads[i] >= top * 0.4 && grads[i] >= grads[i - 1] && grads[i] >= grads[i + 1]) {
        bins.add(Math.round((minR + i) / BIN));
        edges.push(minR + i);
      }
    }
    // An edge counts for its bin and the ones next to it (a slightly off-center tap).
    const spread = new Set();
    for (const b of bins) for (const n of [b - 1, b, b + 1]) spread.add(n);
    for (const b of spread) support.set(b, (support.get(b) || 0) + 1);
  }
  if (!support.size) return null;
  const best = Math.max(...support.values());
  if (best < rays / 3) return null;
  const outer = Math.max(...[...support.entries()].filter(([, n]) => n >= best * 0.6).map(([b]) => b)) * BIN;
  // The edges near that circle, measured exactly.
  const near = edges.filter((r) => Math.abs(r - outer) <= BIN * 1.5).sort((a, b) => a - b);
  return near.length ? near[near.length >> 1] : outer;
}

// Least-squares circle through points (Kasa fit). Returns { x, y, r } or null.
function fitCircle(pts) {
  if (pts.length < 3) return null;
  let sx = 0, sy = 0;
  for (const p of pts) {
    sx += p.x;
    sy += p.y;
  }
  const mx = sx / pts.length;
  const my = sy / pts.length;
  let suu = 0, svv = 0, suv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
  for (const p of pts) {
    const u = p.x - mx;
    const v = p.y - my;
    suu += u * u;
    svv += v * v;
    suv += u * v;
    suuu += u * u * u;
    svvv += v * v * v;
    suvv += u * v * v;
    svuu += v * u * u;
  }
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-9) return null;
  const b1 = (suuu + suvv) / 2;
  const b2 = (svvv + svuu) / 2;
  const uc = (b1 * svv - b2 * suv) / det;
  const vc = (b2 * suu - b1 * suv) / det;
  const r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / pts.length);
  return { x: mx + uc, y: my + vc, r };
}

// Edge points along rays from (cx, cy): on each ray, the strong edge closest to radius r0.
function edgePoints(gray, w, h, cx, cy, r0) {
  const rays = 64;
  const win = Math.max(4, r0 * 0.35);
  const pts = [];
  for (let k = 0; k < rays; k++) {
    const a = (k / rays) * Math.PI * 2;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const from = Math.max(2, Math.floor(r0 - win));
    const to = Math.ceil(r0 + win);
    const grads = [];
    for (let r = from; r <= to; r++) {
      const x = cx + dx * r;
      const y = cy + dy * r;
      if (x < 2 || y < 2 || x > w - 3 || y > h - 3) {
        grads.length = 0;
        break;
      }
      grads.push(Math.abs(sample(gray, w, h, x + dx, y + dy) - sample(gray, w, h, x - dx, y - dy)));
    }
    if (grads.length < 3) continue;
    const top = Math.max(...grads);
    if (top < 12) continue;
    let best = -1;
    for (let i = 1; i < grads.length - 1; i++) {
      if (grads[i] >= top * 0.5 && grads[i] >= grads[i - 1] && grads[i] >= grads[i + 1]) {
        if (best < 0 || Math.abs(from + i - r0) < Math.abs(from + best - r0)) best = i;
      }
    }
    if (best < 0) continue;
    // Sub-pixel: parabola through the peak and its neighbours.
    const g0 = grads[best - 1], g1 = grads[best], g2 = grads[best + 1];
    const denom = g0 - 2 * g1 + g2;
    const off = denom ? Math.max(-0.5, Math.min(0.5, (0.5 * (g0 - g2)) / denom)) : 0;
    const r = from + best + off;
    pts.push({ x: cx + dx * r, y: cy + dy * r });
  }
  return { pts, rays };
}

// Refines a guess { x, y, r } into the circle its edges fit best. Returns { circle, score }
// (score: rays whose edge lies on the circle) or null.
function refineCircle(gray, w, h, tapX, tapY, guess) {
  let circle = guess;
  let score = 0;
  for (let pass = 0; pass < 4; pass++) {
    const { pts, rays } = edgePoints(gray, w, h, circle.x, circle.y, circle.r);
    if (pts.length < rays / 3) return null;
    let fit = fitCircle(pts);
    if (!fit) return null;
    // Drop points off the circle (shadows, the bar, a hand) and fit again.
    const resid = pts.map((p) => Math.abs(Math.hypot(p.x - fit.x, p.y - fit.y) - fit.r));
    const sorted = [...resid].sort((a, b) => a - b);
    const cut = Math.max(1.5, 2.5 * sorted[sorted.length >> 1]);
    const kept = pts.filter((_, i) => resid[i] <= cut);
    if (kept.length >= rays / 3) fit = fitCircle(kept) || fit;
    // The tap has to be inside the plate, toward its middle.
    if (fit.r < 4 || Math.hypot(fit.x - tapX, fit.y - tapY) > fit.r * 0.75) return null;
    score = pts.filter((p) => Math.abs(Math.hypot(p.x - fit.x, p.y - fit.y) - fit.r) <= 1.5).length / rays;
    const moved = Math.hypot(fit.x - circle.x, fit.y - circle.y) + Math.abs(fit.r - circle.r);
    circle = fit;
    if (moved < 0.3) break;
  }
  return { circle, score };
}

// The plate around a tap: its centre and radius (pixels), refined so a tap off the centre still
// finds the true circle. Tries a range of starting sizes and keeps the outermost circle with
// strong support (a plate's hub is a circle too, but a smaller one). Returns { x, y, r } or null.
export function detectPlate(gray, w, h, tapX, tapY) {
  const minR = Math.max(6, Math.round(Math.min(w, h) * 0.02));
  const maxR = Math.round(Math.min(w, h) * 0.4);
  const guesses = [];
  const r0 = detectPlateRadius(gray, w, h, tapX, tapY);
  if (r0) guesses.push(r0);
  for (let r = minR; r <= maxR; r *= 1.2) guesses.push(r);
  const found = [];
  for (const r of guesses) {
    const hit = refineCircle(gray, w, h, tapX, tapY, { x: tapX, y: tapY, r });
    if (hit && hit.score >= 0.5) found.push(hit);
  }
  if (!found.length) return null;
  const best = Math.max(...found.map((f) => f.score));
  const pick = found.filter((f) => f.score >= best * 0.8).sort((a, b) => b.circle.r - a.circle.r)[0].circle;
  const r1 = (v) => Math.round(v * 10) / 10;
  return { x: r1(pick.x), y: r1(pick.y), r: r1(pick.r) };
}

const GRID = 24; // template size (GRID x GRID samples across the plate)

// Samples a circular patch (radius r around x, y) into a GRID x GRID vector, plus its mask.
function patch(gray, w, h, x, y, r, mask) {
  const out = new Float32Array(GRID * GRID);
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const k = j * GRID + i;
      if (!mask[k]) continue;
      out[k] = sample(gray, w, h, x + ((i + 0.5) / GRID * 2 - 1) * r, y + ((j + 0.5) / GRID * 2 - 1) * r);
    }
  }
  return out;
}

function circleMask() {
  const m = new Uint8Array(GRID * GRID);
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const u = (i + 0.5) / GRID * 2 - 1;
      const v = (j + 0.5) / GRID * 2 - 1;
      m[j * GRID + i] = u * u + v * v <= 0.95 * 0.95 ? 1 : 0;
    }
  }
  return m;
}

// Normalized correlation (-1..1) of two patches under the mask.
function correlate(a, b, mask) {
  let n = 0;
  let sa = 0;
  let sb = 0;
  for (let k = 0; k < a.length; k++) {
    if (!mask[k]) continue;
    sa += a[k];
    sb += b[k];
    n++;
  }
  const ma = sa / n;
  const mb = sb / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let k = 0; k < a.length; k++) {
    if (!mask[k]) continue;
    const x = a[k] - ma;
    const y = b[k] - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

// Follows the plate frame to frame. `start` is { x, y, r } in pixels on the first frame.
// track(gray) -> { x, y, score } for the next frame, or { lost: true, x, y } (a guess).
export function createPlateTracker(firstGray, w, h, start) {
  const mask = circleMask();
  const r = start.r;
  let template = patch(firstGray, w, h, start.x, start.y, r, mask);
  let pos = { x: start.x, y: start.y };
  let vel = { x: 0, y: 0 };
  let misses = 0;

  const search = (gray, cx, cy, radius, step) => {
    let best = { score: -2, x: cx, y: cy };
    for (let dy = -radius; dy <= radius; dy += step) {
      for (let dx = -radius; dx <= radius; dx += step) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const s = correlate(template, patch(gray, w, h, cx + dx, cy + dy, r, mask), mask);
        if (s > best.score) best = { score: s, x: cx + dx, y: cy + dy };
      }
    }
    return best;
  };

  return function track(gray) {
    const predicted = { x: pos.x + vel.x, y: pos.y + vel.y };
    // Wider search after a miss (the bar may have moved fast, e.g. the second pull).
    const radius = Math.max(4, Math.round(r * TRACK_SEARCH_RADIUS * (1 + Math.min(misses, 3) * 0.5)));
    const coarse = Math.max(1, Math.round(r / 8));
    let best = search(gray, predicted.x, predicted.y, radius, coarse);
    // Also check right where it was (a sudden stop, like the catch).
    const still = search(gray, pos.x, pos.y, coarse * 2, coarse);
    if (still.score > best.score) best = still;
    best = search(gray, best.x, best.y, coarse, 1);

    if (best.score < TRACK_MIN_MATCH) {
      misses += 1;
      pos = predicted;
      vel = { x: vel.x * 0.8, y: vel.y * 0.8 };
      return { lost: true, x: pos.x, y: pos.y, score: best.score };
    }
    misses = 0;
    vel = { x: best.x - pos.x, y: best.y - pos.y };
    pos = { x: best.x, y: best.y };
    // Adapt slowly to blur and light changes on confident matches.
    if (best.score > 0.8) {
      const fresh = patch(gray, w, h, pos.x, pos.y, r, mask);
      for (let k = 0; k < template.length; k++) template[k] = template[k] * 0.9 + fresh[k] * 0.1;
    }
    return { x: pos.x, y: pos.y, score: best.score };
  };
}
