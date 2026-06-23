'use client';

import { motion, useInView } from 'framer-motion';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

/* ─── Data ─────────────────────────────────────────────── */

const niches = [
  { code: '01', name: 'Archives', fr: 'Archives historiques', en: 'Historic archives', tag: 'archives' },
  { code: '02', name: 'Dossiers', fr: 'Thrillers familiaux', en: 'Family thrillers', tag: 'dossiers' },
  { code: '03', name: 'Confidences', fr: 'Confidences pro', en: 'Professional confidences', tag: 'confidences' },
  { code: '04', name: 'Bureau', fr: 'Drames corporate', en: 'Corporate drama', tag: 'bureau' },
] as const;

const pillars = [
  {
    num: '01',
    title: 'Signature',
    body: 'Yeux rouges qui s\'ouvrent — rituel cinématique, intro de chaque rendu.',
  },
  {
    num: '02',
    title: 'Grille studio',
    body: '12 colonnes · base 8px · rayons 0–8px · marges monospace.',
  },
  {
    num: '03',
    title: 'RGAA / WCAG AA',
    body: 'Contrastes validés sur chaque token. Lecture longue confort.',
  },
  {
    num: '04',
    title: 'Pipeline vidéo',
    body: 'Storyboard → rendu → publication. Queue studio intégrée.',
  },
  {
    num: '05',
    title: '4 niches',
    body: 'Archives, Dossiers, Confidences, Bureau — tags de couleur.',
  },
  {
    num: '06',
    title: 'Motion',
    body: 'Easing cubic-bezier(.2,.8,.2,1) — 420ms signature.',
  },
];

const stats = [
  { value: '4', label: 'Niches' },
  { value: '420', label: 'ms Signature', suffix: 'ms' },
  { value: 'AA', label: 'WCAG 2.2' },
  { value: '∞', label: 'Créativité' },
];

/* ─── Animation variants ──────────────────────────────── */

const fadeUp = {
  hidden: { opacity: 0, y: 40 },
  visible: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: {
      delay: i * 0.1,
      duration: 0.7,
      ease: [0.2, 0.8, 0.2, 1] as const,
    },
  }),
};

const stagger = {
  hidden: {},
  visible: {
    transition: { staggerChildren: 0.08 },
  },
};

const scaleIn = {
  hidden: { opacity: 0, scale: 0.9 },
  visible: {
    opacity: 1,
    scale: 1,
    transition: { duration: 0.6, ease: [0.2, 0.8, 0.2, 1] as const },
  },
};

/* ─── Animated counter hook ────────────────────────────── */

function useCounter(end: number, duration = 2000, startCounting = false) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!startCounting) return;
    let start = 0;
    const step = end / (duration / 16);
    const timer = setInterval(() => {
      start += step;
      if (start >= end) {
        setCount(end);
        clearInterval(timer);
      } else {
        setCount(Math.floor(start));
      }
    }, 16);
    return () => clearInterval(timer);
  }, [end, duration, startCounting]);
  return count;
}

/* ─── Particles ────────────────────────────────────────── */

function Particles() {
  const [particles] = useState(() =>
    Array.from({ length: 20 }, (_, i) => ({
      id: i,
      left: `${(i * 5.1 + 3) % 100}%`,
      top: `${60 + (i * 2.3) % 40}%`,
      dur: `${5 + (i * 0.6) % 6}s`,
      delay: `${(i * 0.25) % 5}s`,
      dx: `${-30 + (i * 3.7) % 60}px`,
      size: `${1.5 + (i * 0.1) % 2}px`,
    }))
  );

  return (
    <div className="looko-particles">
      {particles.map((p) => (
        <div
          key={p.id}
          className="looko-particle"
          style={{
            left: p.left,
            top: p.top,
            width: p.size,
            height: p.size,
            animationDuration: p.dur,
            animationDelay: p.delay,
          } as React.CSSProperties}
        />
      ))}
    </div>
  );
}

/* ─── Section wrapper with scroll reveal ───────────────── */

function RevealSection({
  children,
  className,
  id,
}: {
  children: React.ReactNode;
  className?: string;
  id?: string;
}) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: '-80px' });

  return (
    <motion.section
      ref={ref}
      id={id}
      className={className}
      initial="hidden"
      animate={inView ? 'visible' : 'hidden'}
      variants={stagger}
    >
      {children}
    </motion.section>
  );
}

/* ─── Main page ────────────────────────────────────────── */

export default function HomePage() {
  const statsRef = useRef(null);
  const statsInView = useInView(statsRef, { once: true, margin: '-100px' });
  const counter420 = useCounter(420, 2000, statsInView);

  return (
    <>
      {/* ========== HERO ========== */}
      <section className="looko-hero" id="hero">
        <div className="looko-hero-bg" />
        <div className="looko-hero-grid" />
        <Particles />

        <motion.div
          className="looko-hero-content"
          initial="hidden"
          animate="visible"
          variants={stagger}
        >
          {/* Eyes signature — above badge */}
          <motion.div
            className="looko-hero-eyes"
            variants={scaleIn}
          >
            <div className="looko-eye-row">
              <div className="looko-eye" aria-hidden />
              <div className="looko-eye" aria-hidden />
            </div>
          </motion.div>

          {/* Badge */}
          <motion.div variants={fadeUp} custom={0}>
            <span className="looko-section-badge">
              <span className="looko-pulse" />
              Studio vidéo IA
            </span>
          </motion.div>

          {/* Title */}
          <motion.h1 className="looko-hero-title" variants={fadeUp} custom={1}>
            LOOKO<span className="dot">.</span>
          </motion.h1>

          <motion.p className="looko-hero-tagline" variants={fadeUp} custom={2}>
            — le studio qui regarde.
          </motion.p>

          <motion.p className="looko-hero-subtitle" variants={fadeUp} custom={3}>
            Production vidéo IA éditorialisée sur 4 niches.
            Chaque rendu s&apos;ouvre sur les yeux rouges — notre signature cinématique.
          </motion.p>

          {/* CTAs */}
          <motion.div className="looko-hero-cta" variants={fadeUp} custom={4}>
            <Link href="/dashboard" className="looko-btn primary looko-btn-shimmer">
              Entrer au studio
              <span aria-hidden>→</span>
            </Link>
            <Link href="/sign-up" className="looko-btn ghost">
              Créer un compte
            </Link>
          </motion.div>
        </motion.div>
      </section>

      {/* Glowing divider */}
      <div className="looko-divider" />

      {/* ========== STATS ========== */}
      <RevealSection className="looko-modern-section" id="stats">
        <motion.div
          ref={statsRef}
          className="looko-stats-grid"
          variants={fadeUp}
          custom={0}
        >
          {stats.map((s, i) => (
            <motion.div
              key={s.label}
              className="looko-stat-item"
              variants={fadeUp}
              custom={i}
            >
              <div className="looko-stat-value">
                {s.value === '420' ? counter420 : s.value}
              </div>
              <div className="looko-stat-label">{s.label}</div>
            </motion.div>
          ))}
        </motion.div>
      </RevealSection>

      <div className="looko-divider" />

      {/* ========== PILLARS ========== */}
      <RevealSection className="looko-modern-section" id="principes">
        <motion.div className="looko-modern-section-header" variants={fadeUp} custom={0}>
          <span className="looko-section-badge">01 / 03</span>
          <h2 className="looko-section-heading">
            Principes du studio
          </h2>
          <p className="looko-section-desc">
            Les 6 piliers qui définissent chaque production Looko.
          </p>
        </motion.div>

        <div className="looko-pillars-grid">
          {pillars.map((p, i) => (
            <motion.article
              key={p.num}
              className="glass-card looko-pillar-card"
              variants={fadeUp}
              custom={i}
            >
              <div className="looko-pillar-num">{p.num}</div>
              <h3 className="looko-pillar-title">{p.title}</h3>
              <p className="looko-pillar-body">{p.body}</p>
            </motion.article>
          ))}
        </div>
      </RevealSection>

      <div className="looko-divider" />

      {/* ========== NICHES ========== */}
      <RevealSection className="looko-modern-section" id="niches">
        <motion.div className="looko-modern-section-header" variants={fadeUp} custom={0}>
          <span className="looko-section-badge">02 / 03</span>
          <h2 className="looko-section-heading">
            4 niches éditoriales
          </h2>
          <p className="looko-section-desc">
            Archives · Dossiers · Confidences · Bureau — chaque niche a sa couleur, son ton, son identité.
          </p>
        </motion.div>

        <div className="looko-niches-grid">
          {niches.map((n, i) => (
            <motion.article
              key={n.code}
              className={`glass-card looko-niche-card ${n.tag}`}
              variants={fadeUp}
              custom={i}
            >
              <div className="looko-niche-code">
                <b>{n.code}</b>&nbsp;&nbsp;NICHE
              </div>
              <div>
                <h3 className="looko-niche-name">{n.name}</h3>
                <p className="looko-niche-desc">
                  {n.fr}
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
            </motion.article>
          ))}
        </div>
      </RevealSection>

      <div className="looko-divider" />

      {/* ========== CTA FINAL ========== */}
      <RevealSection className="looko-cta-modern" id="cta">
        <motion.div variants={fadeUp} custom={0}>
          <span className="looko-section-badge">
            <span className="looko-pulse" />
            Prêt ?
          </span>
        </motion.div>

        <motion.h2 className="looko-cta-title" variants={fadeUp} custom={1}>
          Prêt à produire ?
        </motion.h2>

        <motion.p
          className="looko-section-desc"
          style={{ margin: '20px auto 0' }}
          variants={fadeUp}
          custom={2}
        >
          Créez votre premier storyboard et laissez le studio faire le reste.
        </motion.p>

        <motion.div
          className="looko-hero-cta"
          style={{ marginTop: 36 }}
          variants={fadeUp}
          custom={3}
        >
          <Link href="/storyboards/new" className="looko-btn primary looko-btn-shimmer">
            Nouveau storyboard
            <span aria-hidden>→</span>
          </Link>
          <Link href="/dashboard" className="looko-btn ghost">
            Dashboard
          </Link>
        </motion.div>
      </RevealSection>
    </>
  );
}
