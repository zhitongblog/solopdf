/**
 * Lightweight, non-intrusive App Store rating prompt helper.
 *
 * Calls the native SKStoreReviewController via Tauri only after the user has
 * completed at least 3 positive actions AND has been using the app for at
 * least 2 days — and at most once per app version. Never interrupts reading
 * with a custom modal.
 */
import { isTauri } from './platform'
import pkg from '../package.json'

const KEY_FIRST = 'solopdf.review.firstSeen'
const KEY_COUNT = 'solopdf.review.actions'
const KEY_PROMPTED = 'solopdf.review.promptedVersion'
const MIN_DAYS_MS = 2 * 24 * 60 * 60 * 1000
const MIN_ACTIONS = 3

export function recordPositiveAction(): void {
  if (!isTauri()) return
  try {
    const now = Date.now()
    let first = Number(localStorage.getItem(KEY_FIRST) || '0')
    if (!first) {
      first = now
      localStorage.setItem(KEY_FIRST, String(first))
    }
    const version = pkg.version
    if (localStorage.getItem(KEY_PROMPTED) === version) return
    const next = Number(localStorage.getItem(KEY_COUNT) || '0') + 1
    localStorage.setItem(KEY_COUNT, String(next))
    if (next >= MIN_ACTIONS && now - first >= MIN_DAYS_MS) {
      localStorage.setItem(KEY_PROMPTED, version)
      void import('@tauri-apps/api/core')
        .then(({ invoke }) => invoke('request_app_review'))
        .catch(() => {})
    }
  } catch {
    // ignore storage / runtime errors
  }
}
