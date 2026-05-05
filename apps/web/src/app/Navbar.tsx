import Link from 'next/link';

export default function Navbar() {
  return (
    <header
      className="sticky top-0 z-50 w-full"
      style={{
        borderBottom: '1px solid var(--looko-line)',
        background: 'color-mix(in oklab, var(--looko-ink) 85%, transparent)',
        backdropFilter: 'blur(12px) saturate(140%)',
      }}
    >
      <div className="mx-auto flex h-12 max-w-[1440px] items-center px-5">
        <Link
          href="/"
          className="flex items-center gap-2"
          style={{
            fontFamily: 'var(--looko-display)',
            fontWeight: 700,
            letterSpacing: '-0.02em',
            fontSize: 16,
            color: 'var(--looko-bone)',
          }}
        >
          LOOK<span style={{ color: 'var(--looko-red)' }}>.</span>
        </Link>

        <nav
          className="ml-8 hidden items-center gap-6 md:flex"
          style={{
            fontFamily: 'var(--looko-mono)',
            fontSize: 11,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
          }}
        >
          <Link
            href="/about"
            style={{ color: 'var(--looko-fg-2)', textDecoration: 'none' }}
          >
            À propos / About
          </Link>
          <Link
            href="/changelog"
            style={{ color: 'var(--looko-fg-2)', textDecoration: 'none' }}
          >
            Nouveautés
          </Link>
        </nav>

        <div
          className="ml-auto flex items-center gap-3"
          style={{
            fontFamily: 'var(--looko-mono)',
            fontSize: 11,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
          }}
        >
          <Link
            href="/login"
            style={{ color: 'var(--looko-fg-2)', textDecoration: 'none' }}
          >
            Sign in
          </Link>
          <Link href="/sign-up" className="looko-btn primary" style={{ padding: '8px 14px', fontSize: 11 }}>
            Get Started
            <span aria-hidden>→</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
