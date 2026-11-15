import React, { useEffect, useRef, useState } from 'react';
import { useStudio } from '../lib/studio';

export interface Props {
  text: string;
  className?: string;
  as?: 'span' | 'h1' | 'h2' | 'p';
  scrambleOnHover?: boolean;
}

const GLYPHS = '01/#_+-=[]*<>';

export const Glitch: React.FC<Props> = ({
  text,
  className = '',
  as: Tag = 'span',
  scrambleOnHover = false,
}) => {
  const { paused } = useStudio();
  const [shown, setShown] = useState(text);
  const frameRef = useRef(0);

  const runDecode = () => {
    if (paused) {
      setShown(text);
      return;
    }
    cancelAnimationFrame(frameRef.current);
    const start = performance.now();
    const duration = Math.min(540, Math.max(260, text.length * 10));

    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const locked = Math.floor(eased * text.length);

      let out = '';
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === ' ' || ch === '.' || ch === '\n' || i < locked) {
          out += ch;
        } else if (i < locked + 5) {
          out += GLYPHS[(i * 7 + Math.floor(now / 45)) % GLYPHS.length];
        } else {
          out += ch;
        }
      }
      setShown(out);

      if (progress < 1) {
        frameRef.current = requestAnimationFrame(step);
      } else {
        setShown(text);
      }
    };

    frameRef.current = requestAnimationFrame(step);
  };

  useEffect(() => {
    runDecode();
    return () => cancelAnimationFrame(frameRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, paused]);

  return (
    <Tag
      className={`glitch-text ${className}`}
      data-text={text}
      onMouseEnter={scrambleOnHover ? runDecode : undefined}
    >
      {shown}
    </Tag>
  );
};
