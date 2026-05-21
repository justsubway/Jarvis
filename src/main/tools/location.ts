import { registerTool } from '../ai/tools-schema'

/**
 * IP-based geolocation.
 *
 * Uses ip-api.com's free endpoint (no API key, no quota for casual personal
 * use, JSON response). City-level accuracy, which is the right granularity
 * for an assistant — anything finer would need CoreLocation, a signed app
 * bundle, and a `NSLocationUsageDescription` entitlement, none of which we
 * have in dev.
 *
 * Cached for 10 minutes so a flurry of "where am I" / "what's the weather"
 * questions don't hammer the endpoint.
 */

interface CachedLocation {
  result: LocationResult
  fetchedAt: number
}

interface LocationResult {
  city: string
  region: string
  country: string
  countryCode: string
  latitude: number
  longitude: number
  timezone: string
  isp: string
}

const TEN_MINUTES = 10 * 60 * 1000
let cached: CachedLocation | null = null

async function fetchLocation(): Promise<LocationResult> {
  const res = await fetch(
    'http://ip-api.com/json/?fields=status,message,country,countryCode,regionName,city,lat,lon,timezone,isp',
  )
  if (!res.ok) {
    throw new Error(`ip-api.com returned HTTP ${res.status} (${res.statusText}).`)
  }
  const data = (await res.json()) as {
    status: string
    message?: string
    country?: string
    countryCode?: string
    regionName?: string
    city?: string
    lat?: number
    lon?: number
    timezone?: string
    isp?: string
  }
  if (data.status !== 'success') {
    throw new Error(`ip-api.com failed: ${data.message ?? 'unknown error'}`)
  }
  return {
    city: data.city ?? '',
    region: data.regionName ?? '',
    country: data.country ?? '',
    countryCode: data.countryCode ?? '',
    latitude: data.lat ?? 0,
    longitude: data.lon ?? 0,
    timezone: data.timezone ?? '',
    isp: data.isp ?? '',
  }
}

export function registerLocationTools(): void {
  registerTool({
    name: 'get_location',
    displayName: 'Look up Sir\'s location',
    description:
      "Return the user's approximate location (city, region, country, " +
      'latitude/longitude, and timezone) based on their public IP address. ' +
      "Use this when the user asks 'where am I', 'what city is this', or " +
      "before tools that need a location to operate (weather, near-me " +
      'searches, etc.). Accuracy: city level, not GPS.',
    requiresConfirmation: false,
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    handler: async () => {
      if (cached && Date.now() - cached.fetchedAt < TEN_MINUTES) {
        return {
          output: formatLocation(cached.result),
          meta: { ...cached.result, cached: true },
        }
      }
      const result = await fetchLocation()
      cached = { result, fetchedAt: Date.now() }
      return {
        output: formatLocation(result),
        meta: { ...result, cached: false },
      }
    },
  })
}

function formatLocation(loc: LocationResult): string {
  const parts = [loc.city, loc.region, loc.country].filter((p) => p.length > 0)
  const place = parts.join(', ')
  const coords = `${loc.latitude.toFixed(3)}, ${loc.longitude.toFixed(3)}`
  return `${place} (approx. ${coords}). Timezone: ${loc.timezone}. ISP: ${loc.isp}.`
}
