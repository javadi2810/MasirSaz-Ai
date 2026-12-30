import { useEffect, useState } from 'react';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Keeps modal DOM mounted briefly during exit animation using compositor-only
 * opacity/transform classes, and unmounts immediately when reduced motion is active.
 */
export function useAnimatedModal(open: boolean, exitMs = 150) {
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setClosing(false);
      return;
    }

    if (!rendered) return;

    if (prefersReducedMotion()) {
      setClosing(false);
      setRendered(false);
      return;
    }

    setClosing(true);
    const timer = window.setTimeout(() => {
      setClosing(false);
      setRendered(false);
    }, exitMs);

    return () => window.clearTimeout(timer);
  }, [open, rendered, exitMs]);

  return {
    rendered,
    closing,
    backdropClass: closing ? 'animate-backdrop-out' : 'animate-backdrop-in',
    dialogClass: closing ? 'animate-modal-out' : 'animate-modal-in',
  };
}
