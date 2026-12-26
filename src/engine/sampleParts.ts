export interface SampleCadPreset {
  id: string
  filename: string
  badge: string
  summary: string
  recommendedMaterialId: string
  defaultQty: number
  content: string
}

function buildDxfPlateWithCircles(
  w: number,
  h: number,
  circles: Array<[number, number, number]>,
  notches = false
): string {
  const out: string[] = ['0', 'SECTION', '2', 'ENTITIES']
  const poly = notches
    ? [
        [0, 0],
        [w * 0.47, 0],
        [w * 0.5, 22],
        [w * 0.53, 0],
        [w, 0],
        [w, h],
        [0, h],
      ]
    : [
        [0, 0],
        [w, 0],
        [w, h],
        [0, h],
      ]
  out.push('0', 'LWPOLYLINE', '90', String(poly.length), '70', '1')
  for (const [x, y] of poly) {
    out.push('10', x.toFixed(2), '20', y.toFixed(2))
  }
  for (const [cx, cy, r] of circles) {
    out.push('0', 'CIRCLE', '10', cx.toFixed(2), '20', cy.toFixed(2), '40', r.toFixed(2))
  }
  out.push('0', 'ENDSEC', '0', 'EOF')
  return out.join('\n')
}

function buildSvgRackPanel(): string {
  const slots: string[] = []
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 8; col++) {
      const sx = 62 + col * 46
      const sy = 44 + row * 94
      // Narrow 3.4 mm spacing on 3mm material triggers web-warp warning
      slots.push(`<rect x="${sx}" y="${sy}" width="42.5" height="68" />`)
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 482.6 265.9">
  <rect x="0" y="0" width="482.6" height="265.9" />
  <circle cx="15.9" cy="15.9" r="3.2" />
  <circle cx="15.9" cy="250.0" r="3.2" />
  <circle cx="466.7" cy="15.9" r="3.2" />
  <circle cx="466.7" cy="250.0" r="3.2" />
  ${slots.join('\n  ')}
</svg>`
}

function buildAsciiStlFlange(): string {
  // 110x110 mm square flange with central octagonal bore extruded z=0..3.0 mm
  const outer = [
    [0, 0],
    [110, 0],
    [110, 110],
    [0, 110],
  ]
  const cx = 55,
    cy = 55,
    r = 24
  const inner: Array<[number, number]> = []
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2
    inner.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
  }
  // Triangulate bottom ring (z=0) and top ring (z=3) between outer 4 corners and inner 8 vertices
  const facets: string[] = ['solid nema23_flange']
  const addTri = (
    nz: number,
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number]
  ) => {
    facets.push(`  facet normal 0 0 ${nz}`)
    facets.push('    outer loop')
    facets.push(`      vertex ${a[0].toFixed(2)} ${a[1].toFixed(2)} ${a[2].toFixed(2)}`)
    facets.push(`      vertex ${b[0].toFixed(2)} ${b[1].toFixed(2)} ${b[2].toFixed(2)}`)
    facets.push(`      vertex ${c[0].toFixed(2)} ${c[1].toFixed(2)} ${c[2].toFixed(2)}`)
    facets.push('    endloop')
    facets.push('  endfacet')
  }

  for (let k = 0; k < 8; k++) {
    const i0 = inner[k]
    const i1 = inner[(k + 1) % 8]
    const oIdx = Math.floor(k / 2)
    const o0 = outer[oIdx]
    addTri(-1, [o0[0], o0[1], 0], [i1[0], i1[1], 0], [i0[0], i0[1], 0])
    addTri(1, [o0[0], o0[1], 3], [i0[0], i0[1], 3], [i1[0], i1[1], 3])
    if (k % 2 === 1) {
      const oNext = outer[(oIdx + 1) % 4]
      addTri(-1, [o0[0], o0[1], 0], [oNext[0], oNext[1], 0], [i1[0], i1[1], 0])
      addTri(1, [o0[0], o0[1], 3], [i1[0], i1[1], 3], [oNext[0], oNext[1], 3])
    }
  }
  facets.push('endsolid nema23_flange')
  return facets.join('\n')
}

export const SAMPLE_PARTS: SampleCadPreset[] = [
  {
    id: 'din_bracket',
    filename: 'DIN35_Servo_Mount_Bracket.dxf',
    badge: '14 Pierces • Acute Relief Notch',
    summary: '180 × 120 mm 5052-H32 Aluminum servo bracket with central Ø42 mm bearing bore, 12 M6 bolt holes, and acute V-relief notch.',
    recommendedMaterialId: 'al5052_3mm',
    defaultQty: 25,
    content: buildDxfPlateWithCircles(
      180,
      120,
      [
        [90, 64, 21],
        [20, 20, 3.2],
        [55, 20, 3.2],
        [125, 20, 3.2],
        [160, 20, 3.2],
        [20, 60, 3.2],
        [160, 60, 3.2],
        [20, 100, 3.2],
        [55, 100, 3.2],
        [90, 104, 3.2],
        [125, 100, 3.2],
        [160, 100, 3.2],
        [90, 24, 4.2],
      ],
      true
    ),
  },
  {
    id: 'busbar_copper',
    filename: 'EV_12Cell_Sense_Busbar.dxf',
    badge: 'Blowback DFM Trap on 3mm SS',
    summary: '310 × 92 mm battery interconnect busbar with 12 Ø14 mm terminal studs and 12 micro Ø1.8 mm BMS voltage-sense holes.',
    recommendedMaterialId: 'ss304_3mm',
    defaultQty: 50,
    content: buildDxfPlateWithCircles(
      310,
      92,
      [
        ...Array.from({ length: 6 }, (_, k): [number, number, number] => [32 + k * 49, 26, 7.0]),
        ...Array.from({ length: 6 }, (_, k): [number, number, number] => [32 + k * 49, 66, 7.0]),
        ...Array.from({ length: 12 }, (_, k): [number, number, number] => [20 + k * 24.5, 46, 0.9]),
      ],
      false
    ),
  },
  {
    id: 'rack_panel_svg',
    filename: '6U_Telemetry_Vent_Panel.svg',
    badge: 'SVG • 21 Contours • Narrow Web',
    summary: '482.6 × 265.9 mm 19-inch EIA 6U vented rack panel with 16 high-density airflow louvers and 3.5 mm thermal bridges.',
    recommendedMaterialId: 'ss304_3mm',
    defaultQty: 15,
    content: buildSvgRackPanel(),
  },
  {
    id: 'nema23_stl',
    filename: 'NEMA23_Gearbox_Flange.stl',
    badge: '3D STL Mesh Auto-Slicer',
    summary: '110 × 110 × 3.0 mm 3D ASCII STL flange mesh; extracts basal Z-plane silhouette and octagonal pilot bore automatically.',
    recommendedMaterialId: 's235_4mm',
    defaultQty: 40,
    content: buildAsciiStlFlange(),
  },
]
