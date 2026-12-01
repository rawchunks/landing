import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export interface Notice {
  id: number;
  kind: 'ok' | 'err' | 'info';
  text: string;
}

export const ToastStack: React.FC<{
  items: Notice[];
  onDismiss: (id: number) => void;
}> = ({ items, onDismiss }) => {
  if (items.length === 0) return null;
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {items.map((item) => (
        <div
          key={item.id}
          className={`toast-item ${item.kind === 'err' ? 'is-error' : item.kind === 'info' ? 'is-info' : ''}`.trim()}
        >
          {item.kind === 'err' ? (
            <AlertCircle size={15} />
          ) : item.kind === 'info' ? (
            <Info size={15} />
          ) : (
            <CheckCircle2 size={15} />
          )}
          <span>{item.text}</span>
          <button
            type="button"
            className="toast-close"
            onClick={() => onDismiss(item.id)}
            aria-label="Dismiss notification"
          >
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
};
