const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusableIn(node: HTMLElement): HTMLElement[] {
  return Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) =>
      element.getAttribute('aria-hidden') !== 'true' &&
      !element.hasAttribute('disabled'),
  );
}

/** Focus a control once its component is mounted. */
export function autofocus(node: HTMLElement): void {
  node.focus({ preventScroll: true });
}

/**
 * Keep Tab and Shift+Tab inside an active dialog. Listening on the document
 * also recovers focus if a click or a programmatic input focus lands behind
 * the modal.
 */
export function trapFocus(node: HTMLElement): { destroy(): void } {
  if (!node.hasAttribute('tabindex')) {
    node.tabIndex = -1;
  }

  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Tab') {
      return;
    }
    const focusable = focusableIn(node);
    if (focusable.length === 0) {
      event.preventDefault();
      node.focus({ preventScroll: true });
      return;
    }

    const active = document.activeElement;
    const index = focusable.indexOf(active as HTMLElement);
    if (event.shiftKey) {
      if (index <= 0) {
        event.preventDefault();
        focusable[focusable.length - 1].focus({ preventScroll: true });
      }
    } else if (index === -1 || index === focusable.length - 1) {
      event.preventDefault();
      focusable[0].focus({ preventScroll: true });
    }
  };

  document.addEventListener('keydown', onKeydown, true);
  return {
    destroy() {
      document.removeEventListener('keydown', onKeydown, true);
    },
  };
}
