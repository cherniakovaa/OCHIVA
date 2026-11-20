type MemberProfile = { first_name?: string | null; last_name?: string | null; username: string }

export function getMemberDisplayName(member: MemberProfile) {
  const name = [member.first_name?.trim(), member.last_name?.trim()].filter(Boolean).join(' ')
  return name || member.username
}

export function getMemberInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return parts.length > 1
    ? `${parts[0][0]}${parts.at(-1)?.[0]}`.toLocaleUpperCase()
    : name.slice(0, 2).toLocaleUpperCase()
}
