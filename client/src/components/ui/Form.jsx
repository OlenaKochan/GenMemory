// Form controls: Button, labelled fields (Input, Textarea, Select, PasswordInput), Checkbox and Switch.
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { useId, useState } from 'react';
import { translate } from '../../i18n/index.jsx';

const VARIANTS = {
  primary: 'bg-forest-700 text-white hover:bg-forest-800 active:bg-forest-900 shadow-sm',
  secondary: 'bg-white text-forest-900 border border-forest-900/15 hover:bg-forest-50 hover:border-forest-900/25 dark:bg-forest-900 dark:text-cream-50 dark:border-white/15 dark:hover:bg-forest-800',
  soft: 'bg-mint-100 text-forest-800 hover:bg-mint-200 dark:bg-forest-800 dark:text-mint-200 dark:hover:bg-forest-700',
  ghost: 'text-forest-800 hover:bg-forest-900/5 dark:text-cream-100 dark:hover:bg-white/10',
  danger: 'bg-red-600 text-white hover:bg-red-700',
  'danger-soft': 'bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300',
};

const SIZES = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-12 px-6 text-base gap-2',
  icon: 'size-9 justify-center',
  'icon-sm': 'size-7 justify-center',
};

/** The one button component. `icon` is a lucide component shown before the label. */
export function Button({
  variant = 'primary', size = 'md', icon: Icon, loading = false, className = '', children, type = 'button', disabled, ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex shrink-0 items-center rounded-xl font-medium transition-colors duration-150
        disabled:cursor-not-allowed disabled:opacity-55 ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...props}
    >
      {/* Icon slot is always the same element, so swapping icon/spinner never moves text nodes. */}
      {(loading || Icon) && (
        <span className="inline-flex" aria-hidden>
          {loading ? <Loader2 className="size-4 animate-spin" /> : <Icon className="size-4" />}
        </span>
      )}
      {children != null && children !== false && <span>{children}</span>}
    </button>
  );
}

/** Label + control + error/hint. Children receive the generated id via render prop. */
export function Field({ label, error, hint, required, children, className = '' }) {
  const id = useId();
  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className="label">
          {label} {required && <span className="text-red-600" aria-hidden>*</span>}
        </label>
      )}
      {children({ id, 'aria-invalid': Boolean(error) || undefined, 'aria-describedby': error || hint ? `${id}-msg` : undefined })}
      {(error || hint) && (
        <p id={`${id}-msg`} className={`mt-1.5 text-xs ${error ? 'text-red-600' : 'muted'}`}>{error || hint}</p>
      )}
    </div>
  );
}

export function Input({ label, error, hint, required, className, ...props }) {
  return (
    <Field label={label} error={error} hint={hint} required={required} className={className}>
      {(a11y) => <input className={`input ${error ? 'input-error' : ''}`} required={required} {...a11y} {...props} />}
    </Field>
  );
}

export function Textarea({ label, error, hint, className, rows = 4, ...props }) {
  return (
    <Field label={label} error={error} hint={hint} className={className}>
      {(a11y) => <textarea rows={rows} className={`input resize-y ${error ? 'input-error' : ''}`} {...a11y} {...props} />}
    </Field>
  );
}

/** options: [{ value, label }] or groups: [{ label, options }] */
export function Select({ label, error, hint, required, options = [], groups, placeholder, className, ...props }) {
  const renderOptions = (list) => list.map((o) => <option key={o.value} value={o.value}>{o.label}</option>);
  return (
    <Field label={label} error={error} hint={hint} required={required} className={className}>
      {(a11y) => (
        <select className={`input pr-8 ${error ? 'input-error' : ''}`} required={required} {...a11y} {...props}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {groups
            ? groups.map((g) => <optgroup key={g.label} label={g.label}>{renderOptions(g.options)}</optgroup>)
            : renderOptions(options)}
        </select>
      )}
    </Field>
  );
}

export function PasswordInput({ label, error, hint, required, className, ...props }) {
  const [visible, setVisible] = useState(false);
  return (
    <Field label={label} error={error} hint={hint} required={required} className={className}>
      {(a11y) => (
        <div className="relative">
          <input type={visible ? 'text' : 'password'} className={`input pr-11 ${error ? 'input-error' : ''}`} required={required} {...a11y} {...props} />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-forest-900/50 hover:text-forest-900 dark:text-cream-100/60"
            aria-label={translate(visible ? 'auth.hidePassword' : 'auth.showPassword')}
            aria-pressed={visible}
          >
            {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
      )}
    </Field>
  );
}

export function Checkbox({ label, description, checked, onChange, ...props }) {
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 shrink-0 rounded border-forest-900/30 accent-forest-700"
        {...props}
      />
      <label htmlFor={id} className="text-sm">
        <span className="font-medium">{label}</span>
        {description && <span className="muted block text-xs">{description}</span>}
      </label>
    </div>
  );
}

/** Toggle switch for settings. */
export function Switch({ label, description, checked, onChange }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <label htmlFor={id} className="text-sm">
        <span className="font-medium">{label}</span>
        {description && <span className="muted block text-xs">{description}</span>}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? 'bg-forest-600' : 'bg-forest-900/20 dark:bg-white/20'}`}
      >
        <span className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
      </button>
    </div>
  );
}
