import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { signupErrorMessage } from './authErrors'

describe('signupErrorMessage', () => {
  it.each([
    ['otp_expired', 'That code is incorrect or has expired.'],
    ['weak_password', 'That password is too weak. Choose a longer one.'],
    ['email_address_invalid', 'Use your vt.edu email address.'],
    ['email_address_not_authorized', "We can't send email to this address yet."],
    ['over_email_send_rate_limit', 'Too many attempts. Wait a minute and try again.'],
    ['over_request_rate_limit', 'Too many attempts. Wait a minute and try again.'],
    ['unexpected_failure', 'Signup failed. Please try again.'],
  ])('maps %s', (code, message) => {
    expect(signupErrorMessage(new AuthApiError('x', 400, code))).toBe(message)
  })

  it('reports a network failure', () => {
    expect(signupErrorMessage(new AuthRetryableFetchError('x', 0))).toBe(
      "Can't reach the server. Check your connection and try again.",
    )
  })
})
