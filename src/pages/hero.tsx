import React from 'react';
import { BRANDING } from '../lib/theme';
import { Button } from '../components/button';
import { Field } from '../components/field';
import { Glitch } from '../components/glitch';
import { Core } from '../components/core';

export const Hero: React.FC<{ onExplore?: () => void }> = ({ onExplore }) => (
  <div className="hero-wrap">
    <Field />
    <div className="hero-layout section-content">
      <div className="hero-copy">
        <Glitch as="h1" text={BRANDING.tagline} scrambleOnHover />
        <p className="product-label">{BRANDING.slogan}</p>
        <p className="hero-description">
          Generate, isolate stems, rework any bar, and license music that you truly own.
        </p>
        <p className="manifesto">{BRANDING.manifesto}</p>
        <div className="hero-actions">
          <Button size="lg" href={BRANDING.appUrl}>Make music</Button>
          <a
            className="text-link"
            href="#studio"
            onClick={(e) => {
              if (onExplore) {
                e.preventDefault();
                onExplore();
              }
            }}
          >
            Enter studio
          </a>
        </div>
      </div>

      <div className="hero-core-slot">
        <Core />
      </div>
    </div>

    <a
      className="hero-next section-content"
      href="#studio"
      onClick={(e) => {
        if (onExplore) {
          e.preventDefault();
          onExplore();
        }
      }}
      aria-label="Scroll to interactive studio"
    >
      <svg width="16" height="22" viewBox="0 0 16 22" aria-hidden="true">
        <path d="M8 2v16m-5-5 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      </svg>
    </a>
  </div>
);
