import { createClient } from '@aws-amplifygen3/backend-client-js'

declare const __AMPLIFY_BACKEND_URL__: string
declare const __AMPLIFY_BACKEND_PUBLISHABLE_KEY__: string

export interface SavedQuoteRecord {
  quote_code: string
  part_name: string
  source_format: 'DXF' | 'SVG' | 'STL'
  material_code: string
  quantity: number
  cut_perimeter_mm: number
  pierce_count: number
  sheet_utilization_pct: number
  dfm_hazard_count: number
  unit_price_usd: number
  total_price_usd: number
  gross_margin_pct: number
  created_at: string
}

const LOCAL_STORAGE_KEY = 'kerflock_saved_quotes_v1'

const backendUrl =
  typeof __AMPLIFY_BACKEND_URL__ === 'string' ? __AMPLIFY_BACKEND_URL__.trim() : ''
const publishableKey =
  typeof __AMPLIFY_BACKEND_PUBLISHABLE_KEY__ === 'string'
    ? __AMPLIFY_BACKEND_PUBLISHABLE_KEY__.trim()
    : ''

export const isCloudBackendConfigured =
  backendUrl.startsWith('https://') || backendUrl.startsWith('http://localhost')

export const amplifyBackend = isCloudBackendConfigured && publishableKey
  ? createClient(backendUrl, publishableKey)
  : null

export async function listSavedQuotes(): Promise<SavedQuoteRecord[]> {
  if (amplifyBackend) {
    const { data, error } = await amplifyBackend
      .from('part_quotes')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(20)
    if (!error && Array.isArray(data)) {
      return data as unknown as SavedQuoteRecord[]
    }
  }
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY)
    return raw ? (JSON.parse(raw) as SavedQuoteRecord[]) : []
  } catch {
    return []
  }
}

export async function saveQuoteSnapshot(record: SavedQuoteRecord): Promise<{
  persistedTo: 'amplify-postgres-rls' | 'browser-ledger'
}> {
  if (amplifyBackend) {
    const { error } = await amplifyBackend.from('part_quotes').insert(record).select()
    if (!error) {
      return { persistedTo: 'amplify-postgres-rls' }
    }
  }
  const existing = await listSavedQuotes()
  const next = [record, ...existing.filter((q) => q.quote_code !== record.quote_code)].slice(0, 20)
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // ignore storage quota errors
  }
  return { persistedTo: 'browser-ledger' }
}
