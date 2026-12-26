export type CadFormat = 'DXF' | 'SVG' | 'STL'

export interface Point2D {
  x: number
  y: number
}

export interface ContourLoop {
  id: string
  kind: 'outer' | 'hole'
  isCircle: boolean
  diameterMm?: number
  perimeterMm: number
  areaMm2: number
  sharpCorners: number
  points: Point2D[]
  bbox: { minX: number; minY: number; maxX: number; maxY: number }
}

export interface ParsedCadPart {
  name: string
  format: CadFormat
  widthMm: number
  heightMm: number
  detectedThicknessMm?: number
  volumeCm3?: number
  totalCutLengthMm: number
  pierceCount: number
  outerAreaMm2: number
  holeAreaMm2: number
  netAreaMm2: number
  boundingAreaMm2: number
  sharpCornerCount: number
  smallestHoleDiameterMm: number | null
  minClearanceMm: number
  contours: ContourLoop[]
}

function computeBBox(pts: Point2D[]) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of pts) {
    if (p.x < minX) minX = p.x
    if (p.y < minY) minY = p.y
    if (p.x > maxX) maxX = p.x
    if (p.y > maxY) maxY = p.y
  }
  return { minX, minY, maxX, maxY }
}

function shoelaceArea(pts: Point2D[]): number {
  if (pts.length < 3) return 0
  let sum = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    sum += a.x * b.y - b.x * a.y
  }
  return Math.abs(sum) * 0.5
}

function polylinePerimeter(pts: Point2D[], closed = true): number {
  if (pts.length < 2) return 0
  let len = 0
  const limit = closed ? pts.length : pts.length - 1
  for (let i = 0; i < limit; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    len += Math.hypot(b.x - a.x, b.y - a.y)
  }
  return len
}

function countAcuteCorners(pts: Point2D[], thresholdDeg = 50): number {
  if (pts.length < 3) return 0
  let acute = 0
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[(i - 1 + pts.length) % pts.length]
    const curr = pts[i]
    const next = pts[(i + 1) % pts.length]
    const v1x = prev.x - curr.x
    const v1y = prev.y - curr.y
    const v2x = next.x - curr.x
    const v2y = next.y - curr.y
    const l1 = Math.hypot(v1x, v1y)
    const l2 = Math.hypot(v2x, v2y)
    if (l1 < 1e-4 || l2 < 1e-4) continue
    const cosA = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)))
    const angleDeg = (Math.acos(cosA) * 180) / Math.PI
    if (angleDeg < thresholdDeg) acute++
  }
  return acute
}

function estimateMinInterContourClearance(contours: ContourLoop[]): number {
  if (contours.length < 2) return 999
  let minDist = Infinity
  for (let i = 0; i < contours.length; i++) {
    for (let j = i + 1; j < contours.length; j++) {
      const ptsA = contours[i].points
      const ptsB = contours[j].points
      const stepA = Math.max(1, Math.floor(ptsA.length / 24))
      const stepB = Math.max(1, Math.floor(ptsB.length / 24))
      for (let a = 0; a < ptsA.length; a += stepA) {
        for (let b = 0; b < ptsB.length; b += stepB) {
          const d = Math.hypot(ptsA[a].x - ptsB[b].x, ptsA[a].y - ptsB[b].y)
          if (d > 1e-3 && d < minDist) minDist = d
        }
      }
    }
  }
  return Number.isFinite(minDist) ? Number(minDist.toFixed(2)) : 999
}

function finalizePart(
  name: string,
  format: CadFormat,
  rawContours: Omit<ContourLoop, 'kind'>[],
  extra?: { detectedThicknessMm?: number; volumeCm3?: number }
): ParsedCadPart {
  if (rawContours.length === 0) {
    throw new Error(`No closed manufacturable geometry contours found in ${name}.`)
  }

  // Normalize coordinates so minX=0, minY=0 and identify largest-area loop as outer boundary
  let globalMinX = Infinity
  let globalMinY = Infinity
  let globalMaxX = -Infinity
  let globalMaxY = -Infinity
  let maxAreaIdx = 0
  let maxArea = -1

  rawContours.forEach((c, idx) => {
    if (c.bbox.minX < globalMinX) globalMinX = c.bbox.minX
    if (c.bbox.minY < globalMinY) globalMinY = c.bbox.minY
    if (c.bbox.maxX > globalMaxX) globalMaxX = c.bbox.maxX
    if (c.bbox.maxY > globalMaxY) globalMaxY = c.bbox.maxY
    if (c.areaMm2 > maxArea) {
      maxArea = c.areaMm2
      maxAreaIdx = idx
    }
  })

  const contours: ContourLoop[] = rawContours.map((c, idx) => {
    const shifted = c.points.map((p) => ({
      x: Number((p.x - globalMinX).toFixed(3)),
      y: Number((p.y - globalMinY).toFixed(3)),
    }))
    return {
      ...c,
      kind: idx === maxAreaIdx ? 'outer' : 'hole',
      points: shifted,
      bbox: computeBBox(shifted),
    }
  })

  // Sort outer first, then holes left-to-right for deterministic laser pierce order
  contours.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'outer' ? 1 : -1 // Laser cuts interior holes BEFORE outer drop-out!
    return a.bbox.minX - b.bbox.minX || a.bbox.minY - b.bbox.minY
  })

  const widthMm = Number(Math.max(0.5, globalMaxX - globalMinX).toFixed(2))
  const heightMm = Number(Math.max(0.5, globalMaxY - globalMinY).toFixed(2))
  const outer = contours.find((c) => c.kind === 'outer')!
  const holes = contours.filter((c) => c.kind === 'hole')

  const totalCutLengthMm = Number(
    contours.reduce((acc, c) => acc + c.perimeterMm, 0).toFixed(2)
  )
  const holeAreaMm2 = Number(holes.reduce((acc, c) => acc + c.areaMm2, 0).toFixed(2))
  const outerAreaMm2 = Number(outer.areaMm2.toFixed(2))
  const netAreaMm2 = Number(Math.max(1, outerAreaMm2 - holeAreaMm2).toFixed(2))
  const sharpCornerCount = contours.reduce((acc, c) => acc + c.sharpCorners, 0)

  let smallestHole: number | null = null
  for (const h of holes) {
    const eqDiam =
      h.diameterMm ??
      Math.min(h.bbox.maxX - h.bbox.minX, h.bbox.maxY - h.bbox.minY)
    if (eqDiam > 0 && (smallestHole === null || eqDiam < smallestHole)) {
      smallestHole = Number(eqDiam.toFixed(2))
    }
  }

  return {
    name,
    format,
    widthMm,
    heightMm,
    detectedThicknessMm: extra?.detectedThicknessMm,
    volumeCm3: extra?.volumeCm3,
    totalCutLengthMm,
    pierceCount: contours.length,
    outerAreaMm2,
    holeAreaMm2,
    netAreaMm2,
    boundingAreaMm2: Number((widthMm * heightMm).toFixed(2)),
    sharpCornerCount,
    smallestHoleDiameterMm: smallestHole,
    minClearanceMm: estimateMinInterContourClearance(contours),
    contours,
  }
}

/**
 * Parse AutoCAD ASCII DXF entities (LWPOLYLINE, LINE, CIRCLE, ARC).
 */
export function parseDxfText(name: string, text: string): ParsedCadPart {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const pairs: Array<{ code: number; value: string }> = []
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number.parseInt(lines[i].trim(), 10)
    if (!Number.isNaN(code)) {
      pairs.push({ code, value: lines[i + 1].trim() })
    }
  }

  const rawContours: Omit<ContourLoop, 'kind'>[] = []
  const looseSegments: Array<{ a: Point2D; b: Point2D }> = []

  let inEntities = false
  let i = 0
  while (i < pairs.length) {
    const p = pairs[i]
    if (p.code === 2 && p.value === 'ENTITIES') {
      inEntities = true
      i++
      continue
    }
    if (inEntities && p.code === 0 && p.value === 'ENDSEC') {
      break
    }
    if (!inEntities || p.code !== 0) {
      i++
      continue
    }

    const entity = p.value
    i++
    const props: Array<{ code: number; value: string }> = []
    while (i < pairs.length && pairs[i].code !== 0) {
      props.push(pairs[i])
      i++
    }

    if (entity === 'CIRCLE') {
      let cx = 0
      let cy = 0
      let r = 0
      for (const pr of props) {
        if (pr.code === 10) cx = Number.parseFloat(pr.value)
        if (pr.code === 20) cy = Number.parseFloat(pr.value)
        if (pr.code === 40) r = Number.parseFloat(pr.value)
      }
      if (r > 0) {
        const pts: Point2D[] = []
        const steps = 28
        for (let k = 0; k < steps; k++) {
          const ang = (k / steps) * Math.PI * 2
          pts.push({ x: cx + Math.cos(ang) * r, y: cy + Math.sin(ang) * r })
        }
        rawContours.push({
          id: `circle_${rawContours.length + 1}`,
          isCircle: true,
          diameterMm: Number((2 * r).toFixed(3)),
          perimeterMm: 2 * Math.PI * r,
          areaMm2: Math.PI * r * r,
          sharpCorners: 0,
          points: pts,
          bbox: computeBBox(pts),
        })
      }
    } else if (entity === 'LWPOLYLINE') {
      const pts: Point2D[] = []
      let curX: number | null = null
      for (const pr of props) {
        if (pr.code === 10) {
          curX = Number.parseFloat(pr.value)
        } else if (pr.code === 20 && curX !== null) {
          pts.push({ x: curX, y: Number.parseFloat(pr.value) })
          curX = null
        }
      }
      if (pts.length >= 3) {
        rawContours.push({
          id: `poly_${rawContours.length + 1}`,
          isCircle: false,
          perimeterMm: polylinePerimeter(pts, true),
          areaMm2: shoelaceArea(pts),
          sharpCorners: countAcuteCorners(pts),
          points: pts,
          bbox: computeBBox(pts),
        })
      }
    } else if (entity === 'LINE') {
      let x1 = 0, y1 = 0, x2 = 0, y2 = 0
      for (const pr of props) {
        if (pr.code === 10) x1 = Number.parseFloat(pr.value)
        if (pr.code === 20) y1 = Number.parseFloat(pr.value)
        if (pr.code === 11) x2 = Number.parseFloat(pr.value)
        if (pr.code === 21) y2 = Number.parseFloat(pr.value)
      }
      if (Math.hypot(x2 - x1, y2 - y1) > 1e-4) {
        looseSegments.push({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 } })
      }
    } else if (entity === 'ARC') {
      let cx = 0, cy = 0, r = 0, a0 = 0, a1 = 360
      for (const pr of props) {
        if (pr.code === 10) cx = Number.parseFloat(pr.value)
        if (pr.code === 20) cy = Number.parseFloat(pr.value)
        if (pr.code === 40) r = Number.parseFloat(pr.value)
        if (pr.code === 50) a0 = Number.parseFloat(pr.value)
        if (pr.code === 51) a1 = Number.parseFloat(pr.value)
      }
      if (r > 0) {
        let sweep = a1 - a0
        if (sweep <= 0) sweep += 360
        const steps = Math.max(6, Math.round(sweep / 15))
        let prev: Point2D | null = null
        for (let k = 0; k <= steps; k++) {
          const rad = ((a0 + (sweep * k) / steps) * Math.PI) / 180
          const pt = { x: cx + Math.cos(rad) * r, y: cy + Math.sin(rad) * r }
          if (prev) looseSegments.push({ a: prev, b: pt })
          prev = pt
        }
      }
    }
  }

  // Stitch loose LINE/ARC segments into closed loops
  const used = new Array(looseSegments.length).fill(false)
  const eps = 0.08
  for (let s = 0; s < looseSegments.length; s++) {
    if (used[s]) continue
    used[s] = true
    const chain: Point2D[] = [looseSegments[s].a, looseSegments[s].b]
    let progressed = true
    while (progressed) {
      progressed = false
      const tail = chain[chain.length - 1]
      for (let k = 0; k < looseSegments.length; k++) {
        if (used[k]) continue
        const seg = looseSegments[k]
        if (Math.hypot(seg.a.x - tail.x, seg.a.y - tail.y) <= eps) {
          chain.push(seg.b)
          used[k] = true
          progressed = true
          break
        }
        if (Math.hypot(seg.b.x - tail.x, seg.b.y - tail.y) <= eps) {
          chain.push(seg.a)
          used[k] = true
          progressed = true
          break
        }
      }
    }
    if (chain.length >= 3) {
      if (Math.hypot(chain[0].x - chain[chain.length - 1].x, chain[0].y - chain[chain.length - 1].y) <= eps) {
        chain.pop()
      }
      if (chain.length >= 3) {
        rawContours.push({
          id: `loop_${rawContours.length + 1}`,
          isCircle: false,
          perimeterMm: polylinePerimeter(chain, true),
          areaMm2: shoelaceArea(chain),
          sharpCorners: countAcuteCorners(chain),
          points: chain,
          bbox: computeBBox(chain),
        })
      }
    }
  }

  return finalizePart(name, 'DXF', rawContours)
}

/**
 * Parse SVG 2D fabrication profiles (<rect>, <circle>, <polygon>, <path d="M L H V Z">).
 */
export function parseSvgText(name: string, svgText: string): ParsedCadPart {
  const rawContours: Omit<ContourLoop, 'kind'>[] = []

  // <rect x="" y="" width="" height="" rx=""/>
  const rectRegex = /<rect\b([^>]*)\/?>/gi
  let m: RegExpExecArray | null
  while ((m = rectRegex.exec(svgText)) !== null) {
    const attrs = m[1]
    const getNum = (k: string) => {
      const hit = new RegExp(`\\b${k}\\s*=\\s*["']([\\d.+-]+)`, 'i').exec(attrs)
      return hit ? Number.parseFloat(hit[1]) : 0
    }
    const x = getNum('x')
    const y = getNum('y')
    const w = getNum('width')
    const h = getNum('height')
    if (w > 0 && h > 0) {
      const pts: Point2D[] = [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ]
      rawContours.push({
        id: `svg_rect_${rawContours.length + 1}`,
        isCircle: false,
        perimeterMm: 2 * (w + h),
        areaMm2: w * h,
        sharpCorners: 0,
        points: pts,
        bbox: computeBBox(pts),
      })
    }
  }

  // <circle cx="" cy="" r=""/>
  const circleRegex = /<circle\b([^>]*)\/?>/gi
  while ((m = circleRegex.exec(svgText)) !== null) {
    const attrs = m[1]
    const getNum = (k: string) => {
      const hit = new RegExp(`\\b${k}\\s*=\\s*["']([\\d.+-]+)`, 'i').exec(attrs)
      return hit ? Number.parseFloat(hit[1]) : 0
    }
    const cx = getNum('cx')
    const cy = getNum('cy')
    const r = getNum('r')
    if (r > 0) {
      const pts: Point2D[] = []
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2
        pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r })
      }
      rawContours.push({
        id: `svg_circle_${rawContours.length + 1}`,
        isCircle: true,
        diameterMm: Number((2 * r).toFixed(3)),
        perimeterMm: 2 * Math.PI * r,
        areaMm2: Math.PI * r * r,
        sharpCorners: 0,
        points: pts,
        bbox: computeBBox(pts),
      })
    }
  }

  // <polygon points="x1,y1 x2,y2 ..."/>
  const polyRegex = /<polygon\b[^>]*\bpoints\s*=\s*["']([^"']+)["'][^>]*\/?>/gi
  while ((m = polyRegex.exec(svgText)) !== null) {
    const nums = (m[1].match(/[-+]?\d*\.?\d+/g) ?? []).map(Number)
    const pts: Point2D[] = []
    for (let k = 0; k + 1 < nums.length; k += 2) {
      pts.push({ x: nums[k], y: nums[k + 1] })
    }
    if (pts.length >= 3) {
      rawContours.push({
        id: `svg_poly_${rawContours.length + 1}`,
        isCircle: false,
        perimeterMm: polylinePerimeter(pts, true),
        areaMm2: shoelaceArea(pts),
        sharpCorners: countAcuteCorners(pts),
        points: pts,
        bbox: computeBBox(pts),
      })
    }
  }

  // <path d="M ... L ... H ... V ... Z"/>
  const pathRegex = /<path\b[^>]*\bd\s*=\s*["']([^"']+)["'][^>]*\/?>/gi
  while ((m = pathRegex.exec(svgText)) !== null) {
    const tokens = m[1].match(/[MLHVZmlhvz]|[-+]?\d*\.?\d+/g) ?? []
    let cx = 0
    let cy = 0
    let cmd = 'M'
    let current: Point2D[] = []
    const flush = () => {
      if (current.length >= 3) {
        rawContours.push({
          id: `svg_path_${rawContours.length + 1}`,
          isCircle: false,
          perimeterMm: polylinePerimeter(current, true),
          areaMm2: shoelaceArea(current),
          sharpCorners: countAcuteCorners(current),
          points: [...current],
          bbox: computeBBox(current),
        })
      }
      current = []
    }
    let idx = 0
    while (idx < tokens.length) {
      const tk = tokens[idx]
      if (/^[MLHVZmlhvz]$/.test(tk)) {
        cmd = tk
        idx++
        if (cmd === 'Z' || cmd === 'z') flush()
        continue
      }
      if (cmd === 'M' || cmd === 'L') {
        cx = Number(tokens[idx++])
        cy = Number(tokens[idx++])
        current.push({ x: cx, y: cy })
        if (cmd === 'M') cmd = 'L'
      } else if (cmd === 'm' || cmd === 'l') {
        cx += Number(tokens[idx++])
        cy += Number(tokens[idx++])
        current.push({ x: cx, y: cy })
        if (cmd === 'm') cmd = 'l'
      } else if (cmd === 'H') {
        cx = Number(tokens[idx++])
        current.push({ x: cx, y: cy })
      } else if (cmd === 'h') {
        cx += Number(tokens[idx++])
        current.push({ x: cx, y: cy })
      } else if (cmd === 'V') {
        cy = Number(tokens[idx++])
        current.push({ x: cx, y: cy })
      } else if (cmd === 'v') {
        cy += Number(tokens[idx++])
        current.push({ x: cx, y: cy })
      } else {
        idx++
      }
    }
    flush()
  }

  return finalizePart(name, 'SVG', rawContours)
}

/**
 * Parse ASCII STL 3D sheet-metal meshes by extracting basal Z-plane boundary edges
 * (edges belonging to exactly 1 bottom-plane triangle) + 3D Z-thickness & signed volume.
 */
export function parseStlText(name: string, stlText: string): ParsedCadPart {
  const vertexRegex =
    /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/gi
  const verts: Array<{ x: number; y: number; z: number }> = []
  let m: RegExpExecArray | null
  while ((m = vertexRegex.exec(stlText)) !== null) {
    verts.push({
      x: Number.parseFloat(m[1]),
      y: Number.parseFloat(m[2]),
      z: Number.parseFloat(m[3]),
    })
  }
  if (verts.length < 9) {
    throw new Error(`Invalid or empty ASCII STL mesh in ${name}.`)
  }

  let minZ = Infinity
  let maxZ = -Infinity
  for (const v of verts) {
    if (v.z < minZ) minZ = v.z
    if (v.z > maxZ) maxZ = v.z
  }
  const thickness = Number(Math.max(0.5, maxZ - minZ).toFixed(2))

  let signedVol = 0
  const edgeCount = new Map<string, { a: Point2D; b: Point2D; count: number }>()
  const keyPt = (p: Point2D) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`

  for (let i = 0; i + 2 < verts.length; i += 3) {
    const v0 = verts[i]
    const v1 = verts[i + 1]
    const v2 = verts[i + 2]
    signedVol +=
      (v0.x * (v1.y * v2.z - v2.y * v1.z) -
        v0.y * (v1.x * v2.z - v2.x * v1.z) +
        v0.z * (v1.x * v2.y - v2.x * v1.y)) /
      6.0

    // Collect triangles lying on the basal Z = minZ sheet face
    if (
      Math.abs(v0.z - minZ) < 0.08 &&
      Math.abs(v1.z - minZ) < 0.08 &&
      Math.abs(v2.z - minZ) < 0.08
    ) {
      const tri: Point2D[] = [
        { x: v0.x, y: v0.y },
        { x: v1.x, y: v1.y },
        { x: v2.x, y: v2.y },
      ]
      for (let e = 0; e < 3; e++) {
        const pA = tri[e]
        const pB = tri[(e + 1) % 3]
        const kA = keyPt(pA)
        const kB = keyPt(pB)
        if (kA === kB) continue
        const undirected = kA < kB ? `${kA}|${kB}` : `${kB}|${kA}`
        const prev = edgeCount.get(undirected)
        if (prev) prev.count++
        else edgeCount.set(undirected, { a: pA, b: pB, count: 1 })
      }
    }
  }

  // Boundary edges of the basal 2D silhouette appear exactly once
  const boundarySegs = [...edgeCount.values()].filter((e) => e.count === 1)
  const used = new Array(boundarySegs.length).fill(false)
  const rawContours: Omit<ContourLoop, 'kind'>[] = []
  const eps = 0.08

  for (let s = 0; s < boundarySegs.length; s++) {
    if (used[s]) continue
    used[s] = true
    const chain: Point2D[] = [boundarySegs[s].a, boundarySegs[s].b]
    let progressed = true
    while (progressed) {
      progressed = false
      const tail = chain[chain.length - 1]
      for (let k = 0; k < boundarySegs.length; k++) {
        if (used[k]) continue
        const seg = boundarySegs[k]
        if (Math.hypot(seg.a.x - tail.x, seg.a.y - tail.y) <= eps) {
          chain.push(seg.b)
          used[k] = true
          progressed = true
          break
        }
        if (Math.hypot(seg.b.x - tail.x, seg.b.y - tail.y) <= eps) {
          chain.push(seg.a)
          used[k] = true
          progressed = true
          break
        }
      }
    }
    if (chain.length >= 3) {
      if (Math.hypot(chain[0].x - chain[chain.length - 1].x, chain[0].y - chain[chain.length - 1].y) <= eps) {
        chain.pop()
      }
      if (chain.length >= 3) {
        rawContours.push({
          id: `stl_loop_${rawContours.length + 1}`,
          isCircle: chain.length >= 12,
          perimeterMm: polylinePerimeter(chain, true),
          areaMm2: shoelaceArea(chain),
          sharpCorners: countAcuteCorners(chain),
          points: chain,
          bbox: computeBBox(chain),
        })
      }
    }
  }

  return finalizePart(name, 'STL', rawContours, {
    detectedThicknessMm: thickness,
    volumeCm3: Number((Math.abs(signedVol) / 1000).toFixed(2)),
  })
}

export function parseAnyCadFile(filename: string, content: string): ParsedCadPart {
  const lower = filename.toLowerCase()
  if (lower.endsWith('.dxf')) return parseDxfText(filename, content)
  if (lower.endsWith('.svg')) return parseSvgText(filename, content)
  if (lower.endsWith('.stl')) return parseStlText(filename, content)
  if (content.includes('ENTITIES') && content.includes('ENDSEC')) return parseDxfText(filename, content)
  if (content.includes('<svg')) return parseSvgText(filename, content)
  if (content.includes('facet normal')) return parseStlText(filename, content)
  throw new Error('Unsupported CAD file format. Upload an ASCII .DXF, .SVG, or .STL file.')
}
