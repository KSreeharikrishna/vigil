"""Scene fingerprints: a compact description of what a camera sees, used to tell rooms apart.

A fingerprint mixes colour statistics (which barely change when a camera is turned a little)
with a coarse layout of colour and edges (which separates rooms that share a colour scheme).
Each room keeps a few fingerprints taken by cameras placed in it. A movable camera compares
its current view with every room's fingerprints to work out where it is.
"""

from __future__ import annotations

import io

import numpy as np
from PIL import Image

SIZE = (96, 72)
HUE_BINS, SAT_BINS, VAL_BINS = 12, 3, 8
GRID = (4, 3)
EDGE_GRID = (2, 2)
EDGE_BINS = 8

_HS = HUE_BINS * SAT_BINS + 1  # +1: one bin for grey (unsaturated) pixels
_LEN = _HS + VAL_BINS + GRID[0] * GRID[1] * 3 + EDGE_GRID[0] * EDGE_GRID[1] * EDGE_BINS + 1
FINGERPRINT_LEN = _LEN


def fingerprint(jpeg: bytes) -> list[float] | None:
    """Fingerprint of a JPEG frame, or None if the frame cannot be used (unreadable or too
    dark/flat to say anything about the place, e.g. a covered lens)."""
    try:
        img = Image.open(io.BytesIO(jpeg))
        img.draft("RGB", (SIZE[0] * 2, SIZE[1] * 2))  # fast JPEG downscale while decoding
        img = img.convert("RGB").resize(SIZE, Image.Resampling.BOX)
    except Exception:  # noqa: BLE001
        return None
    rgb = np.asarray(img, dtype=np.float32) / 255.0
    hsv = np.asarray(img.convert("HSV"), dtype=np.float32) / 255.0
    h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]

    if v.mean() < 0.06 or v.std() < 0.02:
        return None

    # Hue x saturation histogram for coloured pixels, plus one bin for grey pixels. Soft
    # binning (each pixel shared between neighbouring bins) keeps a large plain wall from
    # jumping between bins when the light changes a little.
    w_col = np.clip((s - 0.12) / 0.12, 0, 1) * np.clip((v - 0.08) / 0.08, 0, 1)
    hp = h * HUE_BINS - 0.5
    h0 = np.floor(hp)
    hf = hp - h0
    h0 = h0.astype(int) % HUE_BINS
    h1 = (h0 + 1) % HUE_BINS
    sp = np.clip((s - 0.12) / 0.88 * SAT_BINS - 0.5, 0, SAT_BINS - 1)
    s0 = np.minimum(np.floor(sp).astype(int), SAT_BINS - 2)
    sf = sp - s0
    hs = np.zeros(_HS, dtype=np.float64)
    for hb, hw in ((h0, 1 - hf), (h1, hf)):
        for sb, sw in ((s0, 1 - sf), (s0 + 1, sf)):
            hs += np.bincount((hb * SAT_BINS + sb).ravel(), weights=(w_col * hw * sw).ravel(),
                              minlength=_HS)
    hs[HUE_BINS * SAT_BINS] += (1 - w_col).sum()
    hs = (hs / hs.sum()).astype(np.float32)

    # Brightness histogram after normalising exposure, so lights dimming matters less.
    vn = (v - v.mean()) / (v.std() + 1e-6)
    vp = np.clip((vn + 2.0) / 4.0 * VAL_BINS - 0.5, 0, VAL_BINS - 1)
    v0 = np.minimum(np.floor(vp).astype(int), VAL_BINS - 2)
    vf = vp - v0
    vh = (np.bincount(v0.ravel(), weights=(1 - vf).ravel(), minlength=VAL_BINS)
          + np.bincount((v0 + 1).ravel(), weights=vf.ravel(), minlength=VAL_BINS))
    vh = (vh / vh.sum()).astype(np.float32)

    # Coarse colour layout: mean chromaticity per cell (brightness-independent).
    chroma = rgb / (rgb.sum(axis=2, keepdims=True) + 1e-3)
    gx, gy = GRID
    cells = []
    for r in range(gy):
        for c in range(gx):
            cell = chroma[r * SIZE[1] // gy:(r + 1) * SIZE[1] // gy,
                          c * SIZE[0] // gx:(c + 1) * SIZE[0] // gx]
            cells.extend(cell.reshape(-1, 3).mean(axis=0))
    layout = np.asarray(cells, dtype=np.float32)

    # Edge orientation histograms in a 2x2 grid (texture and structure of the place).
    gray = rgb.mean(axis=2)
    dx = np.zeros_like(gray)
    dy = np.zeros_like(gray)
    dx[:, 1:-1] = gray[:, 2:] - gray[:, :-2]
    dy[1:-1, :] = gray[2:, :] - gray[:-2, :]
    mag = np.hypot(dx, dy)
    ang = (np.arctan2(dy, dx) % np.pi) / np.pi
    ab = np.minimum((ang * EDGE_BINS).astype(int), EDGE_BINS - 1)
    ex, ey = EDGE_GRID
    edges = []
    for r in range(ey):
        for c in range(ex):
            sl = (slice(r * SIZE[1] // ey, (r + 1) * SIZE[1] // ey),
                  slice(c * SIZE[0] // ex, (c + 1) * SIZE[0] // ex))
            hist = np.bincount(ab[sl].ravel(), weights=mag[sl].ravel(), minlength=EDGE_BINS)
            edges.extend(hist / (hist.sum() + 1e-6))
    edge_density = float(np.clip(mag.mean() * 10, 0, 1))

    vec = np.concatenate([hs, vh, layout, np.asarray(edges, dtype=np.float32), [edge_density]])
    return [round(float(x), 5) for x in vec]


def similarity(a, b) -> float:
    """0 (nothing alike) to 1 (same view). Takes lists or float32 arrays."""
    x = np.asarray(a, dtype=np.float32)
    y = np.asarray(b, dtype=np.float32)
    if x.shape != (FINGERPRINT_LEN,) or y.shape != (FINGERPRINT_LEN,):
        return 0.0
    o = 0
    hs = float(np.minimum(x[o:o + _HS], y[o:o + _HS]).sum())
    o += _HS
    vh = float(np.minimum(x[o:o + VAL_BINS], y[o:o + VAL_BINS]).sum())
    o += VAL_BINS
    n = GRID[0] * GRID[1] * 3
    layout = float(1.0 - np.clip(np.abs(x[o:o + n] - y[o:o + n]).mean() * 12, 0, 1))
    o += n
    n = EDGE_GRID[0] * EDGE_GRID[1] * EDGE_BINS
    edges = float(np.minimum(x[o:o + n], y[o:o + n]).sum() / (EDGE_GRID[0] * EDGE_GRID[1]))
    o += n
    density = float(1.0 - min(1.0, abs(x[o] - y[o]) * 3))
    return 0.40 * hs + 0.10 * vh + 0.20 * layout + 0.20 * edges + 0.10 * density


def valid_fingerprint(v) -> bool:
    return isinstance(v, list) and len(v) == FINGERPRINT_LEN and all(
        isinstance(x, (int, float)) for x in v)
