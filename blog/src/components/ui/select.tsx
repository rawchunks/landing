import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Popover } from './popover';

interface Context {
  value: string;
  onValueChange: (val: string) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
}

const SelectCtx = createContext<Context | null>(null);

export interface Props {
  value: string;
  onValueChange: (value: string) => void;
  children: React.ReactNode;
}

export function Select({ value, onValueChange, children }: Props) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  return (
    <SelectCtx.Provider value={{ value, onValueChange, open, setOpen, triggerRef }}>
      <div className="select-wrapper">{children}</div>
    </SelectCtx.Provider>
  );
}

export function SelectTrigger({
  className = '',
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const ctx = useContext(SelectCtx);
  if (!ctx) throw new Error('SelectTrigger must be used within Select');
  return (
    <button
      ref={ctx.triggerRef}
      type="button"
      {...props}
      aria-expanded={ctx.open}
      aria-haspopup="listbox"
      className={`select-trigger ${className}`.trim()}
      onClick={(e) => {
        props.onClick?.(e);
        if (!e.defaultPrevented) ctx.setOpen(!ctx.open);
      }}
      onKeyDown={(e) => {
        props.onKeyDown?.(e);
        if (!e.defaultPrevented && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
          e.preventDefault();
          if (!ctx.open) ctx.setOpen(true);
        }
      }}
    >
      <span className="select-field-label">{children}</span>
      <ChevronDown size={13} aria-hidden="true" />
    </button>
  );
}

export function SelectContent({
  sheetTitle,
  align = 'start',
  className = '',
  children,
}: {
  sheetTitle?: string;
  align?: 'start' | 'end' | 'center';
  className?: string;
  children: React.ReactNode;
}) {
  const ctx = useContext(SelectCtx);
  if (!ctx) throw new Error('SelectContent must be used within Select');
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!ctx.open) return;
    const frame = requestAnimationFrame(() => {
      const selected = listRef.current?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
      const first = listRef.current?.querySelector<HTMLElement>('[role="option"]');
      (selected ?? first)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [ctx.open]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(index + 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(index - 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  return (
    <Popover
      open={ctx.open}
      onClose={() => ctx.setOpen(false)}
      anchorRef={ctx.triggerRef}
      placement="bottom"
      align={align}
      matchAnchorWidth
      mobileSheet
      sheetTitle={sheetTitle}
      role="listbox"
      className={className}
      onKeyDown={handleKeyDown}
    >
      <div ref={listRef} className="select-list">
        {children}
      </div>
    </Popover>
  );
}

export function SelectItem({
  value,
  className = '',
  children,
}: {
  value: string;
  className?: string;
  children: React.ReactNode;
}) {
  const ctx = useContext(SelectCtx);
  if (!ctx) throw new Error('SelectItem must be used within Select');
  const selected = ctx.value === value;
  return (
    <div
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      className={`select-item ${selected ? 'select-item-selected' : ''} ${className}`.trim()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          ctx.onValueChange(value);
          ctx.setOpen(false);
          ctx.triggerRef.current?.focus({ preventScroll: true });
        }
      }}
      onClick={() => {
        ctx.onValueChange(value);
        ctx.setOpen(false);
      }}
    >
      {children}
    </div>
  );
}
