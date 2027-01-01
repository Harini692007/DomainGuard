import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  Ban,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { DomainRecord, PlanYears } from '../types/domainguard';
import {
  FieldLabel,
  INPUT_CLASS,
  OutlineButton,
  PrimaryButton,
  StatusMessage,
} from './DesignPrimitives';
import { ConfirmActionModal } from './ConfirmActionModal';

interface DomainsViewProps {
  domains: DomainRecord[];
  onRefresh: () => Promise<void>;
}

type DomainFilter = 'all' | 'expiring30' | 'critical7' | 'expired';

interface DomainFormErrors {
  domainName?: string;
  purchaseDate?: string;
  amountPaid?: string;
  planYears?: string;
}

const PLAN_OPTIONS: PlanYears[] = [1, 2, 3, 5];
const DOMAIN_PATTERN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;

function todayDateInput(): string {
  return new Date().toISOString().slice(0, 10);
}

function calculateExpiryDate(purchaseDate: string, planYears: PlanYears): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)) return null;
  const [y, m, d] = purchaseDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  const targetYear = y + planYears;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, m, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDayOfTargetMonth);
  return new Date(Date.UTC(targetYear, m - 1, clampedDay)).toISOString().slice(0, 10);
}

function calculateDaysRemaining(expiryDate: string): number {
  const target = new Date(`${expiryDate.slice(0, 10)}T00:00:00Z`).getTime();
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  return Math.round((target - today.getTime()) / (24 * 60 * 60 * 1000));
}

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDaysLabel(days: number, status: DomainRecord['status']) {
  if (status === 'cancelled') {
    return { text: 'Cancelled', tone: 'text-ink-muted', icon: Ban };
  }
  if (days < 0) {
    return {
      text: `Expired (${Math.abs(days)}d ago)`,
      tone: 'text-status-red',
      icon: AlertOctagon,
    };
  }
  if (days === 0) {
    return { text: 'Expires Today', tone: 'text-status-red', icon: AlertOctagon };
  }
  if (days <= 7) {
    return { text: `Critical · ${days}d left`, tone: 'text-status-red', icon: AlertOctagon };
  }
  if (days <= 30) {
    return {
      text: `Expiring Soon · ${days}d left`,
      tone: 'text-status-amber',
      icon: Clock3,
    };
  }
  return { text: `Safe · ${days}d left`, tone: 'text-brand-green', icon: CheckCircle2 };
}

export function DomainsView({ domains, onRefresh }: DomainsViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<DomainFilter>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingDomain, setEditingDomain] = useState<DomainRecord | null>(null);
  const [domainInput, setDomainInput] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayDateInput);
  const [amountPaid, setAmountPaid] = useState('');
  const [planYears, setPlanYears] = useState<PlanYears>(1);
  const [autoRenew, setAutoRenew] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<DomainFormErrors>({});

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DomainRecord | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return domains.filter((d) => {
      if (filter === 'expiring30' && (d.daysRemaining < 0 || d.daysRemaining > 30)) return false;
      if (filter === 'critical7' && (d.daysRemaining < 0 || d.daysRemaining > 7)) return false;
      if (filter === 'expired' && d.daysRemaining >= 0) return false;
      if (!q) return true;
      return (
        d.domainName.toLowerCase().includes(q) ||
        d.purchaseDate.includes(q) ||
        d.expiryDate.includes(q)
      );
    });
  }, [domains, search, filter]);

  const previewExpiry = useMemo(
    () => calculateExpiryDate(purchaseDate, planYears),
    [purchaseDate, planYears],
  );
  const previewDays = useMemo(
    () => (previewExpiry ? calculateDaysRemaining(previewExpiry) : null),
    [previewExpiry],
  );

  const openAddModal = () => {
    setEditingDomain(null);
    setDomainInput('');
    setPurchaseDate(todayDateInput());
    setAmountPaid('');
    setPlanYears(1);
    setAutoRenew(true);
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (domain: DomainRecord) => {
    setEditingDomain(domain);
    setDomainInput(domain.domainName);
    setPurchaseDate(domain.purchaseDate);
    setAmountPaid(String(domain.amountPaid));
    setPlanYears(domain.planYears);
    setAutoRenew(domain.autoRenew);
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const validateForm = (): boolean => {
    const errors: DomainFormErrors = {};
    const cleanDomain = domainInput.trim().toLowerCase();
    const numericAmount = Number(amountPaid);

    if (!cleanDomain) {
      errors.domainName = 'Please enter a domain name.';
    } else if (!DOMAIN_PATTERN.test(cleanDomain)) {
      errors.domainName = 'Please enter a valid domain name (example: mycompany.com).';
    }

    if (!purchaseDate || !calculateExpiryDate(purchaseDate, planYears)) {
      errors.purchaseDate = 'Please select a valid purchase date.';
    }

    if (amountPaid.trim() === '' || !Number.isFinite(numericAmount) || numericAmount < 0) {
      errors.amountPaid = 'Please enter a valid Amount Paid in ₹ (0 or more).';
    }

    if (!PLAN_OPTIONS.includes(planYears)) {
      errors.planYears = 'Please choose a 1, 2, 3, or 5 year plan.';
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setFormError('Please fix the highlighted fields before saving.');
      return false;
    }
    return true;
  };

  const handleSaveDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!validateForm()) return;

    const payload = {
      domainName: domainInput.trim().toLowerCase(),
      purchaseDate,
      amountPaid: Number(amountPaid),
      planYears,
      autoRenew,
    };

    setSaving(true);
    try {
      if (editingDomain) {
        const res = await api.updateDomain(editingDomain.id, payload);
        setFeedback({
          type: 'success',
          text: `${res.domain.domainName} updated. New expiry date: ${res.domain.expiryDate} (${res.domain.daysRemaining} days remaining).`,
        });
      } else {
        const res = await api.createDomain(payload);
        setFeedback({
          type: 'success',
          text: `${res.domain.domainName} added. Calculated expiry date: ${res.domain.expiryDate} (${res.domain.daysRemaining} days remaining).`,
        });
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAutoRenew = async (domain: DomainRecord) => {
    setBusyId(domain.id);
    setFeedback(null);
    try {
      await api.patchDomain(domain.id, { autoRenew: !domain.autoRenew });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  const executeDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setBusyId(target.id);
    setFeedback(null);
    try {
      await api.deleteDomain(target.id);
      setDeleteTarget(null);
      setFeedback({ type: 'success', text: `Deleted ${target.domainName} from your domains.` });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[clamp(1.9rem,3vw,2.4rem)] font-bold tracking-[-0.025em] text-ink">
            My Domains
          </h1>
          <p className="mt-1 text-[16px] text-ink-muted">
            Add your domains with purchase date, amount paid (₹), and plan duration to track expiry dates and countdowns.
          </p>
        </div>

        <PrimaryButton onClick={openAddModal}>
          <Plus className="h-4 w-4" />
          Add Domain
        </PrimaryButton>
      </div>

      {feedback && <StatusMessage type={feedback.type}>{feedback.text}</StatusMessage>}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-[360px]">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-blue" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by domain or date"
            className={`${INPUT_CLASS} pl-10`}
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-sand-deep bg-surface/95 p-1 shadow-sm">
          {(
            [
              ['all', 'All'],
              ['critical7', 'Critical ≤ 7d'],
              ['expiring30', 'Expiring ≤ 30d'],
              ['expired', 'Expired'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`min-h-[38px] cursor-pointer whitespace-nowrap rounded-lg px-3.5 py-1.5 text-[14px] font-semibold transition-colors ${
                filter === key ? 'bg-brand-green text-surface' : 'text-ink hover:bg-sand'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Desktop & Tablet Data Table */}
      <div className="dg-card hidden overflow-hidden rounded-2xl md:block">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-sand-deep bg-sand/85 text-[15px] font-semibold text-ink">
                <th className="px-5 py-4">Domain Name</th>
                <th className="px-5 py-4">Purchase Date</th>
                <th className="px-5 py-4">Plan</th>
                <th className="px-5 py-4 text-right">Amount Paid</th>
                <th className="px-5 py-4">Expiry Date</th>
                <th className="px-5 py-4">Days Remaining</th>
                <th className="px-5 py-4">Auto-Renew</th>
                <th className="px-5 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand-deep text-[16px]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-12 text-center text-[16px] text-ink-muted">
                    {domains.length === 0
                      ? 'No domains added yet. Click "Add Domain" to start tracking.'
                      : 'No domains match your current filter.'}
                  </td>
                </tr>
              ) : (
                filtered.map((domain) => {
                  const state = formatDaysLabel(domain.daysRemaining, domain.status);
                  const StateIcon = state.icon;
                  return (
                    <tr key={domain.id} className="transition-colors hover:bg-sand-light">
                      <td className="px-5 py-4 font-semibold text-ink">{domain.domainName}</td>
                      <td className="font-mono-tabular px-5 py-4 text-ink">
                        {domain.purchaseDate}
                      </td>
                      <td className="font-mono-tabular px-5 py-4 text-ink">
                        {domain.planYears} {domain.planYears === 1 ? 'Year' : 'Years'}
                      </td>
                      <td className="font-mono-tabular px-5 py-4 text-right font-semibold text-ink">
                        {formatInr(domain.amountPaid)}
                      </td>
                      <td className="font-mono-tabular px-5 py-4 text-ink">
                        {domain.expiryDate}
                      </td>
                      <td className={`font-mono-tabular px-5 py-4 font-semibold ${state.tone}`}>
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <StateIcon className="h-4 w-4 shrink-0" />
                          {state.text}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <button
                          type="button"
                          disabled={busyId === domain.id}
                          onClick={() => handleToggleAutoRenew(domain)}
                          className={`inline-flex cursor-pointer items-center gap-2 text-[15px] font-semibold ${
                            domain.autoRenew ? 'text-brand-green' : 'text-ink-muted'
                          }`}
                        >
                          <span
                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                              domain.autoRenew ? 'bg-brand-green' : 'bg-ink/30'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 rounded-full bg-surface transition-transform ${
                                domain.autoRenew ? 'translate-x-6' : 'translate-x-1'
                              }`}
                            />
                          </span>
                          {domain.autoRenew ? 'On' : 'Off'}
                        </button>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busyId === domain.id}
                            onClick={() => openEditModal(domain)}
                            aria-label={`Edit ${domain.domainName}`}
                            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-brand-blue transition-colors hover:bg-blue-soft"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={busyId === domain.id}
                            onClick={() => setDeleteTarget(domain)}
                            aria-label={`Delete ${domain.domainName}`}
                            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-red-soft hover:text-status-red"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Card List */}
      <div className="space-y-3 md:hidden">
        {filtered.length === 0 ? (
          <div className="dg-card rounded-2xl px-5 py-10 text-center text-[16px] text-ink-muted">
            {domains.length === 0
              ? 'No domains added yet. Tap "Add Domain" to start tracking.'
              : 'No domains match your current filter.'}
          </div>
        ) : (
          filtered.map((domain) => {
            const state = formatDaysLabel(domain.daysRemaining, domain.status);
            const StateIcon = state.icon;
            return (
              <article key={domain.id} className="dg-card rounded-2xl p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-[18px] font-bold text-ink">{domain.domainName}</h2>
                    <div className={`mt-1 inline-flex items-center gap-1.5 text-[15px] font-semibold ${state.tone}`}>
                      <StateIcon className="h-4 w-4 shrink-0" />
                      <span className="font-mono-tabular">{state.text}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(domain)}
                      aria-label={`Edit ${domain.domainName}`}
                      className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg text-brand-blue hover:bg-blue-soft"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(domain)}
                      aria-label={`Delete ${domain.domainName}`}
                      className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg text-status-red hover:bg-red-soft"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-sand-deep pt-3 text-[15px]">
                  <div>
                    <dt className="text-ink-muted">Purchase Date</dt>
                    <dd className="font-mono-tabular font-semibold text-ink">{domain.purchaseDate}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Expiry Date</dt>
                    <dd className="font-mono-tabular font-semibold text-ink">{domain.expiryDate}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Plan</dt>
                    <dd className="font-mono-tabular font-semibold text-ink">
                      {domain.planYears} {domain.planYears === 1 ? 'Year' : 'Years'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Amount Paid</dt>
                    <dd className="font-mono-tabular font-semibold text-ink">
                      {formatInr(domain.amountPaid)}
                    </dd>
                  </div>
                </dl>
              </article>
            );
          })
        )}
      </div>

      {/* Add / Edit Domain Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-ink/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="domain-modal-title"
        >
          <div className="dg-card animate-panel-enter relative my-auto w-full max-w-[500px] rounded-2xl p-6 sm:p-8">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              aria-label="Close domain dialog"
              className="absolute right-5 top-5 flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-ink-muted hover:bg-sand hover:text-ink"
            >
              <X className="h-5 w-5" />
            </button>

            <h2
              id="domain-modal-title"
              className="text-[24px] font-bold tracking-[-0.02em] text-ink"
            >
              {editingDomain ? 'Edit Domain' : 'Add Domain'}
            </h2>
            <p className="mt-1 text-[16px] text-ink-muted">
              Enter your domain purchase details. The expiry date and remaining days are calculated automatically.
            </p>

            <form onSubmit={handleSaveDomain} noValidate className="mt-6 space-y-4">
              <div>
                <FieldLabel htmlFor="domain-name-input" required>
                  Domain Name
                </FieldLabel>
                <input
                  id="domain-name-input"
                  type="text"
                  value={domainInput}
                  onChange={(e) => {
                    setDomainInput(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, domainName: undefined }));
                  }}
                  placeholder="example.com"
                  className={INPUT_CLASS}
                />
                {fieldErrors.domainName && (
                  <p className="mt-1 text-[14px] font-medium text-status-red">
                    {fieldErrors.domainName}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <FieldLabel htmlFor="domain-purchase-date" required>
                    Purchase Date
                  </FieldLabel>
                  <input
                    id="domain-purchase-date"
                    type="date"
                    value={purchaseDate}
                    onChange={(e) => {
                      setPurchaseDate(e.target.value);
                      setFieldErrors((prev) => ({ ...prev, purchaseDate: undefined }));
                    }}
                    className={INPUT_CLASS}
                  />
                  {fieldErrors.purchaseDate && (
                    <p className="mt-1 text-[14px] font-medium text-status-red">
                      {fieldErrors.purchaseDate}
                    </p>
                  )}
                </div>

                <div>
                  <FieldLabel htmlFor="domain-amount-paid" required>
                    Amount Paid (₹)
                  </FieldLabel>
                  <input
                    id="domain-amount-paid"
                    type="number"
                    min="0"
                    step="0.01"
                    value={amountPaid}
                    onChange={(e) => {
                      setAmountPaid(e.target.value);
                      setFieldErrors((prev) => ({ ...prev, amountPaid: undefined }));
                    }}
                    placeholder="999"
                    className={INPUT_CLASS}
                  />
                  {fieldErrors.amountPaid && (
                    <p className="mt-1 text-[14px] font-medium text-status-red">
                      {fieldErrors.amountPaid}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <FieldLabel required>Plan Duration</FieldLabel>
                <div className="grid grid-cols-4 gap-2">
                  {PLAN_OPTIONS.map((yr) => (
                    <button
                      key={yr}
                      type="button"
                      onClick={() => setPlanYears(yr)}
                      className={`min-h-[44px] cursor-pointer rounded-lg border text-[15px] font-semibold transition-all ${
                        planYears === yr
                          ? 'border-brand-green bg-brand-green text-surface shadow-sm'
                          : 'border-ink/20 bg-surface text-ink hover:bg-sand-light'
                      }`}
                    >
                      {yr} {yr === 1 ? 'Year' : 'Years'}
                    </button>
                  ))}
                </div>
                {fieldErrors.planYears && (
                  <p className="mt-1 text-[14px] font-medium text-status-red">
                    {fieldErrors.planYears}
                  </p>
                )}
              </div>

              {/* Calculated Expiry Preview */}
              {previewExpiry && previewDays !== null && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sand-deep bg-sand-light px-4 py-3 text-[15px]">
                  <span className="inline-flex items-center gap-2 font-medium text-ink">
                    <CalendarDays className="h-4 w-4 text-brand-blue" />
                    Calculated Expiry:
                    <strong className="font-mono-tabular font-bold text-ink">{previewExpiry}</strong>
                  </span>
                  <span
                    className={`font-mono-tabular font-semibold ${
                      previewDays < 0
                        ? 'text-status-red'
                        : previewDays <= 7
                          ? 'text-status-red'
                          : previewDays <= 30
                            ? 'text-status-amber'
                            : 'text-brand-green'
                    }`}
                  >
                    {previewDays < 0
                      ? `Expired (${Math.abs(previewDays)}d ago)`
                      : previewDays === 0
                        ? 'Expires Today'
                        : `${previewDays} days remaining`}
                  </span>
                </div>
              )}

              <label className="flex cursor-pointer items-center gap-3 pt-1 text-[15px] font-medium text-ink">
                <input
                  type="checkbox"
                  checked={autoRenew}
                  onChange={(e) => setAutoRenew(e.target.checked)}
                  className="h-4 w-4 accent-brand-green"
                />
                Auto-renew enabled with registrar
              </label>

              {formError && <StatusMessage type="error">{formError}</StatusMessage>}

              <div className="flex items-center justify-end gap-3 pt-2">
                <OutlineButton onClick={() => setModalOpen(false)}>Cancel</OutlineButton>
                <PrimaryButton type="submit" disabled={saving}>
                  {saving
                    ? 'Saving...'
                    : editingDomain
                      ? 'Save Changes'
                      : 'Add Domain'}
                </PrimaryButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmActionModal
        open={deleteTarget !== null}
        title="Delete domain?"
        description="This will remove the domain and stop future expiry reminders for it."
        details={
          deleteTarget
            ? [
                { label: 'Domain', value: deleteTarget.domainName },
                { label: 'Expiry Date', value: deleteTarget.expiryDate },
                { label: 'Amount Paid', value: formatInr(deleteTarget.amountPaid) },
              ]
            : []
        }
        confirmLabel="Delete Domain"
        busy={busyId === deleteTarget?.id}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void executeDelete()}
      />
    </div>
  );
}
