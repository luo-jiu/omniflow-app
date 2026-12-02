import { getNumberFormatter } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';

interface PdfPageJumpProps {
  page: number;
  total: number;
  active: boolean;
  onJump: (page: number) => void;
}

export default function PdfPageJump({ page, total, active, onJump }: PdfPageJumpProps) {
  const { locale, t } = useI18n();
  const formatNumber = getNumberFormatter(locale);
  const [editing, setEditing] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreFocusRef = useRef(false);
  const available = active && total > 0;
  const showInput = editing && available;
  const pageWidth = { width: `${Math.max(2, formatNumber.format(total).length)}ch` };

  useLayoutEffect(() => {
    if (!available) {
      restoreFocusRef.current = false;
      setEditing(false);
    } else if (showInput) {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (restoreFocusRef.current) {
      restoreFocusRef.current = false;
      triggerRef.current?.focus();
    }
  }, [available, showInput]);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (input?.validity?.customError) {
      input.setCustomValidity(t('viewer.pdf.jumpInvalid', { total }));
      input.reportValidity();
    }
  }, [t, total]);

  function finishEditing() {
    restoreFocusRef.current = true;
    setEditing(false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = inputRef.current;
    if (!input) return;
    const text = input.value.trim();
    const targetPage = Number(text);
    if (!/^\d+$/.test(text) || targetPage < 1 || targetPage > total) {
      input.setCustomValidity(t('viewer.pdf.jumpInvalid', { total }));
      input.reportValidity();
      return;
    }
    finishEditing();
    onJump(targetPage);
  }

  const pageTotal = <span className="page-total">/ {total > 0 ? formatNumber.format(total) : '–'}</span>;

  return (
    <div className="page-jump">
      <button
        ref={triggerRef}
        type="button"
        className="page-position"
        title={t('viewer.pdf.jump')}
        aria-label={total > 0 ? t('viewer.pdf.jumpPosition', { page, total }) : t('viewer.pdf.jump')}
        aria-expanded={showInput}
        disabled={!available}
        onClick={() => setEditing(true)}
      >
        <span className="page-current" style={pageWidth}>{total > 0 ? formatNumber.format(page) : '–'}</span>
        {pageTotal}
      </button>
      {showInput && (
        <form className="page-position page-editor" onSubmit={submit}>
          <input
            ref={inputRef}
            className="page-current"
            style={pageWidth}
            type="text"
            inputMode="numeric"
            enterKeyHint="go"
            autoComplete="off"
            aria-label={t('viewer.pdf.jumpRange', { total })}
            defaultValue={page}
            onChange={(event) => event.currentTarget.setCustomValidity('')}
            onBlur={() => setEditing(false)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.stopPropagation();
              finishEditing();
            }}
          />
          {pageTotal}
        </form>
      )}
    </div>
  );
}
