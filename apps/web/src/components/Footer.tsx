'use client';

import Link from 'next/link';
import { Github, Twitter, Linkedin, Youtube } from 'lucide-react';
import { useEffect, useState } from 'react';

const Footer = () => {
  const [year, setYear] = useState<number | string>('2024');

  useEffect(() => {
    setYear(new Date().getFullYear());
  }, []);
  return (
    <footer className="looko-footer">
      <div className="looko-footer-grid">
        {/* Brand column */}
        <div>
          <Link href="/" className="looko-footer-brand">
            LOOK<span style={{ color: 'var(--looko-red)' }}>.</span>
          </Link>
          <p className="looko-footer-desc">
            Studio de production vidéo IA éditorialisée.
            4 niches. 1 signature cinématique. Chaque rendu
            s&apos;ouvre sur les yeux rouges.
          </p>
          <div className="looko-footer-socials" style={{ marginTop: 20 }}>
            <a href="https://twitter.com" target="_blank" rel="noopener noreferrer" aria-label="Twitter">
              <Twitter size={16} />
            </a>
            <a href="https://linkedin.com" target="_blank" rel="noopener noreferrer" aria-label="LinkedIn">
              <Linkedin size={16} />
            </a>
            <a href="https://github.com" target="_blank" rel="noopener noreferrer" aria-label="GitHub">
              <Github size={16} />
            </a>
            <a href="https://youtube.com" target="_blank" rel="noopener noreferrer" aria-label="YouTube">
              <Youtube size={16} />
            </a>
          </div>
        </div>

        {/* Studio */}
        <div>
          <h4 className="looko-footer-heading">Studio</h4>
          <nav>
            <Link href="/dashboard" className="looko-footer-link">Dashboard</Link>
            <Link href="/storyboards/new" className="looko-footer-link">Nouveau storyboard</Link>
            <Link href="/about" className="looko-footer-link">À propos</Link>
          </nav>
        </div>

        {/* Niches */}
        <div>
          <h4 className="looko-footer-heading">Niches</h4>
          <nav>
            <span className="looko-footer-link" style={{ color: 'var(--looko-n-archives)' }}>Archives</span>
            <span className="looko-footer-link" style={{ color: 'var(--looko-n-dossiers)' }}>Dossiers</span>
            <span className="looko-footer-link" style={{ color: 'var(--looko-n-confidences)' }}>Confidences</span>
            <span className="looko-footer-link" style={{ color: 'var(--looko-n-bureau)' }}>Bureau</span>
          </nav>
        </div>

        {/* Legal */}
        <div>
          <h4 className="looko-footer-heading">Légal</h4>
          <nav>
            <Link href="/login" className="looko-footer-link">Politique de confidentialité</Link>
            <Link href="/terms" className="looko-footer-link">Conditions d&apos;utilisation</Link>
            <Link href="/changelog" className="looko-footer-link">Changelog</Link>
          </nav>
        </div>
      </div>

      {/* Bottom bar */}
      <div className="looko-footer-bottom">
        <span>
          © {year} LOOK<span style={{ color: 'var(--looko-red)' }}>.</span> — Tous droits réservés.
        </span>
        <span style={{ letterSpacing: '0.14em', textTransform: 'uppercase' }}>
          V0.1 · Studio IA
        </span>
      </div>
    </footer>
  );
};

export default Footer;
