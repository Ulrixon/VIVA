// Early feedback only; the database rejects non-vt.edu accounts on signup.
export function isVtEmail(email: string): boolean {
  return /^[^\s@]+@vt\.edu$/.test(email.trim().toLowerCase())
}
