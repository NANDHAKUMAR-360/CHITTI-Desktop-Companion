import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SLIDES_META } from './data/presentationContent';
import PresentationLayout from './PresentationLayout';
import Slide01Intro from './slides/Slide01Intro';
import Slide02Problem from './slides/Slide02Problem';
import Slide03Solution from './slides/Slide03Solution';
import Slide04Hardware from './slides/Slide04Hardware';
import Slide05Working from './slides/Slide05Working';
import Slide06Applications from './slides/Slide06Applications';
import Slide07Architecture from './slides/Slide07Architecture';
import Slide08Dashboard from './slides/Slide08Dashboard';
import Slide09Testing from './slides/Slide09Testing';
import Slide08Future from './slides/Slide08Future';
import './styles/presentation.css';

const SLIDE_COMPONENTS = [
  Slide01Intro,
  Slide02Problem,
  Slide03Solution,
  Slide04Hardware,
  Slide05Working,
  Slide06Applications,
  Slide07Architecture,
  Slide08Dashboard,
  Slide09Testing,
  Slide08Future
];

export default function PresentationEngine() {
  const navigate = useNavigate();
  const stageRef = useRef(null);
  const touchStartRef = useRef(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(() => Boolean(document.fullscreenElement));
  const [showNotes, setShowNotes] = useState(false);
  const [showThumbnails, setShowThumbnails] = useState(false);

  const goNext = useCallback(() => {
    setCurrentIndex((i) => Math.min(SLIDES_META.length - 1, i + 1));
  }, []);

  const goPrev = useCallback(() => {
    setCurrentIndex((i) => Math.max(0, i - 1));
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        const target = stageRef.current || document.documentElement;
        if (target.requestFullscreen) {
          await target.requestFullscreen();
        }
      } else if (document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Gracefully keep full-viewport stage if browser blocks fullscreen API
    }
  }, []);

  const exitPresentation = useCallback(async () => {
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen exit errors
    }
    navigate('/overview');
  }, [navigate]);

  useEffect(() => {
    function onFsChange() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    function handleKeyDown(e) {
      const target = e.target;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'Home') {
        e.preventDefault();
        setCurrentIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setCurrentIndex(SLIDES_META.length - 1);
      } else if (e.key === 'Escape') {
        if (!document.fullscreenElement) {
          exitPresentation();
        }
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        setShowNotes((s) => !s);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [exitPresentation, goNext, goPrev, toggleFullscreen]);

  function handleTouchStart(e) {
    if (e.touches.length !== 1) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY
    };
  }

  function handleTouchEnd(e) {
    if (!touchStartRef.current || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0) goNext();
      else goPrev();
    }
  }

  const ActiveSlide = SLIDE_COMPONENTS[currentIndex];

  return (
    <PresentationLayout
      stageRef={stageRef}
      slides={SLIDES_META}
      currentIndex={currentIndex}
      isFullscreen={isFullscreen}
      showNotes={showNotes}
      showThumbnails={showThumbnails}
      onSelectSlide={setCurrentIndex}
      onPrev={goPrev}
      onNext={goNext}
      onToggleFullscreen={toggleFullscreen}
      onToggleNotes={() => setShowNotes((s) => !s)}
      onToggleThumbnails={() => setShowThumbnails((s) => !s)}
      onExitPresentation={exitPresentation}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <ActiveSlide onNavigateSlide={setCurrentIndex} />
    </PresentationLayout>
  );
}
