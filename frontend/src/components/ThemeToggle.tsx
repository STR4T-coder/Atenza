import { Moon, Sun } from 'lucide-react'

function toggleTheme() {
  const root = document.documentElement
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark'
  root.dataset.theme = next
  try { localStorage.setItem('atenza-theme', next) } catch { /* Session only. */ }
}

export default function ThemeToggle() {
  return (
    <button type="button" className="nav-tool theme-toggle" onClick={toggleTheme}>
      <span className="to-dark"><Moon /><span className="sr-only">Switch to dark mode</span></span>
      <span className="to-light"><Sun /><span className="sr-only">Switch to light mode</span></span>
    </button>
  )
}
