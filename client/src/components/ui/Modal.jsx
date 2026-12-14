import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { translate } from '../../i18n/index.jsx';

const SIZES = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl', full: 'max-w-6xl' };

/** Hook: Escape closes, focus moves into the dialog and is trapped there, and returns on close. */
export function useDialogFocus(open, onClose, ref) {
  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement;
    const node = ref.current;
    const focusables = () => node?.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])') || [];
    (node?.querySelector('[data-autofocus]') || focusables()[0] || node)?.focus();

    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (e.key === 'Tab') {
        const items = [...focusables()].filter((el) => !el.disabled);
        if (!items.length) return;
        const first = items[0];
        const last = items.at(-1);
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [open, onClose, ref]);
}

/**
 * Hook for small popovers (menus, the invitations bell): returns [open, setOpen, ref].
 * Clicking outside `ref` or pressing Escape closes it.
 */
export function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return [open, setOpen, ref];
}

export function Modal({ open, onClose, title, description, size = 'md', children, footer }) {
  const ref = useRef(null);
  const titleId = useId();
  useDialogFocus(open, onClose, ref);
  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div className="absolute inset-0 animate-fade-in bg-forest-950/40 backdrop-blur-[2px]" onClick={onClose} aria-hidden />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`relative flex max-h-[92vh] w-full ${SIZES[size]} animate-scale-in flex-col rounded-t-2xl bg-white shadow-lift sm:rounded-2xl dark:bg-forest-900`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-forest-900/8 px-6 py-4 dark:border-white/10">
          <div>
            <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
            {description && <p className="muted mt-0.5 text-sm">{description}</p>}
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 hover:bg-forest-900/5 dark:hover:bg-white/10" aria-label={translate('common.closeDialog')}>
            <X className="size-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-forest-900/8 px-6 py-4 dark:border-white/10">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/** Small yes/no confirmation dialog. */
export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel = translate('common.delete'), loading }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={(
        <>
          <button type="button" className="h-10 rounded-xl px-4 text-sm font-medium hover:bg-forest-900/5" onClick={onClose}>{translate('common.cancel')}</button>
          <button type="button" disabled={loading} className="h-10 rounded-xl bg-red-600 px-4 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60" onClick={onConfirm}>
            {loading ? translate('common.pleaseWait') : confirmLabel}
          </button>
        </>
      )}
    >
      <p className="text-sm">{message}</p>
    </Modal>
  );
}
