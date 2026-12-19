import React, { useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';

interface SwipeableNotificationItemProps {
  children: React.ReactNode;
  onDismiss: () => void | Promise<void>;
  dismissLabel?: string;
  disabled?: boolean;
}

export const SwipeableNotificationItem: React.FC<SwipeableNotificationItemProps> = ({
  children,
  onDismiss,
  dismissLabel = 'Eliminar',
  disabled = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const draggingHorizontalRef = useRef(false);
  const didSwipeMoveRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);

  const [offsetX, setOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);

  const triggerDismiss = () => {
    if (isLeaving || disabled) return;
    const width = containerRef.current?.offsetWidth || 300;
    setIsDragging(false);
    setIsLeaving(true);
    setOffsetX(-(width + 24));
    window.setTimeout(() => {
      void onDismiss();
    }, 180);
  };

  const resetSwipeState = () => {
    startXRef.current = null;
    startYRef.current = null;
    draggingHorizontalRef.current = false;
    activePointerIdRef.current = null;
    setIsDragging(false);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || isLeaving) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    draggingHorizontalRef.current = false;
    didSwipeMoveRef.current = false;
    activePointerIdRef.current = e.pointerId;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (
      disabled ||
      isLeaving ||
      startXRef.current === null ||
      startYRef.current === null ||
      activePointerIdRef.current !== e.pointerId
    ) {
      return;
    }

    const dx = e.clientX - startXRef.current;
    const dy = e.clientY - startYRef.current;

    if (!draggingHorizontalRef.current) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        resetSwipeState();
        return;
      }
      if (dx < -8 && Math.abs(dx) > Math.abs(dy) * 1.1) {
        draggingHorizontalRef.current = true;
        didSwipeMoveRef.current = true;
        setIsDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore if capture is unsupported
        }
      } else {
        return;
      }
    }

    if (draggingHorizontalRef.current) {
      const width = containerRef.current?.offsetWidth || 300;
      const clamped = Math.max(-width, Math.min(0, dx));
      setOffsetX(clamped);
    }
  };

  const finishPointerDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    const wasDragging = draggingHorizontalRef.current;
    const width = containerRef.current?.offsetWidth || 280;
    const threshold = -Math.max(68, width * 0.28);

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    resetSwipeState();

    if (wasDragging) {
      if (offsetX <= threshold) {
        triggerDismiss();
      } else {
        setOffsetX(0);
      }
    } else if (offsetX !== 0) {
      setOffsetX(0);
    }

    window.setTimeout(() => {
      didSwipeMoveRef.current = false;
    }, 60);
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (didSwipeMoveRef.current) {
      e.preventDefault();
      e.stopPropagation();
      didSwipeMoveRef.current = false;
    }
  };

  const showDeleteBehind = offsetX < -4 || isLeaving;

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden rounded-lg transition-[max-height,opacity,margin] duration-200 ${
        isLeaving ? 'opacity-0 max-h-0' : 'opacity-100 max-h-[520px]'
      }`}
    >
      {/* Revealed Delete Background when swiping left */}
      <div
        aria-hidden={!showDeleteBehind}
        className={`absolute inset-0 rounded-lg bg-red-600 text-white flex items-center justify-end pr-3.5 gap-1.5 text-[11px] font-bold transition-opacity ${
          showDeleteBehind ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <Trash2 className="w-4 h-4 shrink-0" />
        <span>{dismissLabel}</span>
      </div>

      {/* Foreground Draggable Notification Surface */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointerDrag}
        onPointerCancel={finishPointerDrag}
        onClickCapture={handleClickCapture}
        style={{
          transform: `translateX(${offsetX}px)`,
          transition: isDragging
            ? 'none'
            : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="relative z-10 touch-pan-y select-none"
      >
        {children}
      </div>
    </div>
  );
};
