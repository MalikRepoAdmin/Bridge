import { useState, type ComponentProps } from "react";
import { CheckCircle2, Circle, Eye, EyeOff } from "lucide-react";
import { Input, cn } from "@bridge/ui";

export function PasswordInput({
  className,
  ...props
}: Omit<ComponentProps<typeof Input>, "type">) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <Input
        type={visible ? "text" : "password"}
        className={cn("pr-10", className)}
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
        className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-sm p-1 text-muted-foreground transition-colors hover:text-foreground"
      >
        {visible ? (
          <EyeOff className="size-4" strokeWidth={1.5} aria-hidden />
        ) : (
          <Eye className="size-4" strokeWidth={1.5} aria-hidden />
        )}
      </button>
    </div>
  );
}

export function PasswordCriteria({ value }: { value: string }) {
  const hasMinLength = value.length >= 8;
  const hasLetterAndNumber = /[A-Za-z]/.test(value) && /\d/.test(value);

  const items = [
    { label: "Minimal 8 karakter", met: hasMinLength },
    { label: "Mengandung huruf dan angka", met: hasLetterAndNumber },
  ];

  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs">
      {items.map((item) => (
        <li
          key={item.label}
          className={cn(
            "inline-flex items-center gap-1.5 transition-colors",
            item.met ? "font-medium text-success-text" : "text-muted-foreground",
          )}
        >
          {item.met ? (
            <CheckCircle2 className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
          ) : (
            <Circle className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden />
          )}
          <span>{item.label}</span>
        </li>
      ))}
    </ul>
  );
}
