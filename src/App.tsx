import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  isCloudBackendConfigured,
  listSavedQuotes,
  saveQuoteSnapshot,
  type SavedQuoteRecord,
} from './amplifyBackend'
import { parseAnyCadFile, type ParsedCadPart } from './engine/cadParser'
import {
  computeQuoteForQuantity,
  DEFAULT_SHOP_CONFIG,
  MATERIALS,
  runDfmChecks,
  type ShopConfig,
} from './engine/nestingAndPricing'
import { SAMPLE_PARTS } from './engine/sampleParts'

const QTY_TIERS = [1, 10, 25, 50, 100]

export function App() {
  const [activeSampleId, setActiveSampleId] = useState<string>(SAMPLE_PARTS[0].id)
  const [cadFilename, setCadFilename] = useState<string>(SAMPLE_PARTS[0].filename)
  const [cadContent, setCadContent] = useState<string>(SAMPLE_PARTS[0].content)
  const [materialId, setMaterialId] = useState<string>(SAMPLE_PARTS[0].recommendedMaterialId)
  const [quantity, setQuantity] = useState<number>(SAMPLE_PARTS[0].defaultQty)
  const [shop, setShop] = useState<ShopConfig>(DEFAULT_SHOP_CONFIG)
  const [parseError, setParseError] = useState<string | null>(null)
  const [savedQuotes, setSavedQuotes] = useState<SavedQuoteRecord[]>([])
  const [statusToast, setStatusToast] = useState<string>('')

  const partCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const nestCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // Hydrate shared deep-link quote parameters (#quote=...) & saved ledger on mount
  useEffect(() => {
    listSavedQuotes().then(setSavedQuotes)
    if (window.location.hash.startsWith('#quote=')) {
      try {
        const decoded = JSON.parse(
          decodeURIComponent(window.location.hash.slice('#quote='.length))
        )
        if (decoded.sampleId) {
          const found = SAMPLE_PARTS.find((s) => s.id === decoded.sampleId)
          if (found) {
            setActiveSampleId(found.id)
            setCadFilename(found.filename)
            setCadContent(found.content)
          }
        }
        if (decoded.materialId) setMaterialId(decoded.materialId)
        if (decoded.qty) setQuantity(Number(decoded.qty))
        if (decoded.floor) {
          setShop((prev) => ({ ...prev, minGrossMarginFloorPct: Number(decoded.floor) }))
        }
      } catch {
        // ignore malformed deep link
      }
    }
  }, [])

  const parsedPart: ParsedCadPart | null = useMemo(() => {
    try {
      setParseError(null)
      return parseAnyCadFile(cadFilename, cadContent)
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Failed to parse CAD file.')
      return null
    }
  }, [cadFilename, cadContent])

  const material = useMemo(
    () => MATERIALS.find((m) => m.id === materialId) ?? MATERIALS[0],
    [materialId]
  )

  const dfmFindings = useMemo(
    () => (parsedPart ? runDfmChecks(parsedPart, material, shop) : []),
    [parsedPart, material, shop]
  )

  const quote = useMemo(() => {
    if (!parsedPart) return null
    try {
      return computeQuoteForQuantity(parsedPart, material, shop, Math.max(1, quantity))
    } catch {
      return null
    }
  }, [parsedPart, material, shop, quantity])

  const tierQuotes = useMemo(() => {
    if (!parsedPart) return []
    return QTY_TIERS.map((q) => {
      try {
        return computeQuoteForQuantity(parsedPart, material, shop, q)
      } catch {
        return null
      }
    }).filter((x): x is NonNullable<typeof x> => x !== null)
  }, [parsedPart, material, shop])

  // Draw Part Blueprint + Numbered Laser Pierce Sequence & Blowback Hazard Rings
  useEffect(() => {
    const canvas = partCanvasRef.current
    if (!canvas || !parsedPart) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const w = canvas.width
    const h = canvas.height
    ctx.fillStyle = '#04080d'
    ctx.fillRect(0, 0, w, h)

    // Blueprint millimeter grid
    ctx.strokeStyle = 'rgba(56, 217, 245, 0.08)'
    ctx.lineWidth = 1
    for (let x = 0; x < w; x += 28) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, h)
      ctx.stroke()
    }
    for (let y = 0; y < h; y += 28) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
      ctx.stroke()
    }

    const pad = 28
    const scale = Math.min(
      (w - pad * 2) / Math.max(1, parsedPart.widthMm),
      (h - pad * 2) / Math.max(1, parsedPart.heightMm)
    )
    const ox = (w - parsedPart.widthMm * scale) * 0.5
    const oy = (h - parsedPart.heightMm * scale) * 0.5

    parsedPart.contours.forEach((contour, idx) => {
      const isBlowbackHole =
        contour.kind === 'hole' &&
        (contour.diameterMm ?? 999) < material.thicknessMm * 1.0

      ctx.beginPath()
      contour.points.forEach((pt, i) => {
        const px = ox + pt.x * scale
        const py = h - (oy + pt.y * scale)
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      })
      ctx.closePath()

      if (contour.kind === 'outer') {
        ctx.fillStyle = 'rgba(56, 217, 245, 0.10)'
        ctx.fill()
        ctx.strokeStyle = '#38d9f5'
        ctx.lineWidth = 2.2
      } else if (isBlowbackHole) {
        ctx.fillStyle = 'rgba(255, 93, 115, 0.28)'
        ctx.fill()
        ctx.strokeStyle = '#ff5d73'
        ctx.lineWidth = 2.4
      } else {
        ctx.fillStyle = '#04080d'
        ctx.fill()
        ctx.strokeStyle = '#34f5a6'
        ctx.lineWidth = 1.7
      }
      ctx.stroke()

      // Draw pierce entry point marker
      const p0 = contour.points[0]
      const mx = ox + p0.x * scale
      const my = h - (oy + p0.y * scale)
      ctx.fillStyle = isBlowbackHole ? '#ff5d73' : '#ffb84d'
      ctx.beginPath()
      ctx.arc(mx, my, 3.2, 0, Math.PI * 2)
      ctx.fill()
      if (idx < 16) {
        ctx.font = '10px monospace'
        ctx.fillText(`P${idx + 1}`, mx + 5, my - 4)
      }
    })
  }, [parsedPart, material])

  // Draw 2500 x 1250 mm Guillotine Multi-Part Stock-Sheet Nesting Visualizer
  useEffect(() => {
    const canvas = nestCanvasRef.current
    if (!canvas || !quote) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const w = canvas.width
    const h = canvas.height
    ctx.fillStyle = '#04080d'
    ctx.fillRect(0, 0, w, h)

    const pad = 22
    const scale = Math.min(
      (w - pad * 2) / shop.sheetWidthMm,
      (h - pad * 2) / shop.sheetHeightMm
    )
    const sw = shop.sheetWidthMm * scale
    const sh = shop.sheetHeightMm * scale
    const ox = (w - sw) * 0.5
    const oy = (h - sh) * 0.5

    // Stock sheet outline
    ctx.fillStyle = '#0b1622'
    ctx.strokeStyle = '#2d4e70'
    ctx.lineWidth = 2
    ctx.fillRect(ox, oy, sw, sh)
    ctx.strokeRect(ox, oy, sw, sh)

    // Show Sheet #1 placements
    const sheet0 = quote.nesting.placements.filter((p) => p.sheetIndex === 0)
    let maxRight = 0
    for (const pl of sheet0) {
      const px = ox + pl.xMm * scale
      const py = oy + pl.yMm * scale
      const pw = Math.max(2, pl.wMm * scale)
      const ph = Math.max(2, pl.hMm * scale)
      if (pl.xMm + pl.wMm > maxRight) maxRight = pl.xMm + pl.wMm

      ctx.fillStyle = pl.rotated ? 'rgba(255, 184, 77, 0.28)' : 'rgba(52, 245, 166, 0.24)'
      ctx.strokeStyle = pl.rotated ? '#ffb84d' : '#34f5a6'
      ctx.lineWidth = 1.2
      ctx.fillRect(px, py, pw, ph)
      ctx.strokeRect(px, py, pw, ph)
    }

    // Highlight credited rectangular offcut remnant zone if applicable
    if (quote.nesting.sheetsUsed === 1 && quote.nesting.remnantCreditFraction > 0.05) {
      const rx = ox + (maxRight + 10) * scale
      const rw = ox + sw - rx - 4
      if (rw > 12) {
        ctx.fillStyle = 'rgba(56, 217, 245, 0.09)'
        ctx.strokeStyle = 'rgba(56, 217, 245, 0.5)'
        ctx.setLineDash([5, 4])
        ctx.fillRect(rx, oy + 4, rw, sh - 8)
        ctx.strokeRect(rx, oy + 4, rw, sh - 8)
        ctx.setLineDash([])
        ctx.fillStyle = '#38d9f5'
        ctx.font = '11px monospace'
        ctx.fillText(
          `Reusable Offcut Credit (${Math.round(quote.nesting.remnantCreditFraction * 100)}%)`,
          rx + 8,
          oy + 22
        )
      }
    }
  }, [quote, shop])

  function selectPreset(presetId: string) {
    const found = SAMPLE_PARTS.find((s) => s.id === presetId)
    if (!found) return
    setActiveSampleId(found.id)
    setCadFilename(found.filename)
    setCadContent(found.content)
    setMaterialId(found.recommendedMaterialId)
    setQuantity(found.defaultQty)
    setStatusToast('')
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setActiveSampleId('custom')
        setCadFilename(file.name)
        setCadContent(reader.result)
        setStatusToast(`Loaded custom CAD file: ${file.name}`)
      }
    }
    reader.readAsText(file)
  }

  async function handleLockAndSaveQuote() {
    if (!parsedPart || !quote) return
    const code = `KL-${Date.now().toString(36).toUpperCase().slice(-6)}`
    const record: SavedQuoteRecord = {
      quote_code: code,
      part_name: parsedPart.name,
      source_format: parsedPart.format,
      material_code: material.alloy,
      quantity: quote.quantity,
      cut_perimeter_mm: parsedPart.totalCutLengthMm,
      pierce_count: parsedPart.pierceCount,
      sheet_utilization_pct: quote.nesting.trueSheetUtilizationPct,
      dfm_hazard_count: dfmFindings.filter((f) => f.severity !== 'PASS').length,
      unit_price_usd: quote.finalUnitPriceUsd,
      total_price_usd: quote.finalTotalPriceUsd,
      gross_margin_pct: quote.achievedGrossMarginPct,
      created_at: new Date().toISOString(),
    }
    const res = await saveQuoteSnapshot(record)
    setSavedQuotes(await listSavedQuotes())

    const payload = encodeURIComponent(
      JSON.stringify({
        sampleId: activeSampleId !== 'custom' ? activeSampleId : undefined,
        materialId,
        qty: quantity,
        floor: shop.minGrossMarginFloorPct,
      })
    )
    window.history.replaceState(null, '', `#quote=${payload}`)
    try {
      await navigator.clipboard?.writeText(window.location.href)
    } catch {
      // clipboard optional
    }
    setStatusToast(
      `Locked Quote ${code} (${res.persistedTo}) & updated shareable URL!`
    )
  }

  function handleExportTravelerJson() {
    if (!parsedPart || !quote) return
    const traveler = {
      generatedAt: new Date().toISOString(),
      shop: shop.shopName,
      part: {
        name: parsedPart.name,
        format: parsedPart.format,
        dimensionsMm: `${parsedPart.widthMm} x ${parsedPart.heightMm}`,
        cutLengthMm: parsedPart.totalCutLengthMm,
        pierceCount: parsedPart.pierceCount,
        sharpCorners: parsedPart.sharpCornerCount,
      },
      material,
      dfmFindings,
      quote,
    }
    const blob = new Blob([JSON.stringify(traveler, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${parsedPart.name.replace(/\.[^.]+$/, '')}_kerflock_traveler.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const criticalCount = dfmFindings.filter((f) => f.severity === 'CRITICAL').length

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <h1>
            <span className="accent">KERFLOCK</span> // Instant DXF·SVG·STL Laser Nesting &amp; Margin-Floor Quoting
          </h1>
          <p>
            Built on AWS Amplify Gen 3 for small sheet-metal &amp; CNC fabrication job shops — zero CAD license required
          </p>
        </div>
        <div className="pill-row">
          <span className="pill emerald">
            {isCloudBackendConfigured ? 'Amplify Gen 3 Postgres RLS Active' : 'Amplify Edge Zero-Latency Mode'}
          </span>
          <span className="pill">True Guillotine Sheet Nesting</span>
          <span className="pill amber">Hard Gross-Margin Guardrail</span>
        </div>
      </header>

      <section className="preset-strip" aria-label="Sample industrial CAD files">
        {SAMPLE_PARTS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`preset-btn ${activeSampleId === preset.id ? 'active' : ''}`}
            onClick={() => selectPreset(preset.id)}
          >
            <div className="fname">{preset.filename}</div>
            <div className="pbadge">{preset.badge}</div>
          </button>
        ))}
        <label className="dropzone">
          <input
            ref={fileInputRef}
            type="file"
            accept=".dxf,.svg,.stl"
            style={{ display: 'none' }}
            onChange={handleFileUpload}
          />
          <strong>+ Drop Custom .DXF / .SVG / .STL</strong>
          <span>100% parsed client-side in &lt;15 ms</span>
        </label>
      </section>

      {parseError && (
        <div className="dfm-item CRITICAL" style={{ marginBottom: 14 }}>
          <strong>CAD Geometry Parse Error</strong>
          {parseError}
        </div>
      )}

      {parsedPart && quote && (
        <div className="main-grid">
          <section className="card">
            <div className="card-title">
              <span>
                1. Geometry Topology, Pierce Sequence &amp; {shop.sheetWidthMm}×{shop.sheetHeightMm} mm Nesting
              </span>
              <span style={{ color: '#38d9f5' }}>
                {parsedPart.name} ({parsedPart.format})
              </span>
            </div>

            <div className="canvas-pair">
              <div className="canvas-box">
                <h3>
                  <span>Contour &amp; Pierce Sequence (P1→P{parsedPart.pierceCount})</span>
                  <span>
                    {parsedPart.widthMm} × {parsedPart.heightMm} mm
                  </span>
                </h3>
                <canvas ref={partCanvasRef} width={520} height={320} />
              </div>

              <div className="canvas-box">
                <h3>
                  <span>
                    Sheet #1 Guillotine Nest ({quote.nesting.rotated90 ? 'Auto-Rotated 90°' : '0° Grain'})
                  </span>
                  <span>
                    {quote.nesting.sheetsUsed} sheet(s) • {quote.nesting.partsPerFullSheet}/sheet max
                  </span>
                </h3>
                <canvas ref={nestCanvasRef} width={520} height={320} />
              </div>
            </div>

            <div className="metrics-row">
              <div className="metric">
                <div className="k">True Cut Path</div>
                <div className="v">{parsedPart.totalCutLengthMm.toLocaleString()} mm</div>
              </div>
              <div className="metric">
                <div className="k">Laser Pierces</div>
                <div className="v" style={{ color: '#ffb84d' }}>
                  {parsedPart.pierceCount} pierces
                </div>
              </div>
              <div className="metric">
                <div className="k">Nested Sheet Yield</div>
                <div className="v" style={{ color: '#34f5a6' }}>
                  {quote.nesting.trueSheetUtilizationPct}%
                </div>
              </div>
              <div className="metric">
                <div className="k">Cycle Time / Part</div>
                <div className="v">{quote.cutSecondsPerPart} s</div>
              </div>
            </div>

            <div className="dfm-list">
              {dfmFindings.map((f) => (
                <div key={f.id} className={`dfm-item ${f.severity}`}>
                  <strong>
                    [{f.severity}] {f.title}
                  </strong>
                  <span>{f.detail}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="card">
            <div className="card-title">
              <span>2. Instant Margin-Locked Customer Quote</span>
              <span style={{ color: criticalCount > 0 ? '#ff5d73' : '#34f5a6' }}>
                {criticalCount > 0 ? `${criticalCount} DFM Hold(s)` : 'Ready for Production'}
              </span>
            </div>

            <div className="form-grid">
              <label className="field">
                <span>Stock Alloy &amp; Gauge</span>
                <select value={materialId} onChange={(e) => setMaterialId(e.target.value)}>
                  {MATERIALS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} ({m.assistGas})
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Order Quantity (pcs)</span>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                />
              </label>

              <label className="field">
                <span>Shop Margin Floor (%)</span>
                <input
                  type="number"
                  min={10}
                  max={75}
                  value={shop.minGrossMarginFloorPct}
                  onChange={(e) =>
                    setShop({
                      ...shop,
                      minGrossMarginFloorPct: Math.min(75, Math.max(10, Number(e.target.value) || 30)),
                    })
                  }
                />
              </label>

              <label className="field">
                <span>Fiber Laser Rate (USD/hr)</span>
                <input
                  type="number"
                  min={40}
                  max={450}
                  value={shop.laserHourlyRateUsd}
                  onChange={(e) =>
                    setShop({
                      ...shop,
                      laserHourlyRateUsd: Math.max(40, Number(e.target.value) || 125),
                    })
                  }
                />
              </label>
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: '0.8rem',
                marginBottom: 12,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={shop.rushLeadTime}
                onChange={(e) => setShop({ ...shop, rushLeadTime: e.target.checked })}
              />
              <span>48-Hour Rush Dispatch (+32% priority nitrogen &amp; shift allocation)</span>
            </label>

            <div className="price-hero">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <div>
                  <div style={{ fontSize: '0.75rem', color: '#8ea9c4' }}>
                    LOCKED UNIT PRICE ({quote.quantity} PCS • {quote.partMassKg} kg/pc)
                  </div>
                  <div className="big-price">${quote.finalUnitPriceUsd.toFixed(2)}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '0.75rem', color: '#8ea9c4' }}>ORDER TOTAL</div>
                  <div style={{ fontSize: '1.3rem', fontWeight: 800 }}>
                    ${quote.finalTotalPriceUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: '#34f5a6' }}>
                    Gross Margin: {quote.achievedGrossMarginPct}%
                  </div>
                </div>
              </div>

              <div
                style={{
                  marginTop: 10,
                  fontSize: '0.76rem',
                  color: '#9db8d4',
                  display: 'flex',
                  justifyContent: 'space-between',
                }}
              >
                <span>Alloy Stock: ${quote.materialCostTotalUsd.toFixed(2)}</span>
                <span>Laser ({quote.totalMachineMinutes}m): ${quote.machineCostTotalUsd.toFixed(2)}</span>
                <span>CAM Setup: ${quote.setupCostUsd.toFixed(2)}</span>
              </div>

              {quote.marginFloorTriggered && (
                <div className="margin-rescue">
                  Margin-Floor Guardrail Active: Protected +${quote.rescuedMarginUsd.toFixed(2)} above naive{' '}
                  {shop.targetMarkupPct}% markup (${quote.naiveUnitPriceUsd.toFixed(2)}/pc) to preserve your{' '}
                  {shop.minGrossMarginFloorPct}% gross margin floor.
                </div>
              )}
            </div>

            <div style={{ fontSize: '0.75rem', color: '#8ea9c4', fontWeight: 700 }}>
              INSTANT QUANTITY BREAK SCHEDULE (CLICK ROW TO SELECT)
            </div>
            <table className="tier-table">
              <thead>
                <tr>
                  <th>Qty</th>
                  <th>Sheets</th>
                  <th>Unit Price</th>
                  <th>Total</th>
                  <th>Margin</th>
                </tr>
              </thead>
              <tbody>
                {tierQuotes.map((tq) => (
                  <tr
                    key={tq.quantity}
                    className={tq.quantity === quote.quantity ? 'selected-row' : ''}
                    style={{ cursor: 'pointer' }}
                    onClick={() => setQuantity(tq.quantity)}
                  >
                    <td>{tq.quantity} pcs</td>
                    <td>{tq.nesting.consumedSheetFraction.toFixed(2)}</td>
                    <td>${tq.finalUnitPriceUsd.toFixed(2)}</td>
                    <td>${tq.finalTotalPriceUsd.toFixed(2)}</td>
                    <td>{tq.achievedGrossMarginPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="btn-row">
              <button type="button" className="action-btn" onClick={handleLockAndSaveQuote}>
                Lock Quote &amp; Copy Shareable Link
              </button>
              <button
                type="button"
                className="action-btn secondary"
                onClick={handleExportTravelerJson}
              >
                Export Shop Traveler (.JSON)
              </button>
            </div>

            {statusToast && <div className="toast">{statusToast}</div>}

            {savedQuotes.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <div style={{ fontSize: '0.73rem', color: '#8ea9c4', fontWeight: 700, marginBottom: 6 }}>
                  RECENT LOCKED QUOTES LEDGER ({savedQuotes.length})
                </div>
                {savedQuotes.slice(0, 3).map((sq) => (
                  <div
                    key={sq.quote_code}
                    style={{
                      fontSize: '0.75rem',
                      padding: '6px 8px',
                      background: '#08111a',
                      border: '1px solid #182a3e',
                      borderRadius: 6,
                      marginBottom: 5,
                      display: 'flex',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span>
                      <strong style={{ color: '#38d9f5' }}>{sq.quote_code}</strong> • {sq.part_name} ({sq.quantity}×{' '}
                      {sq.material_code})
                    </span>
                    <strong style={{ color: '#34f5a6' }}>${sq.total_price_usd.toFixed(2)}</strong>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
