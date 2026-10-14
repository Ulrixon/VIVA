// Early feedback only; the database rejects non-vt.edu accounts on signup.
export function isVtEmail(email: string): boolean {
  return /^[^\s@]+@vt\.edu$/.test(email.trim().toLowerCase())
}

// shortcut: assumes Supabase's Email OTP Length is 6 (hosted and local); change both together.
export function parseCode(input: string): string | null {
  const code = input.replace(/\s/g, '')
  return /^\d{6}$/.test(code) ? code : null
}
