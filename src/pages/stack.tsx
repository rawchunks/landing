import { useState } from 'react';
import { Tabs } from '../components/tabs';
import { BRANDING } from '../lib/theme';
import { useStudio } from '../lib/studio';
import { Button } from '../components/button';

const PRICES = [5, 15, 50] as const;

const ENDPOINTS = [
  { path: '/vibe', body: '{"prompt":"Late-night synth"}' },
  { path: '/generate', body: '{"mode":"master","steps":50}' },
  { path: '/edit', body: '{"start":15,"end":30}' },
  { path: '/isolate', body: '{"stems":4}' },
] as const;

export const Stack = () => {
  const { totalPublished } = useStudio();
  const [mobileTab, setMobileTab] = useState(0);
  const [price, setPrice] = useState<number>(5);
  const [epIdx, setEpIdx] = useState(0);

  const ep = ENDPOINTS[epIdx];

  return (
    <div className="section-content build-content">
      <div className="section-heading">
        <h2>Voices, publishing and APIs</h2>
        <p>Train a custom voice, license remixes, or build on our open endpoints.</p>
      </div>

      <div className="capability-tabs">
        <Tabs
          id="capabilities"
          label="Capabilities"
          items={['Voices', 'Market', 'APIs']}
          selected={mobileTab}
          onSelect={setMobileTab}
        />
      </div>

      <div className={`eco-grid selected-${mobileTab}`}>
        <article className="eco-card">
          <div className="eco-top">
            <span className="eco-marker" style={{ background: 'var(--primary)' }} />
            <h3>Custom voices</h3>
            <a className="text-link" href={`${BRANDING.docsUrl}/app/voices`}>Guide ↗</a>
          </div>
          <p>Upload a vocal reference or save a track&rsquo;s voice for Fast and Master generations.</p>
          <div className="voice-visual" aria-hidden="true">
            {[0.4, 0.8, 0.95, 0.58, 0.86, 0.48, 0.9, 0.66, 0.42, 0.76, 0.88, 0.54].map((h, i) => (
              <span key={i} className="formant-bar" style={{ transform: `scaleY(${h})`, animationDelay: `${i * 90}ms` }} />
            ))}
          </div>
        </article>

        <article className="eco-card">
          <div className="eco-top">
            <span className="eco-marker" style={{ background: 'var(--secondary)' }} />
            <h3>Publish &amp; earn</h3>
            <a className="text-link" href={`${BRANDING.appUrl}/market`}>
              {totalPublished > 0 ? `${totalPublished} live ↗` : 'Market ↗'}
            </a>
          </div>
          <p>Fixed remix license allocation in Market. 80% goes straight to the original creator.</p>
          <div className="split-widget">
            <div className="split-row">
              <div className="split-chips" role="group" aria-label="License price">
                {PRICES.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={`micro-chip ${price === p ? 'is-on' : ''}`}
                    onClick={() => setPrice(p)}
                  >
                    ${p}
                  </button>
                ))}
              </div>
              <span className="split-fig">
                ${(price * 0.8).toFixed(0)} / ${(price * 0.2).toFixed(0)}
              </span>
            </div>
            <div className="split-bar" aria-hidden="true">
              <span className="split-creator" />
              <span className="split-treasury" />
            </div>
          </div>
        </article>

        <article className="eco-card">
          <div className="eco-top">
            <span className="eco-marker" style={{ background: 'var(--accent)' }} />
            <h3>Developer APIs</h3>
            <a className="text-link" href={`${BRANDING.docsUrl}/dev/overview`}>Docs ↗</a>
          </div>
          <p>Generate, rework, separate stems, and manage saved voices from your own product.</p>
          <div className="api-box">
            <div className="split-chips" role="tablist" aria-label="API routes">
              {ENDPOINTS.map((item, i) => (
                <button
                  key={item.path}
                  type="button"
                  role="tab"
                  aria-selected={epIdx === i}
                  className={`micro-chip ${epIdx === i ? 'is-on' : ''}`}
                  onClick={() => setEpIdx(i)}
                >
                  {item.path.slice(1)}
                </button>
              ))}
            </div>
            <code className="api-line">
              <span className="code-method">POST</span> {ep.path} {ep.body}
            </code>
          </div>
        </article>
      </div>

      <div className="closing">
        <p>{BRANDING.manifesto}</p>
        <Button size="lg" href={BRANDING.appUrl}>Launch app</Button>
      </div>
    </div>
  );
};
