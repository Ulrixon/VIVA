import { isAuthRetryableFetchError, type AuthError } from '@supabase/supabase-js'

export function loginErrorMessage(error: AuthError): string {
  if (isAuthRetryableFetchError(error)) {
    return "Can't reach the server. Check your connection and try again."
  }

  switch (error.code) {
    case 'invalid_credentials':
      // Same message for a wrong password and an unknown email, so the page
      // doesn't reveal which emails have accounts.
      return 'Incorrect email or password.'
    case 'email_not_confirmed':
      return 'Please confirm your email before signing in.'
    case 'over_request_rate_limit':
      return 'Too many attempts. Wait a minute and try again.'
    default:
      return 'Sign-in failed. Please try again.'
  }
}
