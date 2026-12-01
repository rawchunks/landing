interface EscapeOwner {
  priority: number;
  close: () => void;
}

const owners: EscapeOwner[] = [];

function onKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
  const owner = owners.reduce<EscapeOwner | undefined>(
    (top, item) => (!top || item.priority >= top.priority ? item : top),
    undefined,
  );
  if (!owner) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  owner.close();
}

export function ownEscape(close: () => void, priority: number): () => void {
  const owner: EscapeOwner = { close, priority };
  if (typeof window !== 'undefined' && owners.length === 0) {
    window.addEventListener('keydown', onKeyDown);
  }
  owners.push(owner);
  return () => {
    const index = owners.indexOf(owner);
    if (index >= 0) owners.splice(index, 1);
    if (typeof window !== 'undefined' && owners.length === 0) {
      window.removeEventListener('keydown', onKeyDown);
    }
  };
}

export function createImeGuard() {
  let lastCompositionEndAt: number | null = null;
  return {
    onCompositionEnd: (event: { timeStamp: number }) => {
      lastCompositionEndAt = event.timeStamp;
    },
    isComposing: (event: { nativeEvent?: { isComposing?: boolean }; timeStamp: number }) => {
      if (event.nativeEvent?.isComposing) return true;
      return (
        lastCompositionEndAt !== null &&
        Math.abs(event.timeStamp - lastCompositionEndAt) < 50
      );
    },
  };
}
