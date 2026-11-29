import React from 'react';
import { BRANDING } from '../lib/theme';

export const Footer: React.FC = () => (
  <footer className="footer" data-ui>
    <div className="footer-brand">
      <img
        src="/brand-assets/previews/icon.webp"
        width="24"
        height="24"
        alt=""
        decoding="async"
        className="footer-icon"
      />
      <span>© 2026 Rawchunks</span>
    </div>
    <nav className="footer-nav" aria-label="Footer">
      <a href={BRANDING.blogUrl}>Blog</a>
      <a href={BRANDING.docsUrl}>Docs</a>
      <a href={BRANDING.githubUrl} target="_blank" rel="noreferrer">GitHub</a>
      <a href="/brand">Brand</a>
    </nav>
  </footer>
);
