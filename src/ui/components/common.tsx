import { useEffect, useRef, useState } from 'react';
import { COLOR_HEX, type PlayerColor } from '../../engine/data/colors';
import { initial } from '../format';
import { Icon, type IconName } from '../icons';
import { getState, setState, useApp } from '../store';

export function IconButton({
  icon,
  label,
  onClick,
  className,
  disabled,
  size = 22,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  className?: string;
  disabled?: boolean;
  size?: number;
}) {
  return (
    <button type="button" className={`icon-btn ${className ?? ''}`} aria-label={label} title={label} onClick={onClick} disabled={disabled}>
      <Icon name={icon} size={size} />
    </button>
  );
}

export function Button({
  children,
  onClick,
  variant = 'secondary',
  icon,
  disabled,
  className,
  type = 'button',
}: {
  children: any;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: IconName;
  disabled?: boolean;
  className?: string;
  type?: 'button' | 'submit';
}) {
  return (
    <button type={type} className={`btn btn-${variant} ${className ?? ''}`} onClick={onClick} disabled={disabled}>
      {icon && <Icon name={icon} size={18} />}
      <span>{children}</span>
    </button>
  );
}

/** Bottom sheet. With `modal`, a scrim blocks the map; otherwise the map stays interactive. */
export function Sheet({
  title,
  subtitle,
  onClose,
  children,
  modal = false,
  tall = false,
  footer,
  className,
  headerExtra,
}: {
  title: any;
  subtitle?: any;
  onClose: () => void;
  children: any;
  modal?: boolean;
  tall?: boolean;
  footer?: any;
  className?: string;
  headerExtra?: any;
}) {
  return (
    <>
      {modal && <div className="scrim" onClick={onClose} />}
      <section className={`sheet ${tall ? 'sheet-tall' : ''} ${className ?? ''}`} role="dialog" aria-label={typeof title === 'string' ? title : undefined}>
        <div className="sheet-grip" />
        <header className="sheet-head">
          <div className="sheet-titles">
            <h2>{title}</h2>
            {subtitle && <div className="sheet-sub">{subtitle}</div>}
          </div>
          {headerExtra}
          <IconButton icon="close" label="Close" onClick={onClose} />
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <footer className="sheet-foot">{footer}</footer>}
      </section>
    </>
  );
}

/** Full-screen panel (used for management screens). */
export function Panel({ title, onClose, children, actions, back = false }: { title: string; onClose: () => void; children: any; actions?: any; back?: boolean }) {
  return (
    <section className="panel" role="dialog" aria-label={title}>
      <header className="panel-head">
        <IconButton icon={back ? 'back' : 'close'} label={back ? 'Back' : 'Close'} onClick={onClose} />
        <h2>{title}</h2>
        <div className="panel-actions">{actions}</div>
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
}

export function Toggle({ checked, onChange, label, hint, icon }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; icon?: IconName }) {
  return (
    <label className="row toggle-row">
      {icon && <Icon name={icon} size={20} className="row-icon" />}
      <span className="row-label">
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e: any) => onChange(e.target.checked)} />
      <span className="switch" aria-hidden="true" />
    </label>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange, small }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; small?: boolean }) {
  return (
    <div className={`segmented ${small ? 'segmented-sm' : ''}`} role="tablist">
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="tab" aria-selected={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Integer input with minus/plus buttons. Keeps an editable text draft. */
export function Stepper({ value, min, max, onChange, step = 1, label, invalid }: { value: number; min: number; max: number; onChange: (v: number) => void; step?: number; label?: string; invalid?: boolean }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = (raw: string) => {
    const n = parseInt(raw, 10);
    if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
    else setText(String(value));
  };
  return (
    <div className={`stepper ${invalid ? 'invalid' : ''}`}>
      <button type="button" aria-label={`Decrease ${label ?? ''}`} onClick={() => onChange(Math.max(min, value - step))} disabled={value <= min}>
        <Icon name="minus" size={18} />
      </button>
      <input
        inputMode="numeric"
        pattern="[0-9]*"
        aria-label={label}
        value={text}
        onChange={(e: any) => setText(e.target.value.replace(/[^0-9]/g, ''))}
        onBlur={() => commit(text)}
        onKeyDown={(e: any) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      <button type="button" aria-label={`Increase ${label ?? ''}`} onClick={() => onChange(Math.min(max, value + step))} disabled={value >= max}>
        <Icon name="plus" size={18} />
      </button>
    </div>
  );
}

export function Select<T extends string>({ value, options, onChange, label, placeholder, className }: { value: T | ''; options: { value: T; label: string; disabled?: boolean }[]; onChange: (v: T) => void; label?: string; placeholder?: string; className?: string }) {
  return (
    <div className={`select ${className ?? ''}`}>
      <select aria-label={label} value={value} onChange={(e: any) => onChange(e.target.value as T)}>
        {placeholder !== undefined && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon name="chevronDown" size={16} />
    </div>
  );
}

export function PlayerLogo({ name, color, size = 28, dim = false }: { name: string; color: PlayerColor | string | null; size?: number; dim?: boolean }) {
  const hex = color ? (COLOR_HEX as Record<string, string>)[color] ?? color : '#8b95a7';
  return (
    <span className={`logo ${dim ? 'dim' : ''}`} style={{ width: size, height: size, borderColor: hex, color: hex, fontSize: Math.round(size * 0.44) }} aria-hidden="true">
      {initial(name)}
    </span>
  );
}

export function Stat({ label, value, tone, hint }: { label: string; value: any; tone?: 'muted' | 'accent' | 'good' | 'bad' | 'hist' | 'assumed'; hint?: string }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className={`stat-value ${tone ? `tone-${tone}` : ''}`}>{value}</span>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

export function Empty({ icon, title, text }: { icon: IconName; title: string; text?: string }) {
  return (
    <div className="empty">
      <Icon name={icon} size={30} />
      <strong>{title}</strong>
      {text && <span>{text}</span>}
    </div>
  );
}

// ------------------------------------------------------------ global dialogs

export function confirmAction(req: { title: string; message: string; confirmLabel: string; danger?: boolean; onConfirm: () => void }) {
  setState({ confirm: req });
}

export function promptText(req: { title: string; label: string; initial: string; confirmLabel: string; onSubmit: (v: string) => void }) {
  setState({ prompt: req });
}

export function DialogHost() {
  const confirm = useApp((s) => s.confirm);
  const prompt = useApp((s) => s.prompt);
  const toast = useApp((s) => s.toast);
  return (
    <>
      {confirm && (
        <div className="modal-wrap">
          <div className="scrim" onClick={() => setState({ confirm: null })} />
          <div className="modal" role="alertdialog" aria-label={confirm.title}>
            <h3>{confirm.title}</h3>
            <p>{confirm.message}</p>
            <div className="modal-actions">
              <Button onClick={() => setState({ confirm: null })}>Cancel</Button>
              <Button
                variant={confirm.danger ? 'danger' : 'primary'}
                onClick={() => {
                  const c = getState().confirm;
                  setState({ confirm: null });
                  c?.onConfirm();
                }}
              >
                {confirm.confirmLabel}
              </Button>
            </div>
          </div>
        </div>
      )}
      {prompt && <PromptModal />}
      {toast && (
        <div key={toast.id} className={`toast toast-${toast.kind}`} role="status">
          <Icon name={toast.kind === 'error' ? 'warning' : toast.kind === 'success' ? 'check' : 'info'} size={18} />
          <span>{toast.text}</span>
        </div>
      )}
    </>
  );
}

function PromptModal() {
  const prompt = useApp((s) => s.prompt);
  const [value, setValue] = useState(prompt?.initial ?? '');
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  if (!prompt) return null;
  const submit = () => {
    if (!value.trim()) return;
    setState({ prompt: null });
    prompt.onSubmit(value.trim());
  };
  return (
    <div className="modal-wrap">
      <div className="scrim" onClick={() => setState({ prompt: null })} />
      <form
        className="modal"
        onSubmit={(e: any) => {
          e.preventDefault();
          submit();
        }}
      >
        <h3>{prompt.title}</h3>
        <label className="field">
          <span>{prompt.label}</span>
          <input ref={inputRef} value={value} maxLength={40} onChange={(e: any) => setValue(e.target.value)} />
        </label>
        <div className="modal-actions">
          <Button onClick={() => setState({ prompt: null })}>Cancel</Button>
          <Button variant="primary" type="submit" disabled={!value.trim()}>
            {prompt.confirmLabel}
          </Button>
        </div>
      </form>
    </div>
  );
}
