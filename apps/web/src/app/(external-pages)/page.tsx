import Link from 'next/link';

const niches = [
  { code: '01', name: 'Archives', fr: 'Archives historiques', en: 'Historic archives', tag: 'archives' },
  { code: '02', name: 'Dossiers', fr: 'Thrillers familiaux', en: 'Family thrillers', tag: 'dossiers' },
  { code: '03', name: 'Confidences', fr: 'Confidences pro', en: 'Professional confidences', tag: 'confidences' },
  { code: '04', name: 'Bureau', fr: 'Drames corporate', en: 'Corporate drama', tag: 'bureau' },
] as const;

const pillars = [
  {
    num: '01',
    title_fr: 'Signature',
    title_en: 'Signature',
    body_fr: 'Yeux rouges qui s’ouvrent — rituel cinématique, intro de chaque rendu.',
    body_en: 'Red eyes opening — cinematic ritual, opening every render.',
  },
  {
    num: '02',
    title_fr: 'Grille studio',
    title_en: 'Studio grid',
    body_fr: '12 colonnes · base 8px · rayons 0–8px · marges monospace.',
    body_en: '12 columns · 8px base · 0–8px radii · monospace margins.',
  },
  {
    num: '03',
    title_fr: 'RGAA / WCAG AA',
    title_en: 'Accessibility AA',
    body_fr: 'Contrastes validés sur chaque token. Lecture longue confort.',
    body_en: 'Contrast ratios validated on every token. Long-read comfort.',
  },
  {
    num: '04',
    title_fr: 'Pipeline vidéo',
    title_en: 'Video pipeline',
    body_fr: 'Storyboard → rendu → publication. Queue studio intégrée.',
    body_en: 'Storyboard → render → publish. Built-in studio queue.',
  },
  {
    num: '05',
    title_fr: '4 niches',
    title_en: '4 verticals',
    body_fr: 'Archives, Dossiers, Confidences, Bureau — tags de couleur.',
    body_en: 'Archives, Dossiers, Confidences, Bureau — color tags.',
  },
  {
    num: '06',
    title_fr: 'Motion',
    title_en: 'Motion',
    body_fr: 'Easing cubic-bezier(.2,.8,.2,1) — 420ms signature.',
    body_en: 'Cubic-bezier(.2,.8,.2,1) easing — 420ms signature.',
  },
];

export default function HomePage() {
  return (
    <div className="looko-page">
      {/* ========== TOP BAR ========== */}
      <div className="looko-topbar">
        <div>
          <span className="brand">
            LOOK<span style={{ color: 'var(--looko-red)' }}>.</span>
          </span>
        </div>
        <div className="looko-mute">
          <span className="looko-dot" aria-hidden />
          <span>Studio · Production vidéo IA / AI video studio</span>
        </div>
        <div className="looko-mute">V0.1 · 2026</div>
        <div className="looko-mute">FR · EN</div>
      </div>

      {/* ========== MASTHEAD ========== */}
      <header className="looko-mast">
        <div>
          <p className="looko-eyebrow">
            <b>■</b>&nbsp;&nbsp;Studio manual / Manuel studio
          </p>
          <ul className="looko-meta">
            <li><span>Fichier / File</span><span>R-001</span></li>
            <li><span>Version</span><span>0.1.0</span></li>
            <li><span>Révision / Rev.</span><span>2026-04-23</span></li>
            <li><span>Format</span><span>9:16 · 16:9</span></li>
            <li><span>Accessibilité</span><span>WCAG 2.2 AA</span></li>
          </ul>
        </div>

        <div>
          <p className="looko-eyebrow">Wordmark · Signature</p>
          <h1 className="looko-mast-title">
            LOOK<span className="slash">.</span>
            <br />
            <em>— le studio qui regarde.</em>
          </h1>
          <p className="looko-mute" style={{ marginTop: 20, fontSize: 13, maxWidth: 520 }}>
            Production vidéo IA éditorialisée sur 4 niches. Chaque rendu s’ouvre sur les yeux rouges —
            notre signature cinématique. / AI-produced editorial video across 4 verticals. Every
            render opens on the red eyes — our cinematic signature.
          </p>
          <div style={{ display: 'flex', gap: 10, marginTop: 24, flexWrap: 'wrap' }}>
            <Link href="/dashboard" className="looko-btn primary">
              Entrer au studio / Enter the studio
              <span aria-hidden>→</span>
            </Link>
            <Link href="/sign-up" className="looko-btn ghost">
              Créer un compte / Sign up
            </Link>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p className="looko-eyebrow">Signature / Mark</p>
          <div className="looko-mark" aria-label="Looko red-eyes signature">
            <div className="looko-eye-row">
              <div className="looko-eye" aria-hidden />
              <div className="looko-eye" aria-hidden />
            </div>
            <div className="scan" />
            <div className="grain" />
          </div>
          <p className="looko-mute" style={{ fontSize: 10, letterSpacing: '0.18em', textTransform: 'uppercase' }}>
            Open · Half · Closed — 420ms
          </p>
        </div>
      </header>

      {/* ========== 01 — PILLARS ========== */}
      <section className="looko-section">
        <div className="looko-sec-head">
          <div>
            <p className="looko-sec-num">
              <b>01</b>&nbsp;&nbsp;/&nbsp;&nbsp;06
            </p>
          </div>
          <div>
            <h2 className="looko-sec-title">
              Principes / Principles
              <small>Les 6 piliers du studio</small>
            </h2>
          </div>
          <div style={{ textAlign: 'right' }}>
            <span className="looko-tag on">
              <span className="looko-pulse" />
              En vigueur
            </span>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            borderBottom: '1px solid var(--looko-line)',
          }}
        >
          {pillars.map((p, i) => (
            <article
              key={p.num}
              style={{
                padding: '40px 28px',
                borderRight: (i + 1) % 3 === 0 ? 'none' : '1px solid var(--looko-line)',
                borderTop: i >= 3 ? '1px solid var(--looko-line)' : 'none',
              }}
            >
              <p className="looko-sec-num" style={{ marginBottom: 18 }}>
                <b>{p.num}</b>
              </p>
              <h3
                style={{
                  fontFamily: 'var(--looko-display)',
                  fontSize: 22,
                  fontWeight: 500,
                  letterSpacing: '-0.01em',
                  margin: 0,
                  color: 'var(--looko-bone)',
                }}
              >
                {p.title_fr}
                <span className="looko-mute" style={{ fontWeight: 400, fontSize: 13, marginLeft: 8 }}>
                  / {p.title_en}
                </span>
              </h3>
              <p style={{ marginTop: 12, color: 'var(--looko-fg-2)', fontSize: 12.5, lineHeight: 1.6 }}>
                {p.body_fr}
                <br />
                <span className="looko-mute">{p.body_en}</span>
              </p>
            </article>
          ))}
        </div>
      </section>

      {/* ========== 02 — NICHES ========== */}
      <section className="looko-section">
        <div className="looko-sec-head">
          <div>
            <p className="looko-sec-num">
              <b>02</b>&nbsp;&nbsp;/&nbsp;&nbsp;06
            </p>
          </div>
          <div>
            <h2 className="looko-sec-title">
              4 niches / 4 verticals
              <small>Archives · Dossiers · Confidences · Bureau</small>
            </h2>
          </div>
          <div style={{ textAlign: 'right' }}>
            <span className="looko-tag">Color tags</span>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
          }}
        >
          {niches.map((n, i) => (
            <article
              key={n.code}
              style={{
                padding: '48px 24px',
                borderRight: i === niches.length - 1 ? 'none' : '1px solid var(--looko-line)',
                minHeight: 240,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <p className="looko-sec-num">
                <b>{n.code}</b>&nbsp;&nbsp;NICHE
              </p>
              <div>
                <h3
                  style={{
                    fontFamily: 'var(--looko-display)',
                    fontSize: 34,
                    fontWeight: 500,
                    letterSpacing: '-0.02em',
                    margin: 0,
                    color: 'var(--looko-bone)',
                  }}
                >
                  {n.name}
                </h3>
                <p className="looko-mute" style={{ fontSize: 12, marginTop: 6 }}>
                  {n.fr} / {n.en}
                </p>
              </div>
              <span className={`looko-tag ${n.tag}`}>
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: 'currentColor',
                  }}
                  aria-hidden
                />
                {n.name}
              </span>
            </article>
          ))}
        </div>
      </section>

      {/* ========== 03 — CTA ========== */}
      <section className="looko-section">
        <div
          style={{
            padding: '80px 24px',
            display: 'grid',
            gridTemplateColumns: '1fr 2fr 1fr',
            alignItems: 'center',
            gap: 24,
          }}
        >
          <div>
            <p className="looko-sec-num">
              <b>03</b>&nbsp;&nbsp;/&nbsp;&nbsp;06
            </p>
          </div>
          <div style={{ textAlign: 'center' }}>
            <h2
              style={{
                fontFamily: 'var(--looko-display)',
                fontSize: 'clamp(28px, 4vw, 48px)',
                fontWeight: 500,
                letterSpacing: '-0.02em',
                margin: 0,
                color: 'var(--looko-bone)',
              }}
            >
              Prêt à produire ?<br />
              <span className="looko-mute" style={{ fontWeight: 300 }}>Ready to roll?</span>
            </h2>
            <div style={{ display: 'flex', gap: 10, marginTop: 32, justifyContent: 'center', flexWrap: 'wrap' }}>
              <Link href="/storyboards/new" className="looko-btn primary">
                Nouveau storyboard / New storyboard
                <span aria-hidden>→</span>
              </Link>
              <Link href="/dashboard" className="looko-btn">
                Dashboard
              </Link>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <span className="looko-tag on">
              <span className="looko-pulse" />
              Live
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
