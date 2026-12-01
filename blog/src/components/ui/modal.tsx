import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Button } from './button';
import { Tooltip } from './tooltip';

export interface Props {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  headerMeta?: React.ReactNode;
  children: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

export const Modal: React.FC<Props> = ({
  isOpen,
  onClose,
  title,
  headerMeta,
  children,
  size = 'md',
  className = '',
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      closeRef.current();
    };

    dialog.addEventListener('close', handleClose);

    // Safari fallback where closedby="any" is unsupported: require press & release outside dialog rect
    let removeBackdropFallback: (() => void) | undefined;
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onDown = (e: PointerEvent) => {
        pressedOutside = outside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && outside(e) && dialog.open) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onDown);
      dialog.addEventListener('pointerup', onUp);
      removeBackdropFallback = () => {
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      removeBackdropFallback?.();
    };
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className={`modal-dialog modal-size-${size} ${className}`.trim()}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="modal-inner-card">
        <div className={`modal-header-row ${headerMeta ? 'has-header-meta' : ''}`.trim()}>
          <h1 id={titleId} className="modal-title-text">
            {title}
          </h1>
          {headerMeta && <div className="modal-header-meta">{headerMeta}</div>}
          <Tooltip title="Close" shortcut="ESC" position="bottom">
            <Button variant="ghost" size="xs" onClick={onClose} aria-label="Close dialog">
              <X size={14} />
            </Button>
          </Tooltip>
        </div>
        <div className="modal-body-wrap">{children}</div>
      </div>
    </dialog>,
    document.body,
  );
};
