import { useEffect, useRef, useState } from 'preact/hooks';

/** What a button unfolds. Escape, a click elsewhere or leaving it with Tab fold it again. */
export function useFold<Box extends HTMLElement>() {
  const [isOpen, setOpen] = useState(false);
  const box = useRef<Box>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    const closeOutside = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside, true);
    document.addEventListener('focusin', closeOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true);
      document.removeEventListener('focusin', closeOutside);
    };
  }, [isOpen]);
  const close = () => {
    opener.current?.focus();
    setOpen(false);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!isOpen || e.key !== 'Escape') return;
    e.stopPropagation();
    close();
  };
  return { isOpen, setOpen, close, box, opener, onKeyDown };
}
