import { forwardRef, useEffect, useState } from "react";
import { cn } from "@bridge/ui";
import {
  formatCurrencyDigits,
  formatDecimalId,
  parseCurrencyInput,
  parseDecimalId,
  sanitizeDecimalInput,
} from "@/lib/number-format";

export interface CurrencyInputProps {
  id?: string;
  name?: string;
  value: number | null;
  onChange: (value: number | null) => void;
  onBlur?: () => void;
  placeholder?: string;
  suffix?: string;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  "aria-invalid"?: boolean;
  "aria-label"?: string;
}

/**
 * Input mata uang Rupiah (IDR) dengan prefix `Rp` dan pemisah ribuan titik otomatis.
 * Mengirim nilai numerik murni (`number | null`) ke state/API (menjaga `null ≠ 0`).
 */
export const CurrencyInput = forwardRef<HTMLInputElement, CurrencyInputProps>(
  function CurrencyInput(
    {
      id,
      name,
      value,
      onChange,
      onBlur,
      placeholder = "9.000.000",
      suffix,
      disabled,
      className,
      inputClassName,
      "aria-invalid": ariaInvalid,
      "aria-label": ariaLabel,
    },
    ref,
  ) {
    const displayValue = formatCurrencyDigits(value);

    return (
      <div
        className={cn(
          "flex h-9 w-full items-center gap-2 rounded-lg border border-border bg-white px-3 transition-shadow focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20",
          ariaInvalid && "border-destructive focus-within:border-destructive focus-within:ring-destructive/20",
          disabled && "cursor-not-allowed bg-muted opacity-60",
          className,
        )}
      >
        <span className="shrink-0 font-sans text-xs font-medium text-slate-500 select-none">
          Rp
        </span>
        <input
          ref={ref}
          id={id}
          name={name}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          disabled={disabled}
          value={displayValue}
          onChange={(e) => {
            const parsed = parseCurrencyInput(e.target.value);
            onChange(parsed);
          }}
          onBlur={onBlur}
          placeholder={placeholder}
          aria-invalid={ariaInvalid}
          aria-label={ariaLabel}
          className={cn(
            "w-full min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-sm text-foreground outline-none placeholder:text-muted-foreground tabular-nums focus:ring-0 focus:outline-none disabled:cursor-not-allowed",
            inputClassName,
          )}
        />
        {suffix ? (
          <span className="shrink-0 font-sans text-xs text-slate-500 select-none">
            {suffix}
          </span>
        ) : null}
      </div>
    );
  },
);

export interface DecimalInputProps {
  id?: string;
  name?: string;
  value: number | null;
  onChange: (value: number | null) => void;
  onBlur?: () => void;
  min?: number;
  max?: number;
  maxDecimals?: number;
  placeholder?: string;
  suffix?: string;
  disabled?: boolean;
  className?: string;
  "aria-invalid"?: boolean;
  "aria-label"?: string;
}

/**
 * Input angka desimal standar Indonesia (koma desimal, mis. `3,75`).
 * Mengirim nilai numerik murni (`number | null`) ke state/API (menjaga `null ≠ 0`).
 */
export const DecimalInput = forwardRef<HTMLInputElement, DecimalInputProps>(
  function DecimalInput(
    {
      id,
      name,
      value,
      onChange,
      onBlur,
      min,
      max,
      maxDecimals = 2,
      placeholder = "3,75",
      suffix,
      disabled,
      className,
      "aria-invalid": ariaInvalid,
      "aria-label": ariaLabel,
    },
    ref,
  ) {
    const [text, setText] = useState<string>(() =>
      value === null ? "" : formatDecimalId(value, maxDecimals),
    );
    const [focused, setFocused] = useState(false);

    useEffect(() => {
      if (!focused) {
        setText(value === null ? "" : formatDecimalId(value, maxDecimals));
      }
    }, [value, focused, maxDecimals]);

    return (
      <div
        className={cn(
          "flex h-9 w-full items-center gap-2 rounded-lg border border-border bg-white px-3 transition-shadow focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20",
          ariaInvalid && "border-destructive focus-within:border-destructive focus-within:ring-destructive/20",
          disabled && "cursor-not-allowed bg-muted opacity-60",
          className,
        )}
      >
        <input
          ref={ref}
          id={id}
          name={name}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          disabled={disabled}
          value={text}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            const sanitized = sanitizeDecimalInput(e.target.value, maxDecimals);
            setText(sanitized);
            if (!sanitized) {
              onChange(null);
              return;
            }
            const parsed = parseDecimalId(sanitized);
            if (parsed === null) {
              onChange(null);
              return;
            }
            if (min !== undefined && parsed < min) {
              onChange(parsed);
              return;
            }
            if (max !== undefined && parsed > max) {
              onChange(parsed);
              return;
            }
            onChange(parsed);
          }}
          onBlur={() => {
            setFocused(false);
            if (value !== null) {
              setText(formatDecimalId(value, maxDecimals));
            } else {
              setText("");
            }
            onBlur?.();
          }}
          placeholder={placeholder}
          aria-invalid={ariaInvalid}
          aria-label={ariaLabel}
          className="w-full min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-sm text-foreground outline-none placeholder:text-muted-foreground tabular-nums focus:ring-0 focus:outline-none disabled:cursor-not-allowed"
        />
        {suffix ? (
          <span className="shrink-0 font-sans text-xs text-slate-500 select-none tabular-nums">
            {suffix}
          </span>
        ) : null}
      </div>
    );
  },
);
