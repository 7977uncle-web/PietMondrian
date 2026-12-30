// src/core/cutOptimizer.js
// 1D aluminum extrusion stock-bar optimizer + 2D per-material/thickness sheet nester & laser SVG exporter.

const EPS = 1e-4;
const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;

export const DEFAULT_SHEET_WIDTH = 600;
export const DEFAULT_SHEET_HEIGHT = 900;

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function clampNonNeg(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function clampPositive(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Optimize 1D extrusion cuts across standard stock bars using Best-Fit Decreasing (BFD).
 * Groups cuts by extrusion profile (e.g., 20 -> "2020", 30 -> "3030", 40 -> "4040").
 *
 * @param {Array<{
 *   tag: string,
 *   length: number,
 *   profile: number,
 *   qty?: number,
 *   frameName?: string,
 *   axis?: string,
 *   role?: string,
 *   edgeId?: string,
 * }>} pieces
 * @param {{
 *   stockLength?: number,
 *   stockLengthsByProfile?: Record<string, number>,
 *   kerf?: number,
 *   endTrim?: number,
 * }} options
 */
export function optimize1DCuts(pieces, options = {}) {
  const defaultStock = clampPositive(options.stockLength, 2000);
  const kerf = clampNonNeg(options.kerf, 3);
  const endTrim = clampNonNeg(options.endTrim, 10);
  const byProfileOverride = options.stockLengthsByProfile || {};

  // Expand qty and bucket by profile
  const byProfile = new Map();
  for (const item of pieces || []) {
    const profileNum = Number(item.profile) || 20;
    const len = round2(Number(item.length) || 0);
    if (len <= 0) continue;
    const qty = Math.max(1, Math.round(Number(item.qty) || 1));

    if (!byProfile.has(profileNum)) byProfile.set(profileNum, []);
    const bucket = byProfile.get(profileNum);
    for (let i = 0; i < qty; i++) {
      bucket.push({
        tag: item.tag || 'E?',
        length: len,
        profile: profileNum,
        frameName: item.frameName || '',
        axis: item.axis || '',
        role: item.role || '',
        edgeId: item.edgeId || '',
      });
    }
  }

  const profileKeys = [...byProfile.keys()].sort((a, b) => a - b);
  const groups = [];
  let grandTotalBars = 0;
  let grandTotalCutMm = 0;
  let grandTotalStockMm = 0;
  let grandOversized = 0;

  for (const profile of profileKeys) {
    const profileLabel = `${profile}${profile}`;
    const stockLength = clampPositive(
      byProfileOverride[profile] ?? byProfileOverride[profileLabel],
      defaultStock
    );
    const usableLength = round2(Math.max(0, stockLength - 2 * endTrim));

    const sorted = [...byProfile.get(profile)].sort(
      (a, b) => b.length - a.length || a.tag.localeCompare(b.tag)
    );

    const oversized = [];
    const bins = []; // { used: number, cuts: Array }

    for (const piece of sorted) {
      if (piece.length > usableLength + EPS) {
        oversized.push({
          ...piece,
          usableLength,
          stockLength,
          reason: `Exceeds usable bar length (${usableLength} mm = ${stockLength} - 2×${endTrim} mm trim)`,
        });
        continue;
      }

      // Best-Fit Decreasing: choose existing bar with smallest leftover after placing piece
      let bestBin = null;
      let bestRem = Infinity;

      for (const bin of bins) {
        const needed = (bin.cuts.length > 0 ? kerf : 0) + piece.length;
        const rem = usableLength - (bin.used + needed);
        if (rem >= -EPS && rem < bestRem) {
          bestRem = rem;
          bestBin = bin;
        }
      }

      if (!bestBin) {
        bestBin = { used: 0, cuts: [] };
        bins.push(bestBin);
      }

      const startOffset = bestBin.used + (bestBin.cuts.length > 0 ? kerf : 0);
      bestBin.cuts.push({
        ...piece,
        start: round2(endTrim + startOffset),
        end: round2(endTrim + startOffset + piece.length),
      });
      bestBin.used = round2(startOffset + piece.length);
    }

    const bars = bins.map((bin, idx) => {
      const cutTotal = round2(bin.cuts.reduce((s, c) => s + c.length, 0));
      const rawRem = round2(Math.max(0, usableLength - bin.used));
      const finalKerf = rawRem > kerf + EPS ? kerf : 0;
      const offcut = round2(Math.max(0, rawRem - finalKerf));
      const kerfTotal = round2(Math.max(0, bin.cuts.length - 1) * kerf + finalKerf);
      const wasteLength = round2(Math.max(0, stockLength - cutTotal));
      const yieldPct = stockLength > 0 ? round1((cutTotal / stockLength) * 100) : 0;
      const wastePct = round1(Math.max(0, 100 - yieldPct));

      return {
        barIndex: idx + 1,
        profile,
        profileLabel,
        stockLength,
        endTrim,
        kerf,
        usableLength,
        cuts: bin.cuts,
        cutTotal,
        kerfTotal,
        offcut,
        wasteLength,
        yieldPct,
        wastePct,
      };
    });

    const totalCutMm = round2(bars.reduce((s, b) => s + b.cutTotal, 0));
    const totalStockMm = round2(bars.length * stockLength);
    const totalWasteMm = round2(Math.max(0, totalStockMm - totalCutMm));
    const yieldPct = totalStockMm > 0 ? round1((totalCutMm / totalStockMm) * 100) : 0;
    const wastePct = totalStockMm > 0 ? round1(Math.max(0, 100 - yieldPct)) : 0;

    grandTotalBars += bars.length;
    grandTotalCutMm += totalCutMm;
    grandTotalStockMm += totalStockMm;
    grandOversized += oversized.length;

    groups.push({
      profile,
      profileLabel,
      stockLength,
      kerf,
      endTrim,
      usableLength,
      bars,
      oversized,
      barCount: bars.length,
      pieceCount: sorted.length - oversized.length,
      totalCutMm,
      totalStockMm,
      totalWasteMm,
      yieldPct,
      wastePct,
    });
  }

  const totalYieldPct =
    grandTotalStockMm > 0 ? round1((grandTotalCutMm / grandTotalStockMm) * 100) : 0;

  return {
    kerf,
    endTrim,
    defaultStockLength: defaultStock,
    groups,
    totalBars: grandTotalBars,
    totalCutMm: round2(grandTotalCutMm),
    totalStockMm: round2(grandTotalStockMm),
    totalWasteMm: round2(Math.max(0, grandTotalStockMm - grandTotalCutMm)),
    yieldPct: totalYieldPct,
    wastePct: grandTotalStockMm > 0 ? round1(Math.max(0, 100 - totalYieldPct)) : 0,
    oversizedCount: grandOversized,
  };
}

// --- 2D MaxRects Sheet Nester (Best Short Side Fit + optional 90° rotation) ---

function rectsIntersect(a, b) {
  return (
    a.x < b.x + b.w - EPS &&
    a.x + a.w > b.x + EPS &&
    a.y < b.y + b.h - EPS &&
    a.y + a.h > b.y + EPS
  );
}

function isRectContained(a, b) {
  return (
    a.x >= b.x - EPS &&
    a.y >= b.y - EPS &&
    a.x + a.w <= b.x + b.w + EPS &&
    a.y + a.h <= b.y + b.h + EPS
  );
}

function createMaxRectsBin(sheetWidth, sheetHeight, margin, kerf) {
  const usableW = round2(Math.max(0, sheetWidth - 2 * margin));
  const usableH = round2(Math.max(0, sheetHeight - 2 * margin));
  // Adding kerf to usable space and to every placed item ensures exact kerf spacing
  // between items without wasting kerf beyond the final edge margin.
  return {
    width: sheetWidth,
    height: sheetHeight,
    margin,
    kerf,
    usableW,
    usableH,
    freeRects:
      usableW > EPS && usableH > EPS
        ? [{ x: margin, y: margin, w: usableW + kerf, h: usableH + kerf }]
        : [],
    placements: [],
  };
}

function findBestPlacement(bin, partW, partH, allowRotation) {
  const reqW = partW + bin.kerf;
  const reqH = partH + bin.kerf;
  let best = null;

  const tryOrient = (rw, rh, pw, ph, rotated) => {
    for (const fr of bin.freeRects) {
      if (rw <= fr.w + EPS && rh <= fr.h + EPS) {
        const leftoverH = Math.abs(fr.w - rw);
        const leftoverV = Math.abs(fr.h - rh);
        const shortSide = Math.min(leftoverH, leftoverV);
        const longSide = Math.max(leftoverH, leftoverV);

        if (
          !best ||
          shortSide < best.shortSide - EPS ||
          (Math.abs(shortSide - best.shortSide) <= EPS && longSide < best.longSide - EPS) ||
          (Math.abs(shortSide - best.shortSide) <= EPS &&
            Math.abs(longSide - best.longSide) <= EPS &&
            (fr.y < best.y - EPS || (Math.abs(fr.y - best.y) <= EPS && fr.x < best.x - EPS)))
        ) {
          best = {
            x: round2(fr.x),
            y: round2(fr.y),
            width: round2(pw),
            height: round2(ph),
            allocW: round2(rw),
            allocH: round2(rh),
            rotated,
            shortSide,
            longSide,
          };
        }
      }
    }
  };

  tryOrient(reqW, reqH, partW, partH, false);
  if (allowRotation && Math.abs(partW - partH) > EPS) {
    tryOrient(reqH, reqW, partH, partW, true);
  }
  return best;
}

function commitPlacement(bin, placement, panel) {
  const usedRect = {
    x: placement.x,
    y: placement.y,
    w: placement.allocW,
    h: placement.allocH,
  };

  const nextFree = [];
  for (const fr of bin.freeRects) {
    if (!rectsIntersect(fr, usedRect)) {
      nextFree.push(fr);
      continue;
    }

    // Left split
    if (usedRect.x > fr.x + EPS) {
      nextFree.push({
        x: fr.x,
        y: fr.y,
        w: round2(usedRect.x - fr.x),
        h: fr.h,
      });
    }
    // Right split
    const usedRight = usedRect.x + usedRect.w;
    const frRight = fr.x + fr.w;
    if (usedRight < frRight - EPS) {
      nextFree.push({
        x: round2(usedRight),
        y: fr.y,
        w: round2(frRight - usedRight),
        h: fr.h,
      });
    }
    // Top split
    if (usedRect.y > fr.y + EPS) {
      nextFree.push({
        x: fr.x,
        y: fr.y,
        w: fr.w,
        h: round2(usedRect.y - fr.y),
      });
    }
    // Bottom split
    const usedBottom = usedRect.y + usedRect.h;
    const frBottom = fr.y + fr.h;
    if (usedBottom < frBottom - EPS) {
      nextFree.push({
        x: fr.x,
        y: round2(usedBottom),
        w: fr.w,
        h: round2(frBottom - usedBottom),
      });
    }
  }

  // Prune redundant free rectangles contained within another
  const pruned = [];
  for (let i = 0; i < nextFree.length; i++) {
    const a = nextFree[i];
    if (a.w <= EPS || a.h <= EPS) continue;
    let contained = false;
    for (let j = 0; j < nextFree.length; j++) {
      if (i === j) continue;
      if (isRectContained(a, nextFree[j])) {
        contained = true;
        break;
      }
    }
    if (!contained) pruned.push(a);
  }

  bin.freeRects = pruned;
  bin.placements.push({
    id: panel.id,
    tag: panel.tag,
    label: panel.label,
    frameName: panel.frameName || '',
    mount: panel.mount || 'flush',
    kind: panel.kind || '',
    x: placement.x,
    y: placement.y,
    width: placement.width,
    height: placement.height,
    cutU: panel.cutU,
    cutV: panel.cutV,
    filletMm: Number(panel.filletMm) || 0,
    rotated: placement.rotated,
    screwHoles: Array.isArray(panel.screwHoles) ? panel.screwHoles.map((h) => ({ ...h })) : [],
  });
}

export function getMaterialGroupKey(panel) {
  const matId = panel?.materialId != null ? String(panel.materialId).trim() : '';
  const matCat = panel?.category != null ? String(panel.category).trim() : '';
  const rawName =
    panel?.materialName != null
      ? String(panel.materialName).trim()
      : panel?.material != null
        ? String(panel.material).trim()
        : '';

  const isExplicitUnassigned =
    matId === 'unassigned' ||
    matCat === 'unassigned' ||
    !rawName ||
    /^unassigned/i.test(rawName);

  const rawThick = Number(panel?.thickness);
  const thickness = Number.isFinite(rawThick) && rawThick > 0 ? round2(rawThick) : null;

  if (isExplicitUnassigned) {
    const key = `unassigned|${thickness === null ? 'unassigned' : thickness}`;
    const groupLabel =
      thickness !== null
        ? `Unassigned (Placeholder · ${thickness} mm)`
        : 'Unassigned Material / Thickness';
    return {
      key,
      materialId: 'unassigned',
      material: 'Unassigned',
      thickness,
      isUnassigned: true,
      groupLabel,
    };
  }

  // Strip trailing "(12 mm)" suffix from preset names so custom thickness overrides stay clean
  const baseMaterial = rawName.replace(/\s*\(\s*\d+(?:\.\d+)?\s*mm\s*\)\s*$/i, '').trim() || rawName;
  const colorLabel = panel?.colorLabel ? String(panel.colorLabel).trim() : '';
  const customHex = panel?.customColorHex ? String(panel.customColorHex).trim().toUpperCase() : '';
  const cleanMaterial = colorLabel
    ? `${baseMaterial} (${colorLabel})`
    : customHex
      ? `${baseMaterial} (${customHex})`
      : baseMaterial;
  const key = `${cleanMaterial}${customHex ? `|${customHex}` : ''}|${thickness === null ? 'unassigned' : thickness}`;
  const isUnassigned = thickness === null;
  const groupLabel =
    thickness !== null
      ? `${cleanMaterial} · ${thickness} mm`
      : `${cleanMaterial} · Thickness Unassigned`;

  return {
    key,
    materialId: matId || cleanMaterial,
    material: cleanMaterial,
    thickness,
    isUnassigned,
    groupLabel,
  };
}

/**
 * Group panels by material + thickness and nest each group onto 2D sheets.
 *
 * @param {Array<{
 *   id: string,
 *   tag: string,
 *   label?: string,
 *   frameName?: string,
 *   cutU: number,
 *   cutV: number,
 *   material?: string|null,
 *   thickness?: number|null,
 *   mount?: string,
 *   kind?: string,
 * }>} panels
 * @param {{
 *   defaultSheetWidth?: number,
 *   defaultSheetHeight?: number,
 *   sheetConfigByGroup?: Record<string, { width?: number, height?: number }>,
 *   kerf?: number,
 *   margin?: number,
 *   allowRotation?: boolean,
 * }} options
 */
export function optimize2DSheets(panels, options = {}) {
  const defaultW = clampPositive(options.defaultSheetWidth, DEFAULT_SHEET_WIDTH);
  const defaultH = clampPositive(options.defaultSheetHeight, DEFAULT_SHEET_HEIGHT);
  const kerf = clampNonNeg(options.kerf, 3);
  const margin = clampNonNeg(options.margin, 5);
  const allowRotation = options.allowRotation !== false;
  const sheetConfigByGroup = options.sheetConfigByGroup || {};

  const buckets = new Map();
  for (const panel of panels || []) {
    const cutU = round2(Number(panel.cutU) || 0);
    const cutV = round2(Number(panel.cutV) || 0);
    if (cutU <= 0 || cutV <= 0) continue;

    const meta = getMaterialGroupKey(panel);
    if (!buckets.has(meta.key)) {
      buckets.set(meta.key, { meta, items: [] });
    }
    buckets.get(meta.key).items.push({ ...panel, cutU, cutV });
  }

  // Sort assigned groups alphabetically, placing Unassigned last so it's clearly separated
  const orderedBuckets = [...buckets.values()].sort((a, b) => {
    if (a.meta.isUnassigned !== b.meta.isUnassigned) {
      return a.meta.isUnassigned ? 1 : -1;
    }
    return a.meta.groupLabel.localeCompare(b.meta.groupLabel);
  });

  const groups = [];
  let totalSheets = 0;
  let totalPanels = 0;
  let totalOversized = 0;
  let unassignedGroupCount = 0;

  for (const { meta, items } of orderedBuckets) {
    if (meta.isUnassigned) unassignedGroupCount += 1;

    const cfg = sheetConfigByGroup[meta.key] || {};
    const sheetWidth = clampPositive(cfg.width, defaultW);
    const sheetHeight = clampPositive(cfg.height, defaultH);
    const usableW = round2(Math.max(0, sheetWidth - 2 * margin));
    const usableH = round2(Math.max(0, sheetHeight - 2 * margin));

    const sorted = [...items].sort(
      (a, b) =>
        Math.max(b.cutU, b.cutV) - Math.max(a.cutU, a.cutV) ||
        b.cutU * b.cutV - a.cutU * a.cutV ||
        String(a.tag || '').localeCompare(String(b.tag || ''))
    );

    const bins = [];
    const oversized = [];

    for (const panel of sorted) {
      const fitsNormal = panel.cutU <= usableW + EPS && panel.cutV <= usableH + EPS;
      const fitsRotated =
        allowRotation && panel.cutV <= usableW + EPS && panel.cutU <= usableH + EPS;

      if (!fitsNormal && !fitsRotated) {
        oversized.push({
          ...panel,
          usableW,
          usableH,
          sheetWidth,
          sheetHeight,
          reason: `Panel ${panel.cutU}×${panel.cutV} mm exceeds usable sheet area (${usableW}×${usableH} mm)`,
        });
        continue;
      }

      // Try placing in existing sheets using lowest short-side score
      let chosenBin = null;
      let chosenPlacement = null;

      for (const bin of bins) {
        const candidate = findBestPlacement(bin, panel.cutU, panel.cutV, allowRotation);
        if (
          candidate &&
          (!chosenPlacement ||
            candidate.shortSide < chosenPlacement.shortSide - EPS ||
            (Math.abs(candidate.shortSide - chosenPlacement.shortSide) <= EPS &&
              candidate.longSide < chosenPlacement.longSide - EPS))
        ) {
          chosenBin = bin;
          chosenPlacement = candidate;
        }
      }

      if (!chosenBin) {
        const fresh = createMaxRectsBin(sheetWidth, sheetHeight, margin, kerf);
        const placement = findBestPlacement(fresh, panel.cutU, panel.cutV, allowRotation);
        if (!placement) {
          oversized.push({
            ...panel,
            usableW,
            usableH,
            sheetWidth,
            sheetHeight,
            reason: `Panel ${panel.cutU}×${panel.cutV} mm could not fit on sheet`,
          });
          continue;
        }
        bins.push(fresh);
        commitPlacement(fresh, placement, panel);
      } else {
        commitPlacement(chosenBin, chosenPlacement, panel);
      }
    }

    const sheetAreaMm2 = round2(sheetWidth * sheetHeight);
    const sheets = bins.map((bin, idx) => {
      const usedAreaMm2 = round2(
        bin.placements.reduce((s, pl) => s + pl.width * pl.height, 0)
      );
      const yieldPct = sheetAreaMm2 > 0 ? round1((usedAreaMm2 / sheetAreaMm2) * 100) : 0;
      const wastePct = round1(Math.max(0, 100 - yieldPct));
      return {
        sheetIndex: idx + 1,
        width: sheetWidth,
        height: sheetHeight,
        margin,
        kerf,
        placements: bin.placements,
        usedAreaMm2,
        sheetAreaMm2,
        yieldPct,
        wastePct,
      };
    });

    const totalPanelAreaMm2 = round2(sheets.reduce((s, sh) => s + sh.usedAreaMm2, 0));
    const totalSheetAreaMm2 = round2(sheets.length * sheetAreaMm2);
    const yieldPct =
      totalSheetAreaMm2 > 0 ? round1((totalPanelAreaMm2 / totalSheetAreaMm2) * 100) : 0;
    const wastePct = totalSheetAreaMm2 > 0 ? round1(Math.max(0, 100 - yieldPct)) : 0;

    totalSheets += sheets.length;
    totalPanels += sorted.length - oversized.length;
    totalOversized += oversized.length;

    groups.push({
      groupKey: meta.key,
      material: meta.material,
      thickness: meta.thickness,
      groupLabel: meta.groupLabel,
      isUnassigned: meta.isUnassigned,
      sheetWidth,
      sheetHeight,
      kerf,
      margin,
      allowRotation,
      sheets,
      oversized,
      sheetCount: sheets.length,
      panelCount: sorted.length - oversized.length,
      totalPanelAreaMm2,
      totalSheetAreaMm2,
      yieldPct,
      wastePct,
    });
  }

  return {
    defaultSheetWidth: defaultW,
    defaultSheetHeight: defaultH,
    kerf,
    margin,
    allowRotation,
    groups,
    totalSheets,
    totalPanels,
    oversizedCount: totalOversized,
    unassignedGroupCount,
  };
}

// --- True-scale Laser-Ready SVG & Inline UI Preview SVG ---

// Panel / Sheet preview shades = YELLOW tone family
const MOUNT_PREVIEW_STYLE = {
  slot: { fill: 'rgba(217, 119, 6, 0.22)', stroke: '#111111' },
  flush: { fill: 'rgba(234, 179, 8, 0.28)', stroke: '#111111' },
  overlay: { fill: 'rgba(202, 138, 4, 0.36)', stroke: '#111111' },
};

/**
 * Map a placement's local screw holes [0..cutU, 0..cutV] into sheet coordinates,
 * accurately preserving 90° rotation when the nester rotated the panel.
 */
function mapPlacementHoles(pl) {
  if (!Array.isArray(pl?.screwHoles) || pl.screwHoles.length === 0) return [];
  return pl.screwHoles.map((h) => {
    const cx = pl.rotated ? round2(pl.x + h.v) : round2(pl.x + h.u);
    const cy = pl.rotated ? round2(pl.y + (pl.cutU - h.u)) : round2(pl.y + h.v);
    return {
      cx,
      cy,
      r: round2((Number(h.diameter) || 5.5) / 2),
      diameter: Number(h.diameter) || 5.5,
      thread: h.thread || 'M5',
      sourceJoint: h.sourceJoint || '',
    };
  });
}

/**
 * Render one nested sheet as an SVG string.
 * - mode === 'laser': true-scale millimeter SVG (`width="600mm" height="900mm"`),
 *   0.1mm red (#ff0000) vector cut paths (inner screw holes cut first, then outer perimeters),
 *   blue (#0000ff) engrave labels.
 * - mode === 'preview': responsive light-theme inline SVG for the BOM UI.
 */
export function buildSheetSVG(
  sheet,
  groupMeta = {},
  { mode = 'laser', includeScrewHoles = true } = {}
) {
  const W = sheet.width;
  const H = sheet.height;
  const isLaser = mode === 'laser';
  const margin = sheet.margin ?? 5;

  const headerAttrs = isLaser
    ? `xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}"`
    : `xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" class="bom-sheet-svg" preserveAspectRatio="xMidYMid meet"`;

  const lines = [`<svg ${headerAttrs}>`];

  if (isLaser) {
    const holeSuffix = includeScrewHoles ? ', with screw holes' : '';
    const title = `${groupMeta.groupLabel || 'Sheet'} — Sheet ${sheet.sheetIndex} (${W}x${H} mm, kerf ${sheet.kerf} mm${holeSuffix})`;
    lines.push(`  <title>${escapeXml(title)}</title>`);
    lines.push(`  <g id="sheet-boundary" fill="none">`);
    lines.push(
      `    <rect x="0" y="0" width="${W}" height="${H}" stroke="#94a3b8" stroke-width="0.25" stroke-dasharray="4 3" />`
    );
    lines.push(`  </g>`);

    // Laser best practice: cut internal screw holes FIRST before outer perimeter rectangles
    if (includeScrewHoles) {
      const holeLines = [];
      for (const pl of sheet.placements) {
        for (const h of mapPlacementHoles(pl)) {
          holeLines.push(
            `    <circle cx="${h.cx}" cy="${h.cy}" r="${h.r}" data-panel="${escapeXml(pl.tag)}" data-thread="${escapeXml(h.thread)}" data-dia="${h.diameter}" />`
          );
        }
      }
      if (holeLines.length > 0) {
        lines.push(`  <g id="cut-screw-holes" fill="none" stroke="#ff0000" stroke-width="0.1">`);
        lines.push(...holeLines);
        lines.push(`  </g>`);
      }
    }

    lines.push(`  <g id="cut-paths" fill="none" stroke="#ff0000" stroke-width="0.1">`);
    for (const pl of sheet.placements) {
      const rAttr = pl.filletMm > 0 ? ` rx="${pl.filletMm}" ry="${pl.filletMm}"` : '';
      lines.push(
        `    <rect id="${escapeXml(pl.tag)}" x="${pl.x}" y="${pl.y}" width="${pl.width}" height="${pl.height}"${rAttr} />`
      );
    }
    lines.push(`  </g>`);

    lines.push(
      `  <g id="engrave-labels" fill="#0000ff" font-family="Helvetica Neue, Helvetica, sans-serif" text-anchor="middle" dominant-baseline="central">`
    );
    for (const pl of sheet.placements) {
      const cx = round2(pl.x + pl.width / 2);
      const cy = round2(pl.y + pl.height / 2);
      const minDim = Math.min(pl.width, pl.height);
      const maxFontByWidth = (pl.width * 0.85) / Math.max(5, String(pl.tag).length + 2);
      const fontSize = round2(Math.max(4, Math.min(14, minDim * 0.16, maxFontByWidth)));
      const subFont = round2(Math.max(3.2, fontSize * 0.72));
      const dimText = `${pl.cutU}x${pl.cutV}${pl.rotated ? ' R90' : ''}`;
      lines.push(
        `    <text x="${cx}" y="${round2(cy - subFont * 0.75)}" font-size="${fontSize}">${escapeXml(pl.tag)}${pl.label ? ` (${escapeXml(pl.label)})` : ''}</text>`
      );
      if (minDim >= 24) {
        lines.push(
          `    <text x="${cx}" y="${round2(cy + fontSize * 0.65)}" font-size="${subFont}">${escapeXml(dimText)}</text>`
        );
      }
    }
    lines.push(`  </g>`);
  } else {
    // Light Swiss drafting inline UI preview
    lines.push(
      `  <rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff" stroke="#111111" stroke-width="2" />`
    );
    if (margin > 0) {
      lines.push(
        `  <rect x="${margin}" y="${margin}" width="${round2(W - 2 * margin)}" height="${round2(H - 2 * margin)}" fill="none" stroke="#d6d4cc" stroke-width="1.5" stroke-dasharray="6 4" />`
      );
    }
    for (const pl of sheet.placements) {
      const st = MOUNT_PREVIEW_STYLE[pl.mount] || MOUNT_PREVIEW_STYLE.flush;
      const cx = round2(pl.x + pl.width / 2);
      const cy = round2(pl.y + pl.height / 2);
      const minDim = Math.min(pl.width, pl.height);
      const fontSize = round2(Math.max(9, Math.min(22, minDim * 0.16, pl.width * 0.14)));
      const subFont = round2(Math.max(7.5, fontSize * 0.72));
      const rotBadge = pl.rotated ? ' ↻' : '';

      const rAttr = pl.filletMm > 0 ? ` rx="${pl.filletMm}" ry="${pl.filletMm}"` : '';
      lines.push(
        `  <rect x="${pl.x}" y="${pl.y}" width="${pl.width}" height="${pl.height}"${rAttr} fill="${st.fill}" stroke="${st.stroke}" stroke-width="2" />`
      );
      if (includeScrewHoles) {
        for (const h of mapPlacementHoles(pl)) {
          const visR = Math.max(h.r, 3.2);
          lines.push(
            `  <circle cx="${h.cx}" cy="${h.cy}" r="${visR}" fill="#ffffff" stroke="#dc2626" stroke-width="1.6"><title>${escapeXml(pl.tag)} · Ø${h.diameter} mm (${h.thread})</title></circle>`
          );
        }
      }
      lines.push(
        `  <text x="${cx}" y="${round2(cy - subFont * 0.65)}" fill="#111111" font-family="Helvetica Neue, Helvetica, sans-serif" font-weight="700" font-size="${fontSize}" text-anchor="middle" dominant-baseline="central">${escapeXml(pl.tag)}${rotBadge}</text>`
      );
      if (minDim >= 36 && pl.width >= 60) {
        lines.push(
          `  <text x="${cx}" y="${round2(cy + fontSize * 0.65)}" fill="#4a4945" font-family="ui-monospace, Consolas, monospace" font-size="${subFont}" text-anchor="middle" dominant-baseline="central">${pl.cutU}×${pl.cutV}</text>`
        );
      }
    }
  }

  lines.push(`</svg>`);
  return lines.join('\n');
}

/**
 * Export all sheets in a material/thickness group stacked vertically in a single
 * true-scale millimeter laser-ready SVG document.
 */
export function buildGroupLaserSVG(group, { sheetGap = 20, includeScrewHoles = true } = {}) {
  if (!group?.sheets?.length) return '';
  if (group.sheets.length === 1) {
    return buildSheetSVG(group.sheets[0], group, { mode: 'laser', includeScrewHoles });
  }

  const W = group.sheetWidth;
  const H = group.sheetHeight;
  const totalH = round2(group.sheets.length * H + (group.sheets.length - 1) * sheetGap);

  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${totalH}mm" viewBox="0 0 ${W} ${totalH}">`,
    `  <title>${escapeXml(group.groupLabel)} — ${group.sheets.length} sheets (${W}x${H} mm${includeScrewHoles ? ', with screw holes' : ''})</title>`,
  ];

  group.sheets.forEach((sheet, idx) => {
    const yOff = round2(idx * (H + sheetGap));
    lines.push(`  <g id="sheet-${sheet.sheetIndex}" transform="translate(0, ${yOff})">`);
    lines.push(
      `    <rect x="0" y="0" width="${W}" height="${H}" fill="none" stroke="#94a3b8" stroke-width="0.25" stroke-dasharray="4 3" />`
    );
    if (includeScrewHoles) {
      const holeLines = [];
      for (const pl of sheet.placements) {
        for (const h of mapPlacementHoles(pl)) {
          holeLines.push(
            `      <circle cx="${h.cx}" cy="${h.cy}" r="${h.r}" data-panel="${escapeXml(pl.tag)}" data-thread="${escapeXml(h.thread)}" data-dia="${h.diameter}" />`
          );
        }
      }
      if (holeLines.length > 0) {
        lines.push(`    <g id="cut-screw-holes-${sheet.sheetIndex}" fill="none" stroke="#ff0000" stroke-width="0.1">`);
        lines.push(...holeLines);
        lines.push(`    </g>`);
      }
    }
    lines.push(`    <g fill="none" stroke="#ff0000" stroke-width="0.1">`);
    for (const pl of sheet.placements) {
      const rAttr = pl.filletMm > 0 ? ` rx="${pl.filletMm}" ry="${pl.filletMm}"` : '';
      lines.push(
        `      <rect id="${escapeXml(pl.tag)}" x="${pl.x}" y="${pl.y}" width="${pl.width}" height="${pl.height}"${rAttr} />`
      );
    }
    lines.push(`    </g>`);
    lines.push(
      `    <g fill="#0000ff" font-family="Helvetica Neue, Helvetica, sans-serif" text-anchor="middle" dominant-baseline="central">`
    );
    for (const pl of sheet.placements) {
      const cx = round2(pl.x + pl.width / 2);
      const cy = round2(pl.y + pl.height / 2);
      const minDim = Math.min(pl.width, pl.height);
      const maxFontByWidth = (pl.width * 0.85) / Math.max(5, String(pl.tag).length + 2);
      const fontSize = round2(Math.max(4, Math.min(14, minDim * 0.16, maxFontByWidth)));
      const subFont = round2(Math.max(3.2, fontSize * 0.72));
      const dimText = `${pl.cutU}x${pl.cutV}${pl.rotated ? ' R90' : ''}`;
      lines.push(
        `      <text x="${cx}" y="${round2(cy - subFont * 0.75)}" font-size="${fontSize}">${escapeXml(pl.tag)}${pl.label ? ` (${escapeXml(pl.label)})` : ''}</text>`
      );
      if (minDim >= 24) {
        lines.push(
          `      <text x="${cx}" y="${round2(cy + fontSize * 0.65)}" font-size="${subFont}">${escapeXml(dimText)}</text>`
        );
      }
    }
    lines.push(`    </g>`);
    lines.push(`  </g>`);
  });

  lines.push(`</svg>`);
  return lines.join('\n');
}
