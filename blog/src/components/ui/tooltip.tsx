import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { computePopoverPosition } from '../../hooks/popover';

export interface Props {
  title: string;
  description?: string;
  shortcut?: string;
  position?: 'top' | 'bottom' | 'left' | 'right';
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

export const Tooltip: React.FC<Props> = ({
  title,
  description,
  shortcut,
  position = 'top',
  children,
  className = '',
  style,
}) => {
  const tooltipId = useId();
  const [visible, setVisible] = useState(false);
  const [mode, setMode] = useState<'hover' | 'focus'>('hover');
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const hide = () => {
    clearTimer();
    setVisible(false);
  };

  const showHover = () => {
    if (!title.trim()) return;
    if (typeof window !== 'undefined' && window.matchMedia('(hover: none)').matches) return;
    clearTimer();
    timerRef.current = setTimeout(() => {
      const el = wrapperRef.current;
      if (el && el.matches(':hover')) {
        setMode('hover');
        setVisible(true);
      }
    }, 110);
  };

  useLayoutEffect(() => {
    if (!visible) return;
    const pos = computePopoverPosition(wrapperRef.current, bubbleRef.current, {
      placement: position,
      align: 'center',
      gap: 8,
      padding: 12,
      fallbackWidth: 210,
      fallbackHeight: 38,
    });
    if (!pos || !bubbleRef.current) {
      setVisible(false);
      return;
    }
    bubbleRef.current.style.setProperty('--tooltip-top', `${pos.top}px`);
    bubbleRef.current.style.setProperty('--tooltip-left', `${pos.left}px`);
  }, [visible, title, description, shortcut, position]);

  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || mode === 'hover') hide();
    };
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    window.addEventListener('blur', hide);
    return () => {
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
      window.removeEventListener('blur', hide);
    };
  }, [visible, mode]);

  useEffect(() => clearTimer, []);

  return (
    <div
      ref={wrapperRef}
      className={`daw-tooltip-wrapper ${className}`.trim()}
      style={style}
      onMouseEnter={showHover}
      onMouseLeave={hide}
      onPointerLeave={hide}
      onPointerDownCapture={hide}
      onClickCapture={hide}
      onFocusCapture={(e) => {
        if (!title.trim()) return;
        const target = e.target as HTMLElement | null;
        if (!target) return;
        try {
          if (!target.matches(':focus-visible')) return;
        } catch {
          return;
        }
        clearTimer();
        setMode('focus');
        setVisible(true);
      }}
      onBlurCapture={(e) => {
        const next = e.relatedTarget as Node | null;
        if (next && wrapperRef.current?.contains(next)) return;
        hide();
      }}
    >
      {children}
      {visible &&
        typeof document !== 'undefined' &&
        createPortal(
          <div ref={bubbleRef} id={tooltipId} className="daw-tooltip-bubble" role="tooltip">
            <div className="daw-tooltip-head">
              <span className="daw-tooltip-title">{title}</span>
              {shortcut && <kbd className="daw-tooltip-kbd">{shortcut}</kbd>}
            </div>
            {description && <div className="daw-tooltip-desc">{description}</div>}
          </div>,
          document.body,
        )}
    </div>
  );
};
