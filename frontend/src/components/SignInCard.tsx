export type SignInCardProps = {
  /** Fired when the user chooses the Gmail identity-verification path. */
  onGmailSignIn: () => void | Promise<void>
  /** Shows a pending/disabled button while the OAuth redirect is in flight. */
  loading?: boolean
  /** Inline failure message (e.g. the string returned by `googleSignIn()`). */
  error?: string | null
  /** Brand label shown above the card and in the heading. */
  brand?: string
}

/**
 * Standalone Gmail sign-in / identity-verification card.
 *
 * Styled with Tailwind utilities. The palette follows the app's dark shell
 * (`--bg` / `--surface`) rather than the light mockup, since every other
 * surface in this SPA is dark. `border-solid` is explicit because the project
 * deliberately omits Tailwind's preflight (see src/index.css).
 */
function GmailIcon() {
  return (
    <svg
      className="h-[1.125rem] w-[1.125rem] shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </svg>
  )
}

export default function SignInCard({
  onGmailSignIn,
  loading = false,
  error = null,
  brand = 'atenza',
}: SignInCardProps) {
  return (
    <div className="flex min-h-screen min-h-dvh items-center justify-center bg-[var(--bg)] p-6">
      <div className="flex w-full flex-col items-center">
        <p className="mb-6 text-sm font-medium tracking-tight text-gray-400">{brand}</p>

        <div className="w-full max-w-md rounded-3xl border border-solid border-white/10 bg-[var(--surface)] p-8 text-center shadow-sm">
          <h1 className="mb-2 text-2xl font-bold text-white">Sign in to {brand}</h1>
          <p className="mx-auto mb-6 max-w-xs text-sm text-gray-400">
            We use Gmail to verify your identity and seed your profile.
          </p>

          <button
            type="button"
            className="flex w-full items-center justify-center gap-2 rounded-xl border-0 bg-[#1765cc] px-4 py-3 font-medium text-white transition-colors duration-200 hover:bg-[#0b57d0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b57d0] disabled:cursor-not-allowed disabled:opacity-60"
            onClick={() => {
              void onGmailSignIn()
            }}
            disabled={loading}
            aria-busy={loading || undefined}
          >
            <GmailIcon />
            {loading ? 'Redirecting…' : 'Sign in with Gmail'}
          </button>

          {error && (
            <p className="mt-3 text-left text-xs leading-4 text-red-400" role="alert">
              {error}
            </p>
          )}

          {/* No legal pages exist yet — rendered as text rather than dead
              links that would bounce off the router catch-all. */}
          <p className="mt-6 text-xs leading-5 text-gray-500">
            By continuing, you agree to our{' '}
            <span className="underline underline-offset-2">Terms of Service</span> and{' '}
            <span className="underline underline-offset-2">Privacy Policy</span>.
          </p>
        </div>
      </div>
    </div>
  )
}
