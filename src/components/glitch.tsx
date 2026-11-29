import React, { useEffect, useRef, useState } from 'react';
import { useStudio } from '../lib/studio';

export interface Props {
  text: string;
  id?: string;
  className?: string;
  as?: 'span' | 'h1' | 'h2' | 'p';
  tabIndex?: number;
  scrambleOnHover?: boolean;
}

const GLYPHS = '01/#_+-=[]*<>';

export const Glitch: React.FC<Props> = ({
  text,
  id,
  className = '',
  as: Tag = 'span',
  tabIndex,
  scrambleOnHover = false,
}) => {
  const { paused, reduced } = useStudio();
  const stop = paused || reduced;
  const [shown, setShown] = useState(text);
  const rafRef = useRef(0);

  const runDecode = () => {
    if (stop || document.hidden) {
      setShown(text);
      return;
    }
    cancelAnimationFrame(rafRef.current);
    const start = performance.now();
    const duration = Math.min(440, Math.max(220, text.length * 14));

    const step = (now: number) => {
      if (document.hidden) {
        setShown(text);
        return;
      }
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const locked = Math.floor(eased * text.length);

      let out = '';
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === ' ' || ch === '.' || ch === '\n' || i < locked) {
          out += ch;
        } else if (i < locked + 4) {
          out += GLYPHS[(i * 7 + Math.floor(now / 45)) % GLYPHS.length];
        } else {
          out += ch;
        }
      }
      setShown(out);

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        setShown(text);
      }
    };

    rafRef.current = requestAnimationFrame(step);
  };

  useEffect(() => {
    runDecode();
    return () => cancelAnimationFrame(rafRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, stop]);

  return (
    <Tag
      id={id}
      tabIndex={tabIndex}
      className={`glitch-text ${className}`.trim()}
      onMouseEnter={scrambleOnHover && !stop ? runDecode : undefined}
    >
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">{shown}</span>
    </Tag>
  );
};
