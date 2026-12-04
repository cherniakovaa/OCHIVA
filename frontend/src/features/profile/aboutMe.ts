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

export function saveAboutMe(userId: number, description: string) {
  const value = description.trim()
  if (value) localStorage.setItem(storageKey(userId), value)
  else localStorage.removeItem(storageKey(userId))
}
