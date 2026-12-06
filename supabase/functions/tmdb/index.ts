const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

type CatalogRequest = {
  operation: "catalog/list"; media: "movie" | "tv"; list: "popular" | "trending" | "latest" | "upcoming";
  page: number; genre?: number; year?: number; min_rating?: number
}

const RELEASE_GENRES = new Set([18, 35, 80, 99, 9648])
const THEME_GENRES = {
  movie: new Set([12, 16, 18, 27, 28, 35, 80, 99, 878, 9648, 10751]),
  tv: new Set([16, 18, 35, 80, 99, 9648, 10751, 10759, 10765]),
}
type RelatedRequest = { operation: "catalog/related"; media: "movie" | "tv"; relation: "similar" | "recommendations"; id: number; page: number }
type ThemeRequest = { operation: "catalog/theme"; media: "movie" | "tv"; genre: number; page: number; max_minutes?: number }

const CATALOG_WINDOW_MS = 60_000
const CATALOG_MAX_PER_ACCOUNT = 20
const CATALOG_MAX_PER_ISOLATE = 300
const catalogBudget = new Map<string, number>()
let catalogWindowEnds = 0
let catalogCalls = 0

function spendCatalogBudget(userId: string) {
  const now = Date.now()
  if (now >= catalogWindowEnds) {
    catalogBudget.clear()
    catalogCalls = 0
    catalogWindowEnds = now + CATALOG_WINDOW_MS
  }
  const userCalls = catalogBudget.get(userId) ?? 0
  if (userCalls >= CATALOG_MAX_PER_ACCOUNT || catalogCalls >= CATALOG_MAX_PER_ISOLATE) return false
  catalogCalls++
  catalogBudget.set(userId, userCalls + 1)
  return true
}

type TmdbRequest =
  | CatalogRequest
  | RelatedRequest
  | ThemeRequest
  | { operation: "search/multi"; query: string }
  | { operation: "movie/details"; id: number }
  | { operation: "tv/details"; id: number }
  | { operation: "tv/season/details"; id: number; season_number: number }

function jsonResponse(body: unknown, status = 200, extraHeaders: HeadersInit = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      ...extraHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  })
}

async function authenticatedUser(request: Request) {
  const authorization = request.headers.get("Authorization")
  const apiKey = request.headers.get("apikey")
  const supabaseUrl = Deno.env.get("SUPABASE_URL")
  if (!authorization?.startsWith("Bearer ") || !apiKey || !supabaseUrl) return null

  const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { Authorization: authorization, apikey: apiKey, accept: "application/json" },
  })
  if (!response.ok) return null
  const user = await response.json()
  return typeof user?.id === "string" && user.id ? user.id : null
}

function tmdbPath(payload: TmdbRequest) {
  if (payload.operation === "catalog/related") {
    const params = new URLSearchParams({ language: "ru-RU", page: String(payload.page) })
    return `/3/${payload.media}/${payload.id}/${payload.relation}?${params}`
  }
  if (payload.operation === "catalog/theme") {
    const params = new URLSearchParams({ language: "ru-RU", page: String(payload.page),
      with_genres: String(payload.genre), sort_by: "popularity.desc", include_adult: "false" })
    if (payload.max_minutes) params.set("with_runtime.lte", String(payload.max_minutes))
    return `/3/discover/${payload.media}?${params}`
  }
  if (payload.operation === "catalog/list") {
    const params = new URLSearchParams({ language: "ru-RU", page: String(payload.page) })
    if (payload.list === "popular") return `/3/${payload.media}/popular?${params}`
    if (payload.list === "trending") return `/3/trending/${payload.media}/week?${params}`
    const upcoming = payload.list === "upcoming"
    const field = payload.media === "movie" ? "primary_release_date" : "first_air_date"
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
    params.set(field + ".gte", day(upcoming ? 1 : -90))
    params.set(field + ".lte", day(upcoming ? 180 : 0))
    params.set("sort_by", field + (upcoming ? ".asc" : ".desc"))
    params.set("include_adult", "false")
    if (payload.genre) params.set("with_genres", String(payload.genre))
    if (payload.year) params.set(payload.media === "movie" ? "primary_release_year" : "first_air_date_year", String(payload.year))
    if (payload.min_rating) params.set("vote_average.gte", String(payload.min_rating))
    return `/3/discover/${payload.media}?${params}`
  }
  if (payload.operation === "search/multi") {
    const query = payload.query.trim()
    if (!query || query.length > 200) return null
    const params = new URLSearchParams({ query, language: "ru-RU", include_adult: "false" })
    return `/3/search/multi?${params}`
  }

  if (!Number.isSafeInteger(payload.id) || payload.id <= 0) return null
  if (payload.operation === "tv/season/details") {
    if (!Number.isSafeInteger(payload.season_number) || payload.season_number <= 0) return null
    return `/3/tv/${payload.id}/season/${payload.season_number}?language=ru-RU`
  }
  return `/3/${payload.operation === "tv/details" ? "tv" : "movie"}/${payload.id}?language=ru-RU&append_to_response=videos&include_video_language=ru,en`
}

function parseRequest(value: unknown): TmdbRequest | null {
  if (!value || typeof value !== "object") return null
  const payload = value as Record<string, unknown>
  if ((payload.operation === "catalog/related" || payload.operation === "catalog/theme") &&
      (payload.media === "movie" || payload.media === "tv") &&
      typeof payload.page === "number" && Number.isInteger(payload.page) && payload.page >= 1 && payload.page <= 5) {
    const {operation,media,page,id,relation,genre,max_minutes}=payload
    if(operation==="catalog/related" && typeof id==="number" && Number.isSafeInteger(id) && id>0 &&
       (relation==="similar" || relation==="recommendations") &&
       Object.keys(payload).every(key=>["operation","media","page","id","relation"].includes(key))) {
      return {operation,media,page,id,relation}
    }
    if(operation==="catalog/theme" && typeof genre==="number" && THEME_GENRES[media].has(genre) &&
       (max_minutes===undefined || (media==="movie" && typeof max_minutes==="number" && [90,120,150].includes(max_minutes))) &&
       Object.keys(payload).every(key=>["operation","media","page","genre","max_minutes"].includes(key))) {
      return {operation,media,page,genre,max_minutes}
    }
    return null
  }
  if (payload.operation === "catalog/list" && (payload.media === "movie" || payload.media === "tv") &&
      (payload.list === "popular" || payload.list === "trending" || payload.list === "latest" || payload.list === "upcoming") &&
      typeof payload.page === "number" && Number.isInteger(payload.page) && payload.page >= 1 && payload.page <= 10) {
    const release = payload.list === "latest" || payload.list === "upcoming"
    const fields = ["operation", "media", "list", "page", ...(release ? ["genre", "year", "min_rating"] : [])]
    if (!Object.keys(payload).every(key => fields.includes(key))) return null
    const {genre,year,min_rating}=payload
    if (genre !== undefined && (typeof genre !== "number" || !RELEASE_GENRES.has(genre))) return null
    if (year !== undefined && (typeof year !== "number" || !Number.isInteger(year) || year < 1900 || year > 2100)) return null
    if (min_rating !== undefined && (typeof min_rating !== "number" || !Number.isInteger(min_rating) || min_rating < 1 || min_rating > 10)) return null
    return { operation: payload.operation, media: payload.media, list: payload.list, page: payload.page, genre, year, min_rating }
  }
  if (payload.operation === "search/multi" && typeof payload.query === "string") {
    return { operation: payload.operation, query: payload.query }
  }
  if ((payload.operation === "movie/details" || payload.operation === "tv/details") && typeof payload.id === "number") {
    return { operation: payload.operation, id: payload.id }
  }
  if (payload.operation === "tv/season/details" && typeof payload.id === "number" && typeof payload.season_number === "number") {
    return { operation: payload.operation, id: payload.id, season_number: payload.season_number }
  }
  return null
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS })
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "POST, OPTIONS" })

  try {
    const userId = await authenticatedUser(request)
    if (!userId) return jsonResponse({ error: "Unauthorized" }, 401)

    let rawPayload: unknown
    try {
      rawPayload = await request.json()
    } catch {
      return jsonResponse({ error: "Invalid JSON" }, 400)
    }

    const payload = parseRequest(rawPayload)
    const path = payload && tmdbPath(payload)
    if (!payload || !path) return jsonResponse({ error: "Unsupported TMDB operation" }, 400)

    if (payload.operation.startsWith("catalog/") && !spendCatalogBudget(userId)) {
      return jsonResponse({ error: "Catalog rate limit" }, 429, { "Retry-After": "60" })
    }

    const tmdbToken = Deno.env.get("TMDB_READ_ACCESS_TOKEN")
    if (!tmdbToken) {
      console.error("TMDB_READ_ACCESS_TOKEN is not configured")
      return jsonResponse({ error: "TMDB service is not configured" }, 503)
    }

    const upstream = await fetch(`https://api.themoviedb.org${path}`, {
      headers: { Authorization: `Bearer ${tmdbToken}`, accept: "application/json" },
      signal: payload.operation.startsWith("catalog/") ? globalThis.AbortSignal?.timeout(10_000) : undefined,
    })
    if (!upstream.ok) {
      console.error("TMDB request failed", upstream.status)
      return jsonResponse({ error: "TMDB request failed", status: upstream.status }, 502)
    }

    return jsonResponse(await upstream.json())
  } catch (error) {
    console.error("TMDB Edge Function error", error)
    return jsonResponse({ error: "TMDB service unavailable" }, 503)
  }
})
