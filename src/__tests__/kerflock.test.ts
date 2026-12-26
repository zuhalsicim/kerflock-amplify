import { describe, expect, it } from 'vitest'
import { parseAnyCadFile, parseDxfText, parseStlText, parseSvgText } from '../engine/cadParser'
import {
  computeQuoteForQuantity,
  DEFAULT_SHOP_CONFIG,
  MATERIALS,
  nestPartOnSheets,
  runDfmChecks,
} from '../engine/nestingAndPricing'
import { SAMPLE_PARTS } from '../engine/sampleParts'

describe('KerfLock CAD Geometry, 2D Sheet Nesting, DFM & Margin-Floor Engine', () => {
  it('parses DIN35 DXF bracket outer loop, 13 interior holes (14 pierces), and acute V-notch', () => {
    const preset = SAMPLE_PARTS.find((p) => p.id === 'din_bracket')!
    const part = parseDxfText(preset.filename, preset.content)
    expect(part.format).toBe('DXF')
    expect(part.widthMm).toBeCloseTo(180, 1)
    expect(part.heightMm).toBeCloseTo(120, 1)
    expect(part.pierceCount).toBe(14)
    expect(part.sharpCornerCount).toBeGreaterThanOrEqual(1)
    expect(part.netAreaMm2).toBeLessThan(part.outerAreaMm2)
  })

  it('flags CRITICAL laser pierce blowback when micro-holes are smaller than sheet thickness', () => {
    const busbar = SAMPLE_PARTS.find((p) => p.id === 'busbar_copper')!
    const part = parseAnyCadFile(busbar.filename, busbar.content)
    expect(part.smallestHoleDiameterMm).toBeCloseTo(1.8, 1)

    const ss3mm = MATERIALS.find((m) => m.id === 'ss304_3mm')!
    const findings3mm = runDfmChecks(part, ss3mm, DEFAULT_SHOP_CONFIG)
    expect(findings3mm.some((f) => f.id === 'pierce_blowback' && f.severity === 'CRITICAL')).toBe(true)

    const ss15mm = MATERIALS.find((m) => m.id === 'ss304_1_5mm')!
    const findings15mm = runDfmChecks(part, ss15mm, DEFAULT_SHOP_CONFIG)
    expect(findings15mm.some((f) => f.id === 'pierce_blowback')).toBe(false)
  })

  it('parses SVG 6U rack panel and ASCII STL 3D flange mesh accurately', () => {
    const svgPreset = SAMPLE_PARTS.find((p) => p.id === 'rack_panel_svg')!
    const svgPart = parseSvgText(svgPreset.filename, svgPreset.content)
    expect(svgPart.widthMm).toBeCloseTo(482.6, 1)
    expect(svgPart.pierceCount).toBe(21)

    const stlPreset = SAMPLE_PARTS.find((p) => p.id === 'nema23_stl')!
    const stlPart = parseStlText(stlPreset.filename, stlPreset.content)
    expect(stlPart.widthMm).toBeCloseTo(110, 1)
    expect(stlPart.detectedThicknessMm).toBeCloseTo(3.0, 1)
    expect(stlPart.pierceCount).toBe(2)
  })

  it('nests parts within stock sheet boundaries without overlapping placements', () => {
    const preset = SAMPLE_PARTS[0]
    const part = parseDxfText(preset.filename, preset.content)
    const nest = nestPartOnSheets(part, 45, DEFAULT_SHOP_CONFIG)
    expect(nest.placements.length).toBe(45)
    expect(nest.sheetsUsed).toBeGreaterThanOrEqual(1)

    const sheet0 = nest.placements.filter((p) => p.sheetIndex === 0)
    for (let i = 0; i < sheet0.length; i++) {
      const a = sheet0[i]
      expect(a.xMm + a.wMm).toBeLessThanOrEqual(DEFAULT_SHOP_CONFIG.sheetWidthMm)
      expect(a.yMm + a.hMm).toBeLessThanOrEqual(DEFAULT_SHOP_CONFIG.sheetHeightMm)
      for (let j = i + 1; j < sheet0.length; j++) {
        const b = sheet0[j]
        const separated =
          a.xMm + a.wMm <= b.xMm + 0.01 ||
          b.xMm + b.wMm <= a.xMm + 0.01 ||
          a.yMm + a.hMm <= b.yMm + 0.01 ||
          b.yMm + b.hMm <= a.yMm + 0.01
        expect(separated).toBe(true)
      }
    }
  })

  it('enforces hard gross-margin floor above naive cost-plus markup', () => {
    const part = parseDxfText(SAMPLE_PARTS[0].filename, SAMPLE_PARTS[0].content)
    const mat = MATERIALS[0]
    const quote = computeQuoteForQuantity(
      part,
      mat,
      { ...DEFAULT_SHOP_CONFIG, targetMarkupPct: 20, minGrossMarginFloorPct: 38 },
      25
    )
    expect(quote.marginFloorTriggered).toBe(true)
    expect(quote.achievedGrossMarginPct).toBeGreaterThanOrEqual(37.9)
    expect(quote.finalUnitPriceUsd).toBeGreaterThan(quote.naiveUnitPriceUsd)
  })
})
