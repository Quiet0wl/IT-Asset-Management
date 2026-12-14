import { useEffect, useLayoutEffect, type RefObject } from 'react';

const EDGE = 8;

export interface PopoverPlacement {
  align?: 'start' | 'end' | 'center';
  direction?: 'down' | 'up';
  gap?: number;
  minWidth?: number;
  maxHeight?: number;
}

interface Box { left: number; right: number; top: number; bottom: number }
interface Size { width: number; height: number }

export interface PopoverPlace {
  left: number;
  top: number;
  up: boolean;
  maxHeight: number;
}

export function placePopover(button: Box, size: Size, screen: Size, rtl: boolean, { align = 'start', direction = 'down', gap = 4, maxHeight = Infinity }: PopoverPlacement = {}): PopoverPlace {
  const height = Math.min(size.height, maxHeight);
  const below = screen.height - button.bottom - gap - EDGE;
  const above = button.top - gap - EDGE;
  const up = direction === 'up' ? above >= height || above >= below : below < height && above > below;
  const wanted = align === 'center' ? (button.left + button.right - size.width) / 2 : (align === 'start') !== rtl ? button.left : button.right - size.width;
  return {
    left: Math.max(EDGE, Math.min(wanted, screen.width - size.width - EDGE)),
    top: up ? button.top - gap : button.bottom + gap,
    up,
    maxHeight: Math.max(0, Math.min(maxHeight, up ? above : below)),
  };
}

function showOnTop(popover: HTMLElement): void {
  if (typeof popover.showPopover === 'function' && !popover.matches(':popover-open')) popover.showPopover();
}

export function positionPopover(popover: HTMLElement, button: Element, placement: PopoverPlacement): void {
  showOnTop(popover);
  const screen = { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight };
  const box = button.getBoundingClientRect();
  const { style } = popover;
  style.left = '0';
  style.top = '0';
  style.maxWidth = `${screen.width - 2 * EDGE}px`;
  if (placement.minWidth !== undefined) style.width = `${Math.min(Math.max(box.width, placement.minWidth), screen.width - 2 * EDGE)}px`;
  const place = placePopover(box, { width: popover.offsetWidth, height: popover.offsetHeight }, screen, getComputedStyle(button).direction === 'rtl', placement);
  style.left = `${place.left}px`;
  style.top = `${place.top}px`;
  style.translate = place.up ? '0 -100%' : '';
  style.maxHeight = `${place.maxHeight}px`;
}

export function usePopoverPosition(open: boolean, button: RefObject<Element | null>, popover: RefObject<HTMLElement | null>, onAway: () => void, placement: PopoverPlacement | null): void {
  useLayoutEffect(() => {
    if (!open || !popover.current || !button.current) return;
    if (placement) positionPopover(popover.current, button.current, placement);
    else showOnTop(popover.current);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const scrolled = (e: Event) => { if (!popover.current?.contains(e.target as Node)) onAway(); };
    document.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', onAway);
    return () => {
      document.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', onAway);
    };
  }, [open, onAway]);
}
