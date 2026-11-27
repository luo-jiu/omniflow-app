import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';

interface PdfPageJumpProps {
  page: number;
  total: number;
  active: boolean;
  onJump: (page: number) => void;
}

export default function PdfPageJump({ page, total, active, onJump }: PdfPageJumpProps) {
  const [editing, setEditing] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreFocusRef = useRef(false);
  const available = active && total > 0;
  const showInput = editing && available;
  const pageWidth = { width: `${Math.max(2, String(total).length)}ch` };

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
      input.setCustomValidity(`请输入 1 到 ${total} 之间的整数`);
      input.reportValidity();
      return;
    }
    finishEditing();
    onJump(targetPage);
  }

  const pageTotal = <span className="page-total">/ {total || '–'}</span>;

  return (
    <div className="page-jump">
      <button
        ref={triggerRef}
        type="button"
        className="page-position"
        title="跳转页码"
        aria-label={total > 0 ? `跳转页码，第 ${page} 页，共 ${total} 页` : '跳转页码'}
        aria-expanded={showInput}
        disabled={!available}
        onClick={() => setEditing(true)}
      >
        <span className="page-current" style={pageWidth}>{total > 0 ? page : '–'}</span>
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
            aria-label={`目标页码，1 到 ${total} 页`}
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
