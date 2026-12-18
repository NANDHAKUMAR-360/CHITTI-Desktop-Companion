import { useEffect, useState } from 'react';

export default function AnimatedCounter({ target, durationMs = 700, suffix = '', prefix = '' }) {
  const [value, setValue] = useState(0);

  useEffect(() => {
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (reducedMotion || durationMs <= 0) {
      setValue(target);
      return undefined;
    }

    let rafId = 0;
    const start = performance.now();

    function step(now) {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(Math.round(target * eased));
      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      }
    }

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [target, durationMs]);

  return (
    <span>
      {prefix}
      {value}
      {suffix}
    </span>
  );
}
