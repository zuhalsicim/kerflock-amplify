import type { ParsedCadPart } from './cadParser'

export interface MaterialSpec {
  id: string
  label: string
  alloy: string
  thicknessMm: number
  densityGcm3: number
  sheetPriceUsd: number // Standard 2500 x 1250 mm sheet
  feedRateMmPerMin: number
  pierceDwellSec: number
  assistGas: 'N2 High-Pressure' | 'O2 Exothermic'
}

export const MATERIALS: MaterialSpec[] = [
  {
    id: 'al5052_3mm',
    label: '5052-H32 Aluminum • 3.0 mm',
    alloy: 'AL 5052-H32',
    thicknessMm: 3.0,
    densityGcm3: 2.68,
    sheetPriceUsd: 118.0,
    feedRateMmPerMin: 5800,
    pierceDwellSec: 0.45,
    assistGas: 'N2 High-Pressure',
  },
  {
    id: 'ss304_3mm',
    label: '304 Stainless Steel • 3.0 mm',
    alloy: 'SS 304 2B',
    thicknessMm: 3.0,
    densityGcm3: 7.93,
    sheetPriceUsd: 214.0,
    feedRateMmPerMin: 3900,
    pierceDwellSec: 0.75,
    assistGas: 'N2 High-Pressure',
  },
  {
    id: 'ss304_1_5mm',
    label: '304 Stainless Steel • 1.5 mm',
    alloy: 'SS 304 2B',
    thicknessMm: 1.5,
    densityGcm3: 7.93,
    sheetPriceUsd: 112.0,
    feedRateMmPerMin: 8200,
    pierceDwellSec: 0.28,
    assistGas: 'N2 High-Pressure',
  },
  {
    id: 's235_4mm',
    label: 'S235JR Structural Steel • 4.0 mm',
    alloy: 'S235JR / A36',
    thicknessMm: 4.0,
    densityGcm3: 7.85,
    sheetPriceUsd: 96.0,
    feedRateMmPerMin: 3400,
    pierceDwellSec: 0.85,
    assistGas: 'O2 Exothermic',
  },
  {
    id: 'cu110_2mm',
    label: 'C110 Electrolytic Copper • 2.0 mm',
    alloy: 'CU-ETP C110',
    thicknessMm: 2.0,
    densityGcm3: 8.96,
    sheetPriceUsd: 345.0,
    feedRateMmPerMin: 3100,
    pierceDwellSec: 0.92,
    assistGas: 'N2 High-Pressure',
  },
]

export interface ShopConfig {
  shopName: string
  sheetWidthMm: number
  sheetHeightMm: number
  kerfPlusBridgeMm: number
  laserHourlyRateUsd: number
  setupFeeUsd: number
  targetMarkupPct: number
  minGrossMarginFloorPct: number
  rushLeadTime: boolean
}

export const DEFAULT_SHOP_CONFIG: ShopConfig = {
  shopName: 'Marburg Precision Laser & Sheet Metal',
  sheetWidthMm: 2500,
  sheetHeightMm: 1250,
  kerfPlusBridgeMm: 3.0,
  laserHourlyRateUsd: 125,
  setupFeeUsd: 38,
  targetMarkupPct: 28,
  minGrossMarginFloorPct: 34,
  rushLeadTime: false,
}

export interface NestedPlacement {
  index: number
  sheetIndex: number
  xMm: number
  yMm: number
  wMm: number
  hMm: number
  rotated: boolean
}

export interface NestingResult {
  placements: NestedPlacement[]
  sheetsUsed: number
  partsPerFullSheet: number
  rotated90: boolean
  trueSheetUtilizationPct: number
  consumedSheetFraction: number
  remnantCreditFraction: number
}

export interface DfmFinding {
  id: string
  severity: 'CRITICAL' | 'WARNING' | 'PASS'
  title: string
  detail: string
}

export interface QuoteBreakdown {
  quantity: number
  nesting: NestingResult
  cutSecondsPerPart: number
  totalMachineMinutes: number
  materialCostTotalUsd: number
  machineCostTotalUsd: number
  setupCostUsd: number
  rawCostTotalUsd: number
  rawCostUnitUsd: number
  naiveUnitPriceUsd: number
  finalUnitPriceUsd: number
  finalTotalPriceUsd: number
  achievedGrossMarginPct: number
  marginFloorTriggered: boolean
  rescuedMarginUsd: number
  partMassKg: number
}

/**
 * Deterministic 2D guillotine grid/shelf stock-sheet nester comparing 0 deg vs 90 deg
 * orientations + mixed remainder packing strip along the trailing sheet margin.
 */
export function nestPartOnSheets(
  part: ParsedCadPart,
  quantity: number,
  shop: ShopConfig
): NestingResult {
  const edgeMargin = 10
  const usableW = Math.max(10, shop.sheetWidthMm - 2 * edgeMargin)
  const usableH = Math.max(10, shop.sheetHeightMm - 2 * edgeMargin)
  const gap = Math.max(0.5, shop.kerfPlusBridgeMm)

  const evalOrientation = (rot: boolean) => {
    const pw = rot ? part.heightMm : part.widthMm
    const ph = rot ? part.widthMm : part.heightMm
    if (pw > usableW || ph > usableH) return { total: 0, cols: 0, rows: 0, pw, ph, remCols: 0, remRows: 0 }
    const cols = Math.floor((usableW + gap) / (pw + gap))
    const rows = Math.floor((usableH + gap) / (ph + gap))
    // Check right-hand guillotine remainder strip for rotated bonus parts
    const usedW = cols * pw + Math.max(0, cols - 1) * gap
    const remW = usableW - usedW - gap
    const remCols = remW >= ph ? Math.floor((remW + gap) / (ph + gap)) : 0
    const remRows = remCols > 0 ? Math.floor((usableH + gap) / (pw + gap)) : 0
    return { total: cols * rows + remCols * remRows, cols, rows, pw, ph, remCols, remRows }
  }

  const opt0 = evalOrientation(false)
  const opt90 = evalOrientation(true)
  const bestRot = opt90.total > opt0.total
  const best = bestRot ? opt90 : opt0

  if (best.total === 0) {
    return {
      placements: [],
      sheetsUsed: 0,
      partsPerFullSheet: 0,
      rotated90: false,
      trueSheetUtilizationPct: 0,
      consumedSheetFraction: 0,
      remnantCreditFraction: 0,
    }
  }

  const placements: NestedPlacement[] = []
  let placed = 0
  let sheetIdx = 0

  while (placed < quantity) {
    // Primary grid
    for (let r = 0; r < best.rows && placed < quantity; r++) {
      for (let c = 0; c < best.cols && placed < quantity; c++) {
        placements.push({
          index: placed,
          sheetIndex: sheetIdx,
          xMm: Number((edgeMargin + c * (best.pw + gap)).toFixed(2)),
          yMm: Number((edgeMargin + r * (best.ph + gap)).toFixed(2)),
          wMm: best.pw,
          hMm: best.ph,
          rotated: bestRot,
        })
        placed++
      }
    }
    // Trailing guillotine rotated strip
    const startX = edgeMargin + best.cols * (best.pw + gap)
    for (let r = 0; r < best.remRows && placed < quantity; r++) {
      for (let c = 0; c < best.remCols && placed < quantity; c++) {
        placements.push({
          index: placed,
          sheetIndex: sheetIdx,
          xMm: Number((startX + c * (best.ph + gap)).toFixed(2)),
          yMm: Number((edgeMargin + r * (best.pw + gap)).toFixed(2)),
          wMm: best.ph,
          hMm: best.pw,
          rotated: !bestRot,
        })
        placed++
      }
    }
    sheetIdx++
  }

  // Compute consumed rectangular guillotine footprint on the final partial sheet
  const lastSheetParts = placements.filter((p) => p.sheetIndex === sheetIdx - 1)
  let maxRight = 0
  let maxBottom = 0
  for (const p of lastSheetParts) {
    if (p.xMm + p.wMm > maxRight) maxRight = p.xMm + p.wMm
    if (p.yMm + p.hMm > maxBottom) maxBottom = p.yMm + p.hMm
  }
  const sheetArea = shop.sheetWidthMm * shop.sheetHeightMm
  const lastGuillotineFraction = Math.min(
    1,
    Math.max(0.12, ((maxRight + edgeMargin) * (maxBottom + edgeMargin)) / sheetArea)
  )
  // Reusable rectangular offcut credit applies when >30% of the final sheet remains clean rectangular stock
  const remnantCredit = lastGuillotineFraction < 0.7 ? (1 - lastGuillotineFraction) * 0.85 : 0
  const consumedSheets = (sheetIdx - 1) + (1 - remnantCredit)

  const totalNetPartArea = quantity * part.netAreaMm2
  const trueUtilPct = Number(
    Math.min(98, (totalNetPartArea / (consumedSheets * sheetArea)) * 100).toFixed(1)
  )

  return {
    placements,
    sheetsUsed: sheetIdx,
    partsPerFullSheet: best.total,
    rotated90: bestRot,
    trueSheetUtilizationPct: trueUtilPct,
    consumedSheetFraction: Number(consumedSheets.toFixed(3)),
    remnantCreditFraction: Number(remnantCredit.toFixed(3)),
  }
}

export function runDfmChecks(
  part: ParsedCadPart,
  material: MaterialSpec,
  shop: ShopConfig
): DfmFinding[] {
  const findings: DfmFinding[] = []
  const usableW = shop.sheetWidthMm - 20
  const usableH = shop.sheetHeightMm - 20

  const fitsBed =
    (part.widthMm <= usableW && part.heightMm <= usableH) ||
    (part.heightMm <= usableW && part.widthMm <= usableH)

  if (!fitsBed) {
    findings.push({
      id: 'bed_overflow',
      severity: 'CRITICAL',
      title: 'Part Exceeds Stock Sheet Bed Envelope',
      detail: `Part footprint (${part.widthMm} × ${part.heightMm} mm) exceeds usable ${usableW} × ${usableH} mm laser table.`,
    })
  }

  if (
    part.smallestHoleDiameterMm !== null &&
    part.smallestHoleDiameterMm < material.thicknessMm * 1.0
  ) {
    findings.push({
      id: 'pierce_blowback',
      severity: 'CRITICAL',
      title: 'Laser Pierce Blowback Hazard (Hole Ø < 1.0× Thickness)',
      detail: `Smallest cutout Ø${part.smallestHoleDiameterMm} mm is smaller than ${material.thicknessMm.toFixed(1)} mm ${material.alloy} thickness. Recommend switching holes < Ø${material.thicknessMm.toFixed(1)} mm to laser etch-centers + secondary drill tap.`,
    })
  }

  if (part.minClearanceMm < material.thicknessMm * 1.5) {
    findings.push({
      id: 'narrow_web',
      severity: 'WARNING',
      title: 'Narrow Inter-Cutout Web (< 1.5× Thickness)',
      detail: `Minimum bridge web (${part.minClearanceMm} mm) is below ${(material.thicknessMm * 1.5).toFixed(1)} mm recommended for ${material.alloy}; adds micro-tab & pulsed cool-down dwell.`,
    })
  }

  if (part.sharpCornerCount > 0) {
    findings.push({
      id: 'acute_corners',
      severity: 'WARNING',
      title: `${part.sharpCornerCount} Acute Thermal Corners (< 50°)`,
      detail: `Laser head decelerates at ${part.sharpCornerCount} acute vertices; quote automatically adds +0.35s/corner duty-cycle ramp to prevent dross.`,
    })
  }

  if (findings.length === 0) {
    findings.push({
      id: 'dfm_clean',
      severity: 'PASS',
      title: 'All Fiber-Laser DFM Rules Passed',
      detail: `${part.pierceCount} closed contours verified for ${material.thicknessMm.toFixed(1)} mm ${material.alloy} (${material.assistGas}).`,
    })
  }

  return findings
}

export function computeQuoteForQuantity(
  part: ParsedCadPart,
  material: MaterialSpec,
  shop: ShopConfig,
  quantity: number
): QuoteBreakdown {
  const nesting = nestPartOnSheets(part, quantity, shop)
  if (nesting.sheetsUsed === 0) {
    throw new Error('Part exceeds sheet dimensions and cannot be nested.')
  }

  const cutSec = (part.totalCutLengthMm / material.feedRateMmPerMin) * 60
  const pierceSec = part.pierceCount * material.pierceDwellSec
  const cornerPenaltySec = part.sharpCornerCount * 0.35
  const webPenaltySec = part.minClearanceMm < material.thicknessMm * 1.5 ? 1.8 : 0
  const cutSecondsPerPart = Number(
    (cutSec + pierceSec + cornerPenaltySec + webPenaltySec).toFixed(2)
  )

  // Sheet load/unload handling (1.5 min per physical sheet) + total laser beam runtime
  const totalMachineMinutes = Number(
    ((cutSecondsPerPart * quantity) / 60 + nesting.sheetsUsed * 1.5).toFixed(2)
  )

  const materialCostTotalUsd = Number(
    (nesting.consumedSheetFraction * material.sheetPriceUsd).toFixed(2)
  )
  const machineCostTotalUsd = Number(
    ((totalMachineMinutes / 60) * shop.laserHourlyRateUsd).toFixed(2)
  )
  const setupCostUsd = shop.setupFeeUsd

  const rawCostTotalUsd = Number(
    (materialCostTotalUsd + machineCostTotalUsd + setupCostUsd).toFixed(2)
  )
  const rawCostUnitUsd = rawCostTotalUsd / quantity

  // Compare naive cost-plus markup vs. hard gross-margin floor: Margin = (P - C) / P >= floor
  const rushFactor = shop.rushLeadTime ? 1.32 : 1.0
  const naiveUnit = rawCostUnitUsd * (1 + shop.targetMarkupPct / 100) * rushFactor
  const clampedFloor = Math.min(0.85, Math.max(0.05, shop.minGrossMarginFloorPct / 100))
  const floorProtectedUnit = (rawCostUnitUsd / (1 - clampedFloor)) * rushFactor

  const marginFloorTriggered = floorProtectedUnit > naiveUnit + 0.005
  const finalUnitPriceUsd = Number(Math.max(naiveUnit, floorProtectedUnit).toFixed(2))
  const finalTotalPriceUsd = Number((finalUnitPriceUsd * quantity).toFixed(2))
  const rescuedMarginUsd = marginFloorTriggered
    ? Number(((finalUnitPriceUsd - naiveUnit) * quantity).toFixed(2))
    : 0

  const achievedGrossMarginPct = Number(
    (((finalTotalPriceUsd - rawCostTotalUsd) / finalTotalPriceUsd) * 100).toFixed(1)
  )

  const partVolumeCm3 = (part.netAreaMm2 * material.thicknessMm) / 1000
  const partMassKg = Number(((partVolumeCm3 * material.densityGcm3) / 1000).toFixed(3))

  return {
    quantity,
    nesting,
    cutSecondsPerPart,
    totalMachineMinutes,
    materialCostTotalUsd,
    machineCostTotalUsd,
    setupCostUsd,
    rawCostTotalUsd,
    rawCostUnitUsd: Number(rawCostUnitUsd.toFixed(2)),
    naiveUnitPriceUsd: Number(naiveUnit.toFixed(2)),
    finalUnitPriceUsd,
    finalTotalPriceUsd,
    achievedGrossMarginPct,
    marginFloorTriggered,
    rescuedMarginUsd,
    partMassKg,
  }
}
