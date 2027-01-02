import { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  Ban,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { DomainRecord, PlanYears } from '../types/domainguard';
import {
  FieldLabel,
  INPUT_CLASS,
  OutlineButton,
  PrimaryButton,
  SecondaryButton,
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

const PAGE_SIZE = 50;

export function DomainsView({ domains, onRefresh }: DomainsViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<DomainFilter>('all');
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingDomain, setEditingDomain] = useState<DomainRecord | null>(null);
  const [domainInput, setDomainInput] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayDateInput);
  const [amountPaid, setAmountPaid] = useState('');
  const [planYears, setPlanYears] = useState<PlanYears>(1);
  const [autoRenew, setAutoRenew] = useState(true);
  const [notes, setNotes] = useState('');
  const [fieldErrors, setFieldErrors] = useState<DomainFormErrors>({});

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkPurchaseDate, setBulkPurchaseDate] = useState(todayDateInput);
  const [bulkAmountPaid, setBulkAmountPaid] = useState('999');
  const [bulkPlanYears, setBulkPlanYears] = useState<PlanYears>(1);
  const [bulkAutoRenew, setBulkAutoRenew] = useState(true);
  const [bulkImporting, setBulkImporting] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);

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
        d.expiryDate.includes(q) ||
        (d.notes && d.notes.toLowerCase().includes(q))
      );
    });
  }, [domains, search, filter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));

  useEffect(() => {
    setPage(1);
  }, [search, filter]);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const pagedDomains = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, page]);

  const previewExpiry = useMemo(
    () => calculateExpiryDate(purchaseDate, planYears),
    [purchaseDate, planYears],
  );
  const previewDays = useMemo(
    () => (previewExpiry ? calculateDaysRemaining(previewExpiry) : null),
    [previewExpiry],
  );

  const parsedBulkPreview = useMemo(() => {
    const lines = bulkText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const items: Array<{
      domainName: string;
      purchaseDate: string;
      amountPaid: number;
      planYears: PlanYears;
      autoRenew: boolean;
      notes: string;
    }> = [];
    const seen = new Set<string>();
    const invalidLines: string[] = [];

    const defaultAmount = Number(bulkAmountPaid);
    const safeDefaultAmount = Number.isFinite(defaultAmount) && defaultAmount >= 0 ? defaultAmount : 0;

    for (const line of lines) {
      const parts = line.includes('\t')
        ? line.split('\t')
        : line.includes(',')
          ? line.split(',')
          : [line];
      const rawDomain = (parts[0] || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
      if (!rawDomain) continue;
      if (rawDomain === 'domain' || rawDomain === 'domain_name' || rawDomain === 'domainname') {
        continue;
      }
      if (!DOMAIN_PATTERN.test(rawDomain)) {
        invalidLines.push(rawDomain);
        continue;
      }
      if (seen.has(rawDomain)) continue;
      seen.add(rawDomain);

      const lineDate = (parts[1] || '').trim();
      const purchase = calculateExpiryDate(lineDate, 1) ? lineDate : bulkPurchaseDate;
      const lineAmountRaw = Number((parts[2] || '').trim());
      const amount =
        parts[2] !== undefined && parts[2].trim() !== '' && Number.isFinite(lineAmountRaw) && lineAmountRaw >= 0
          ? lineAmountRaw
          : safeDefaultAmount;
      const linePlanRaw = Number((parts[3] || '').trim());
      const plan: PlanYears = PLAN_OPTIONS.includes(linePlanRaw as PlanYears)
        ? (linePlanRaw as PlanYears)
        : bulkPlanYears;
      const renewRaw = (parts[4] || '').trim().toLowerCase();
      const renew =
        renewRaw === 'false' || renewRaw === '0' || renewRaw === 'no' || renewRaw === 'off'
          ? false
          : renewRaw === 'true' || renewRaw === '1' || renewRaw === 'yes' || renewRaw === 'on'
            ? true
            : bulkAutoRenew;
      const lineNotes = parts.slice(5).join(',').trim().slice(0, 500);

      items.push({
        domainName: rawDomain,
        purchaseDate: purchase,
        amountPaid: amount,
        planYears: plan,
        autoRenew: renew,
        notes: lineNotes,
      });
    }

    return { items, invalidLines };
  }, [bulkText, bulkPurchaseDate, bulkAmountPaid, bulkPlanYears, bulkAutoRenew]);

  const openAddModal = () => {
    setEditingDomain(null);
    setDomainInput('');
    setPurchaseDate(todayDateInput());
    setAmountPaid('');
    setPlanYears(1);
    setAutoRenew(true);
    setNotes('');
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
    setNotes(domain.notes || '');
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const openBulkModal = () => {
    setBulkText('');
    setBulkPurchaseDate(todayDateInput());
    setBulkAmountPaid('999');
    setBulkPlanYears(1);
    setBulkAutoRenew(true);
    setBulkError(null);
    setBulkOpen(true);
  };

  const handleBulkFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setBulkText((prev) => (prev.trim() ? `${prev.trim()}\n${text}` : text));
    e.target.value = '';
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setBulkError(null);
    if (!bulkPurchaseDate || !calculateExpiryDate(bulkPurchaseDate, bulkPlanYears)) {
      setBulkError('Please enter a valid default purchase date.');
      return;
    }
    const amt = Number(bulkAmountPaid);
    if (bulkAmountPaid.trim() === '' || !Number.isFinite(amt) || amt < 0) {
      setBulkError('Please enter a valid default Amount Paid in ₹ (0 or more).');
      return;
    }
    if (parsedBulkPreview.items.length === 0) {
      setBulkError('Enter at least one valid domain name to import.');
      return;
    }

    setBulkImporting(true);
    try {
      let totalCreated = 0;
      let totalSkipped = 0;
      const chunkSize = 2000;
      for (let i = 0; i < parsedBulkPreview.items.length; i += chunkSize) {
        const chunk = parsedBulkPreview.items.slice(i, i + chunkSize);
        const res = await api.bulkCreateDomains(chunk);
        totalCreated += res.createdCount;
        totalSkipped += res.skippedCount;
      }
      setBulkOpen(false);
      setFeedback({
        type: 'success',
        text: `Imported ${totalCreated} ${totalCreated === 1 ? 'domain' : 'domains'}${
          totalSkipped > 0 ? ` (${totalSkipped} already tracked)` : ''
        }${
          parsedBulkPreview.invalidLines.length > 0
            ? ` · ${parsedBulkPreview.invalidLines.length} invalid lines skipped`
            : ''
        }.`,
      });
      await onRefresh();
    } catch (err) {
      setBulkError((err as Error).message);
    } finally {
      setBulkImporting(false);
    }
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
      notes: notes.trim().slice(0, 500),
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

        <div className="flex flex-wrap items-center gap-2.5">
          <SecondaryButton onClick={openBulkModal}>
            <Upload className="h-4 w-4" />
            Bulk Import
          </SecondaryButton>
          <PrimaryButton onClick={openAddModal}>
            <Plus className="h-4 w-4" />
            Add Domain
          </PrimaryButton>
        </div>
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
              {pagedDomains.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-12 text-center text-[16px] text-ink-muted">
                    {domains.length === 0
                      ? 'No domains added yet. Click "Add Domain" or "Bulk Import" to start tracking.'
                      : 'No domains match your current filter.'}
                  </td>
                </tr>
              ) : (
                pagedDomains.map((domain) => {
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
        {pagedDomains.length === 0 ? (
          <div className="dg-card rounded-2xl px-5 py-10 text-center text-[16px] text-ink-muted">
            {domains.length === 0
              ? 'No domains added yet. Tap "Add Domain" or "Bulk Import" to start tracking.'
              : 'No domains match your current filter.'}
          </div>
        ) : (
          pagedDomains.map((domain) => {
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

      {/* Pagination Bar */}
      {filtered.length > PAGE_SIZE && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sand-deep bg-surface/95 px-4 py-3 text-[15px]">
          <span className="font-mono-tabular text-ink-muted">
            Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filtered.length)} of{' '}
            <strong className="text-ink">{filtered.length}</strong> domains
          </span>
          <div className="flex items-center gap-2">
            <OutlineButton
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-[38px] px-3 py-1.5 text-[14px]"
            >
              <ChevronLeft className="h-4 w-4" />
              Prev
            </OutlineButton>
            <span className="font-mono-tabular px-2 font-semibold text-ink">
              Page {page} / {totalPages}
            </span>
            <OutlineButton
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-[38px] px-3 py-1.5 text-[14px]"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </OutlineButton>
          </div>
        </div>
      )}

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

              <div>
                <FieldLabel htmlFor="domain-notes">Notes (optional)</FieldLabel>
                <textarea
                  id="domain-notes"
                  rows={2}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Registrar account, DNS notes, or client tag"
                  className={INPUT_CLASS}
                />
              </div>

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

      {/* Bulk Import Modal */}
      {bulkOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-ink/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-modal-title"
        >
          <div className="dg-card animate-panel-enter relative my-auto w-full max-w-[640px] rounded-2xl p-6 sm:p-8">
            <button
              type="button"
              onClick={() => setBulkOpen(false)}
              aria-label="Close bulk import dialog"
              className="absolute right-5 top-5 flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-ink-muted hover:bg-sand hover:text-ink"
            >
              <X className="h-5 w-5" />
            </button>

            <h2
              id="bulk-modal-title"
              className="text-[24px] font-bold tracking-[-0.02em] text-ink"
            >
              Bulk Import Domains
            </h2>
            <p className="mt-1 text-[15px] text-ink-muted">
              Paste one domain per line or CSV rows (<code className="font-mono-tabular">domain, purchaseDate, amountPaid, planYears, autoRenew, notes</code>) to store hundreds or thousands of domains at once.
            </p>

            <form onSubmit={handleBulkImport} noValidate className="mt-5 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <FieldLabel htmlFor="bulk-date" required>
                    Default Purchase Date
                  </FieldLabel>
                  <input
                    id="bulk-date"
                    type="date"
                    value={bulkPurchaseDate}
                    onChange={(e) => setBulkPurchaseDate(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="bulk-amount" required>
                    Default Amount (₹)
                  </FieldLabel>
                  <input
                    id="bulk-amount"
                    type="number"
                    min="0"
                    step="0.01"
                    value={bulkAmountPaid}
                    onChange={(e) => setBulkAmountPaid(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="bulk-plan" required>
                    Default Plan
                  </FieldLabel>
                  <select
                    id="bulk-plan"
                    value={bulkPlanYears}
                    onChange={(e) => setBulkPlanYears(Number(e.target.value) as PlanYears)}
                    className={INPUT_CLASS}
                  >
                    {PLAN_OPTIONS.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr} {yr === 1 ? 'Year' : 'Years'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <FieldLabel htmlFor="bulk-domains-text" required>
                    Domain List / CSV
                  </FieldLabel>
                  <label className="cursor-pointer text-[14px] font-semibold text-brand-blue hover:underline">
                    Upload .csv / .txt
                    <input
                      type="file"
                      accept=".csv,.txt,text/csv,text/plain"
                      onChange={handleBulkFileUpload}
                      className="sr-only"
                    />
                  </label>
                </div>
                <textarea
                  id="bulk-domains-text"
                  rows={7}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={'example.com\nmycompany.in, 2026-06-15, 799, 2, true, Production\napi.portal.io, 2026-01-10, 1499, 1, false'}
                  className={`font-mono-tabular text-[14px] ${INPUT_CLASS}`}
                />
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[14px] text-ink-muted">
                  <span>
                    Ready to import:{' '}
                    <strong className="font-mono-tabular text-brand-green">
                      {parsedBulkPreview.items.length}
                    </strong>{' '}
                    valid {parsedBulkPreview.items.length === 1 ? 'domain' : 'domains'}
                  </span>
                  {parsedBulkPreview.invalidLines.length > 0 && (
                    <span className="text-status-amber">
                      {parsedBulkPreview.invalidLines.length} invalid{' '}
                      {parsedBulkPreview.invalidLines.length === 1 ? 'entry' : 'entries'} ignored
                    </span>
                  )}
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-3 text-[15px] font-medium text-ink">
                <input
                  type="checkbox"
                  checked={bulkAutoRenew}
                  onChange={(e) => setBulkAutoRenew(e.target.checked)}
                  className="h-4 w-4 accent-brand-green"
                />
                Default auto-renew enabled
              </label>

              {bulkError && <StatusMessage type="error">{bulkError}</StatusMessage>}

              <div className="flex items-center justify-end gap-3 pt-2">
                <OutlineButton onClick={() => setBulkOpen(false)}>Cancel</OutlineButton>
                <PrimaryButton
                  type="submit"
                  disabled={bulkImporting || parsedBulkPreview.items.length === 0}
                >
                  <Upload className="h-4 w-4" />
                  {bulkImporting
                    ? 'Importing...'
                    : `Import ${parsedBulkPreview.items.length} Domains`}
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
