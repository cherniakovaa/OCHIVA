export const ABOUT_ME_MAX_LENGTH = 300

function storageKey(userId: number) {
  return `ochiva_about_me_${userId}`
}

export function getAboutMe(userId: number) {
  try {
    return localStorage.getItem(storageKey(userId)) ?? ''
  } catch {
    return ''
  }
}

export function clearStoredAboutMe(userId: number) {
  try {
    localStorage.removeItem(storageKey(userId))
  } catch {
    // The account update succeeded even if browser storage is unavailable.
  }
}
