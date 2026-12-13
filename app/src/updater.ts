/**
 * App version metadata & GitHub Releases update checker for non-store desktop builds.
 *
 * Store builds (Mac App Store / iOS App Store / Google Play) set VITE_APP_STORE_BUILD=true
 * (or run on mobile) and update through their respective stores, so the in-app updater
 * stays hidden there to comply with store review guidelines.
 */
import pkg from '../package.json'
import { isMobile } from './platform'

export const APP_VERSION: string = pkg.version
export const REPO_URL = 'https://github.com/zhitongblog/solopdf'
export const RELEASES_URL = `${REPO_URL}/releases`
export const ISSUES_URL = `${REPO_URL}/issues`
const LATEST_API = 'https://api.github.com/repos/zhitongblog/solopdf/releases/latest'

/** Store builds (MAS / iOS / Android) manage updates via the platform store. */
export function isStoreBuild(): boolean {
  return import.meta.env.VITE_APP_STORE_BUILD === 'true' || isMobile()
}

export interface UpdateCheckResult {
  status: 'update' | 'latest' | 'error'
  current: string
  latest?: string
  releaseUrl?: string
  notes?: string
  publishedAt?: string
  error?: string
}

/** Compare two semver strings (ignoring leading 'v' and pre-release suffixes).
 *  Returns >0 if a > b, <0 if a < b, 0 if equal. */
export function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0)
  const pb = b.replace(/^v/i, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0)
  const len = Math.max(pa.length, pb.length, 3)
  for (let i = 0; i < len; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

export async function checkForUpdate(): Promise<UpdateCheckResult> {
  try {
    const res = await fetch(LATEST_API, {
      headers: { Accept: 'application/vnd.github+json' },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as {
      tag_name?: string
      html_url?: string
      body?: string
      published_at?: string
    }
    const latest = (data.tag_name ?? '').replace(/^v/i, '').trim()
    if (!latest) throw new Error('empty release tag')
    if (compareSemver(latest, APP_VERSION) > 0) {
      return {
        status: 'update',
        current: APP_VERSION,
        latest,
        releaseUrl: data.html_url || RELEASES_URL,
        notes: data.body || '',
        publishedAt: data.published_at || '',
      }
    }
    return {
      status: 'latest',
      current: APP_VERSION,
      latest,
      releaseUrl: data.html_url || RELEASES_URL,
    }
  } catch (err) {
    return {
      status: 'error',
      current: APP_VERSION,
      error: String((err as Error)?.message ?? err),
    }
  }
}
