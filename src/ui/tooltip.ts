import { positionPopover } from './usePopoverPosition';
import styles from './Button.module.css';

let bubble: HTMLElement | null = null;
let owner: Element | null = null;

function hide(): void {
  bubble?.remove();
  bubble = null;
  owner = null;
  document.removeEventListener('scroll', hide, true);
}

function show(button: HTMLElement): void {
  const name = button.getAttribute('aria-label');
  if (!name || owner === button || !window.matchMedia('(hover: hover)').matches) return;
  hide();
  bubble = document.createElement('div');
  bubble.className = styles.tip ?? '';
  bubble.textContent = name;
  bubble.setAttribute('aria-hidden', 'true');
  bubble.setAttribute('popover', 'manual');
  (button.closest('dialog') ?? document.body).append(bubble);
  owner = button;
  positionPopover(bubble, button, { align: 'center', gap: 6 });
  document.addEventListener('scroll', hide, true);
}

export function attachTooltip(button: HTMLElement): () => void {
  const enter = (e: PointerEvent) => { if (e.pointerType !== 'touch') show(button); };
  const focus = () => { if (button.matches(':focus-visible')) show(button); };
  const leave = () => { if (owner === button) hide(); };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') leave(); };
  button.addEventListener('pointerenter', enter);
  button.addEventListener('pointerleave', leave);
  button.addEventListener('focus', focus);
  button.addEventListener('blur', leave);
  button.addEventListener('keydown', key);
  button.addEventListener('click', leave);
  return () => {
    button.removeEventListener('pointerenter', enter);
    button.removeEventListener('pointerleave', leave);
    button.removeEventListener('focus', focus);
    button.removeEventListener('blur', leave);
    button.removeEventListener('keydown', key);
    button.removeEventListener('click', leave);
    leave();
  };
}
