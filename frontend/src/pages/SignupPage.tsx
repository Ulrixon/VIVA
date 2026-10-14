import { useState, type SubmitEvent } from 'react'
import { supabase } from '../lib/supabase'
import { signupErrorMessage } from '../lib/authErrors'
import { isVtEmail, parseCode } from '../lib/signup'

const inputClass =
  'w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:ring-2 focus:ring-sky-600/20 focus:outline-none'
const linkClass = 'text-sm font-medium text-sky-700 hover:underline disabled:opacity-60'

export default function SignupPage({ onBack }: { onBack: () => void }) {
  const [step, setStep] = useState<'account' | 'code'>('account')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSignup(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setNotice(null)

    if (!email.trim() || !password) {
      setError('Enter your email and password.')
      return
    }
    if (!isVtEmail(email)) {
      setError('Use your vt.edu email address.')
      return
    }

    setError(null)
    setSubmitting(true)
    // No role or metadata: every new account starts as a student.
    const { error: signUpError } = await supabase.auth.signUp({ email: email.trim(), password })
    setSubmitting(false)

    if (signUpError) {
      setError(signupErrorMessage(signUpError))
      return
    }
    setStep('code')
    // shortcut: hosted Supabase emails only a link until custom SMTP allows the code template; drop the second sentence then.
    // Supabase also answers success without sending anything for an already-verified email, so it doesn't reveal which emails exist.
    setNotice(
      `We sent a 6-digit code to ${email.trim()}. If the email has a link instead, click it, then sign in. Already have an account? Sign in instead.`,
    )
  }

  async function handleVerify(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setNotice(null)

    const token = parseCode(code)
    if (!token) {
      setError('Enter the 6-digit code from your email.')
      return
    }

    setError(null)
    setSubmitting(true)
    const { error: verifyError } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token,
      type: 'signup',
    })
    setSubmitting(false)

    if (verifyError) {
      setError(signupErrorMessage(verifyError))
      setCode('')
      return
    }
    // Signed in now; App's auth listener shows the signed-in view. Reset so
    // a later sign-out lands on the login page.
    onBack()
  }

  async function handleResend() {
    setError(null)
    setNotice(null)
    setSubmitting(true)
    const { error: resendError } = await supabase.auth.resend({ type: 'signup', email: email.trim() })
    setSubmitting(false)

    if (resendError) setError(signupErrorMessage(resendError))
    else setNotice('We sent a new code.')
  }

  function useDifferentEmail() {
    setStep('account')
    setPassword('')
    setCode('')
    setError(null)
    setNotice(null)
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <form
        onSubmit={step === 'account' ? handleSignup : handleVerify}
        noValidate
        className="w-full max-w-sm space-y-5 rounded-lg border border-slate-200 bg-white p-8 shadow-sm"
      >
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-sky-700">VIVA</h1>
          <p className="mt-1 text-sm text-slate-500">
            {step === 'account' ? 'Create your account' : 'Verify your email'}
          </p>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {error}
          </p>
        )}
        {notice && (
          <p
            role="status"
            className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-800"
          >
            {notice}
          </p>
        )}

        {step === 'account' ? (
          <>
            <div className="space-y-1">
              <label htmlFor="email" className="block text-sm font-medium text-slate-700">
                VT email
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="pid@vt.edu"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="password" className="block text-sm font-medium text-slate-700">
                Password
              </label>
              <input
                id="password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClass}
              />
            </div>
          </>
        ) : (
          <div className="space-y-1">
            <label htmlFor="code" className="block text-sm font-medium text-slate-700">
              6-digit code
            </label>
            <input
              id="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={inputClass}
            />
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-md bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {step === 'account'
            ? submitting
              ? 'Creating account…'
              : 'Create account'
            : submitting
              ? 'Verifying…'
              : 'Verify'}
        </button>

        <div className="flex flex-wrap justify-between gap-2">
          {step === 'account' ? (
            <button type="button" onClick={onBack} className={linkClass}>
              Back to sign in
            </button>
          ) : (
            <>
              <button type="button" onClick={useDifferentEmail} disabled={submitting} className={linkClass}>
                Use a different email
              </button>
              <button type="button" onClick={handleResend} disabled={submitting} className={linkClass}>
                Resend code
              </button>
              <button type="button" onClick={onBack} disabled={submitting} className={linkClass}>
                Back to sign in
              </button>
            </>
          )}
        </div>
      </form>
    </div>
  )
}
