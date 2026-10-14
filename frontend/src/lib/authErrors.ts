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

export function signupErrorMessage(error: AuthError): string {
  if (isAuthRetryableFetchError(error)) {
    return "Can't reach the server. Check your connection and try again."
  }

  switch (error.code) {
    case 'otp_expired':
      // Supabase uses this code for both a wrong code and an expired one.
      return 'That code is incorrect or has expired.'
    case 'weak_password':
      return 'That password is too weak. Choose a longer one.'
    case 'email_address_invalid':
      return 'Use your vt.edu email address.'
    case 'email_address_not_authorized':
      // Supabase's built-in mailer only sends to project team members.
      return "We can't send email to this address yet."
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Too many attempts. Wait a minute and try again.'
    default:
      return 'Signup failed. Please try again.'
  }
}
