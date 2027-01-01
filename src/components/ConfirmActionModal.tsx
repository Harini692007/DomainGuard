import { Mail, X } from 'lucide-react';
import { OutlineButton, PrimaryButton } from './DesignPrimitives';

interface ConfirmActionModalProps {
  open: boolean;
  title: string;
  description: string;
  details?: Array<{ label: string; value: string }>;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmActionModal({
  open,
  title,
  description,
  details = [],
  confirmLabel = 'Confirm & Send',
  cancelLabel = 'Cancel',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmActionModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-ink/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-action-title"
    >
      <div className="dg-card animate-panel-enter relative w-full max-w-[480px] rounded-2xl p-6 sm:p-7">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          aria-label="Close confirmation dialog"
          className="absolute right-4 top-4 flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-ink-muted hover:bg-sand hover:text-ink"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-soft text-brand-blue">
          <Mail className="h-6 w-6" />
        </div>

        <h3
          id="confirm-action-title"
          className="text-[22px] font-bold tracking-[-0.02em] text-ink"
        >
          {title}
        </h3>
        <p className="mt-2 text-[16px] leading-relaxed text-ink-muted">
          {description}
        </p>

        {details.length > 0 && (
          <dl className="mt-4 space-y-2 rounded-xl border border-sand-deep bg-sand-light p-4 text-[15px]">
            {details.map((item) => (
              <div key={item.label} className="flex flex-wrap justify-between gap-2">
                <dt className="font-medium text-ink-muted">{item.label}</dt>
                <dd className="break-all font-semibold text-ink">{item.value}</dd>
              </div>
            ))}
          </dl>
        )}

        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <OutlineButton onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </OutlineButton>
          <PrimaryButton onClick={onConfirm} disabled={busy}>
            {busy ? 'Sending...' : confirmLabel}
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}
