export type Side = 'top' | 'bottom' | 'left' | 'right';
export type Align = 'center' | 'start' | 'end';

export interface Options {
  placement?: Side;
  align?: Align;
  gap?: number;
  padding?: number;
  matchAnchorWidth?: boolean;
  fallbackWidth?: number;
  fallbackHeight?: number;
  viewport?: { width: number; height: number };
}

export interface Position {
  top: number;
  left: number;
  maxHeight: number;
  maxWidth: number;
  placement: Side;
  minWidth?: number;
}

export interface Rect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

export function computeRectPosition(
  rect: Rect,
  contentSize: { width: number; height: number },
  opts: Options = {},
): Position | null {
  if (rect.width === 0 && rect.height === 0) return null;

  const {
    placement = 'bottom',
    align = 'start',
    gap = 8,
    padding = 12,
    matchAnchorWidth = false,
    fallbackWidth = 220,
    fallbackHeight = 44,
    viewport = typeof window !== 'undefined'
      ? {
          width: window.visualViewport?.width ?? window.innerWidth,
          height: window.visualViewport?.height ?? window.innerHeight,
        }
      : { width: 1440, height: 900 },
  } = opts;

  const vw = Math.max(160, viewport.width);
  const vh = Math.max(160, viewport.height);
  const maxWidth = Math.max(120, vw - padding * 2);
  const rawWidth = Math.max(contentSize.width || fallbackWidth, matchAnchorWidth ? rect.width : 0);
  const width = Math.min(rawWidth, maxWidth);
  const height = contentSize.height || fallbackHeight;

  const spaceAbove = Math.max(0, rect.top - padding - gap);
  const spaceBelow = Math.max(0, vh - rect.bottom - padding - gap);
  const spaceLeft = Math.max(0, rect.left - padding - gap);
  const spaceRight = Math.max(0, vw - rect.right - padding - gap);

  let resolved: Side = placement;
  let top = 0;
  let left = 0;
  let maxHeight = Math.max(120, vh - padding * 2);

  if (placement === 'top' || placement === 'bottom') {
    if (placement === 'top' && height > spaceAbove && spaceBelow > spaceAbove) {
      resolved = 'bottom';
    } else if (placement === 'bottom' && height > spaceBelow && spaceAbove > spaceBelow) {
      resolved = 'top';
    }

    const availableVertical = resolved === 'top' ? spaceAbove : spaceBelow;
    maxHeight = Math.max(96, Math.min(vh - padding * 2, availableVertical));
    const effectiveHeight = Math.min(height, maxHeight);

    top = resolved === 'top' ? rect.top - effectiveHeight - gap : rect.bottom + gap;
    top = Math.max(padding, Math.min(top, vh - effectiveHeight - padding));

    if (align === 'center') left = rect.left + rect.width / 2 - width / 2;
    else if (align === 'end') left = rect.right - width;
    else left = rect.left;
    left = Math.max(padding, Math.min(left, vw - width - padding));
  } else {
    if (placement === 'left' && width > spaceLeft && spaceRight > spaceLeft) {
      resolved = 'right';
    } else if (placement === 'right' && width > spaceRight && spaceLeft > spaceRight) {
      resolved = 'left';
    }

    const effectiveHeight = Math.min(height, maxHeight);
    left = resolved === 'left' ? rect.left - width - gap : rect.right + gap;
    left = Math.max(padding, Math.min(left, vw - width - padding));

    if (align === 'center') top = rect.top + rect.height / 2 - effectiveHeight / 2;
    else if (align === 'end') top = rect.bottom - effectiveHeight;
    else top = rect.top;
    top = Math.max(padding, Math.min(top, vh - effectiveHeight - padding));
  }

  return {
    top: Math.round(top),
    left: Math.round(left),
    maxHeight: Math.round(maxHeight),
    maxWidth: Math.round(maxWidth),
    placement: resolved,
    minWidth: matchAnchorWidth ? Math.round(Math.min(rect.width, maxWidth)) : undefined,
  };
}

export function computePopoverPosition(
  anchor: HTMLElement | null,
  content: HTMLElement | null,
  opts: Options = {},
): Position | null {
  if (!anchor || !content) return null;
  const rect = anchor.getBoundingClientRect();
  return computeRectPosition(
    rect,
    { width: content.offsetWidth, height: content.offsetHeight },
    opts,
  );
}
