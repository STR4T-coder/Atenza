/**
 * Utility presets that reproduce the legacy `index.css` primitives 1:1.
 *
 * These are the Tailwind equivalents of `.card`, `.form-row`, `.btn`,
 * `.btn-primary`, `.btn-link`, `.flash`, `.muted`, `.grid-2`, `.page-title`
 * and the table rules. They exist so the migration doesn't copy the same
 * 200-character class string into every page.
 *
 * Rules (the legacy sheet is gone as of migration stage 5 — only the reset,
 * body defaults, table element rules and `.spinner` remain in index.css):
 *  - values are the legacy ones; this was a parity migration
 *  - never write two utilities that set the same property, cascade order
 *    between them is not something we control
 *  - no preflight, so borders need an explicit style (`border-solid`) and any
 *    zeroed side (`border-x-0`) or a 3px `medium` border shows up
 *  - headings get `leading-[normal]`: legacy headings had no line-height rule,
 *    so they used the browser default. Tailwind's named sizes (`text-xl`)
 *    bring a 1.75rem line-height with them and shift the box by 1px.
 *  - `table`/`thMuted` deliberately do NOT set cell padding — it comes from
 *    the `th, td` element rule in index.css (same as the legacy sheet).
 */

export const card =
  'w-full min-w-0 max-w-[420px] rounded-box border border-solid border-line bg-surface p-6 [overflow-wrap:anywhere] max-[760px]:p-4 max-[420px]:p-[.85rem]'

/** `.card { margin: 2rem auto }` — left out of `card` so pages that override
 *  the margin (Settings, Offline, EventDetail) don't fight `mx-auto`. */
export const cardCentered = `${card} mx-auto my-8 max-[760px]:my-4`

/** `.card h2` */
export const cardTitle = 'mb-4 text-center text-[1.25rem] leading-[normal]'

/** `.page-title` — margin is left to the call site because Notifications zeroes it. */
export const pageTitle = 'text-[1.4rem] leading-[normal] max-[420px]:text-[1.2rem]'

export const formRow = 'mb-3'

export const fieldLabel = 'mb-1 block text-[.8rem] text-muted'

export const input =
  'w-full min-w-0 max-w-full rounded-box border border-solid border-line bg-page px-3 py-[.6rem] text-[.9rem] text-ink focus:border-brand focus:outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-1 focus-visible:outline-brand-soft'

/** `.form-row textarea` only ever got the min/max-width rule — no padding,
 *  border or background — so textareas stay native-looking. */
export const textarea = 'min-w-0 max-w-full'

export const grid2 = 'grid grid-cols-2 gap-3 max-[760px]:grid-cols-1'

const btnBase =
  'inline-flex cursor-pointer items-center justify-center gap-[.4rem] rounded-box transition-colors duration-150 max-[760px]:min-w-0 max-[760px]:px-[.7rem] max-[760px]:py-[.45rem] max-[760px]:text-center max-[760px]:text-[.8rem] max-[760px]:whitespace-normal'

export const btnPrimary = `${btnBase} w-full border-0 bg-brand px-[.8rem] py-[.45rem] text-[.82rem] text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50`

export const btnLink = `${btnBase} border-0 bg-transparent p-0 text-[.8rem] text-brand-soft hover:underline max-[760px]:w-auto`

/** Generic `.btn`: the legacy rule never set `background`/`color`, so these
 *  buttons render with the UA button colours. Do not add a fill here.
 *  `max-[760px]:w-full` mirrors `.btn { width: 100% }` in the 760px block;
 *  the one button that opted out with an inline `width: auto` must say
 *  `w-auto!` so the media query cannot win. */
export const btn = `${btnBase} border-0 px-[.8rem] py-[.45rem] text-[.82rem] max-[760px]:w-full`

export const flash = 'mb-4 rounded-box px-[.75rem] py-[.6rem] text-[.85rem] max-[760px]:[overflow-wrap:anywhere]'
export const flashError = 'border border-solid border-[#e94560] bg-[#3a1212] text-[#fca5a5]'
export const flashSuccess = 'border border-solid border-[#22c55e] bg-[#0d2818] text-[#bbf7d0]'
export const flashWarning = 'border border-solid border-[#f59e0b] bg-[#2e2208] text-[#fde68a]'

export const muted = 'text-[.8rem] text-muted'

/** Inline/content links. The UA link blue is 1.8:1 on the dark page, so every
 *  navigational link states its colour explicitly (and drops the underline, as
 *  the legacy markup did). */
export const link = 'text-brand-soft no-underline'

/** `table { width:100%; border-collapse: collapse }` */
export const table = 'w-full border-collapse'

/** Wraps every `<table>` so the ≤760px rule (`min-width: 34rem`, wider than a
 *  phone) can be reached: without a scrolling ancestor the excess columns are
 *  clipped by `html, body { overflow-x: hidden }`. Desktop is untouched (at
 *  100% width the table never overflows its container). */
export const tableWrap = 'max-[760px]:overflow-x-auto'

/** `<tr style={{ borderBottom: '1px solid #333' }}>` */
export const tableRow = 'border-b border-x-0 border-t-0 border-solid border-line'

/** `<th className="muted" style={{ textAlign: 'left' }}>` */
export const thMuted = `${muted} text-left`
