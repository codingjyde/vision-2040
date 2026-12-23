import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cx } from "./cx";

// Shared field wrapper: label, optional helper text, and an error message.
// Error text is linked with aria-describedby and the control gets aria-invalid.
interface FieldProps {
  id: string;
  label: string;
  helper?: string;
  error?: string;
  children: (describedBy: string | undefined, invalid: boolean) => ReactNode;
  className?: string;
}

export function Field({ id, label, helper, error, children, className }: FieldProps) {
  const helperId = `${id}-helper`;
  const errorId = `${id}-error`;
  const describedBy = [error && errorId, helper && helperId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cx("erwin-field", className)}>
      <label htmlFor={id} className="erwin-label">
        {label}
      </label>
      {helper && (
        <p id={helperId} className="erwin-helper">
          {helper}
        </p>
      )}
      {children(describedBy, Boolean(error))}
      {error && (
        <p id={errorId} className="erwin-error">
          {error}
        </p>
      )}
    </div>
  );
}

interface TextInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id"> {
  label: string;
  helper?: string;
  error?: string;
  id?: string;
}

export function TextInput({ label, helper, error, id, className, ...rest }: TextInputProps) {
  const generated = useId();
  const fieldId = id ?? generated;
  return (
    <Field id={fieldId} label={label} helper={helper} error={error}>
      {(describedBy, invalid) => (
        <input
          id={fieldId}
          className={cx("erwin-input", className)}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          {...rest}
        />
      )}
    </Field>
  );
}

interface TextareaFieldProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id"> {
  label: string;
  helper?: string;
  error?: string;
  id?: string;
}

export function TextareaField({ label, helper, error, id, className, ...rest }: TextareaFieldProps) {
  const generated = useId();
  const fieldId = id ?? generated;
  return (
    <Field id={fieldId} label={label} helper={helper} error={error}>
      {(describedBy, invalid) => (
        <textarea
          id={fieldId}
          className={cx("erwin-textarea", className)}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          {...rest}
        />
      )}
    </Field>
  );
}

interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "id"> {
  label: string;
  helper?: string;
  error?: string;
  options: { value: string; label: string }[];
  id?: string;
}

export function SelectField({ label, helper, error, options, id, className, ...rest }: SelectFieldProps) {
  const generated = useId();
  const fieldId = id ?? generated;
  return (
    <Field id={fieldId} label={label} helper={helper} error={error}>
      {(describedBy, invalid) => (
        <select
          id={fieldId}
          className={cx("erwin-select", className)}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          {...rest}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: string;
  helper?: string;
}

// Checkbox: the whole label is the target, and the box is 22px inside a 44px row.
export function Checkbox({ label, helper, disabled, ...rest }: CheckboxProps) {
  const id = useId();
  return (
    <div className="erwin-field" style={{ marginBottom: 0 }}>
      <label htmlFor={id} className={cx("erwin-choice", disabled && "erwin-choice--disabled")}>
        <input id={id} type="checkbox" disabled={disabled} aria-describedby={helper ? `${id}-helper` : undefined} {...rest} />
        <span>{label}</span>
      </label>
      {helper && (
        <p id={`${id}-helper`} className="erwin-helper" style={{ paddingLeft: 34 }}>
          {helper}
        </p>
      )}
    </div>
  );
}

interface RadioGroupProps {
  legend: string;
  name: string;
  options: { value: string; label: string; helper?: string; disabled?: boolean }[];
  value: string;
  onChange: (value: string) => void;
  error?: string;
}

// Radio group: a fieldset with a legend. Arrow keys are handled natively by the browser.
export function RadioGroup({ legend, name, options, value, onChange, error }: RadioGroupProps) {
  const errorId = `${name}-error`;
  return (
    <fieldset className="erwin-choice-group" aria-describedby={error ? errorId : undefined}>
      <legend>{legend}</legend>
      {options.map((option) => {
        const id = `${name}-${option.value}`;
        return (
          <div key={option.value} className="erwin-field" style={{ marginBottom: 0 }}>
            <label htmlFor={id} className={cx("erwin-choice", option.disabled && "erwin-choice--disabled")}>
              <input
                id={id}
                aria-label={option.label}
                type="radio"
                name={name}
                value={option.value}
                checked={value === option.value}
                disabled={option.disabled}
                onChange={() => onChange(option.value)}
              />
              <span>{option.label}</span>
            </label>
            {option.helper && (
              <p className="erwin-helper" style={{ paddingLeft: 34 }}>
                {option.helper}
              </p>
            )}
          </div>
        );
      })}
      {error && (
        <p id={errorId} className="erwin-error">
          {error}
        </p>
      )}
    </fieldset>
  );
}

interface SwitchProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  helper?: string;
  disabled?: boolean;
}

// Switch: a real checkbox with role switch. The state is read aloud as On or Off.
export function Switch({ label, checked, onChange, helper, disabled }: SwitchProps) {
  const id = useId();
  return (
    <div className="erwin-field" style={{ marginBottom: 0 }}>
      <label htmlFor={id} className="erwin-switch" style={{ opacity: disabled ? 0.6 : 1 }}>
        <input
          id={id}
          type="checkbox"
          role="switch"
          aria-label={label}
          aria-checked={checked}
          checked={checked}
          disabled={disabled}
          aria-describedby={helper ? `${id}-helper` : undefined}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="erwin-switch__track" aria-hidden="true" />
        <span>
          {label}: {checked ? "On" : "Off"}
        </span>
      </label>
      {helper && (
        <p id={`${id}-helper`} className="erwin-helper">
          {helper}
        </p>
      )}
    </div>
  );
}
