'use client'

import { apiErrorFromBody } from '@/lib/apiErrors';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, RefreshCw } from 'lucide-react';
import { Skeleton } from "@/components/ui/skeleton";
import { useTranslations } from 'next-intl';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useFormatLocale } from '@/lib/i18n/useFormatLocale';
import { useErrorMessage } from '@/lib/i18n/useErrorMessage';
import { facetCount, readFacetCounts } from '@/lib/dashboardOverview';
import { useCatalogNames } from '@/lib/catalog/catalogNames';

// ─── Shared types ───────────────────────────────────────────────────────────

type PaymentStatus = 'pending' | 'authorized' | 'completed' | 'failed' | 'refunded' | 'partially_refunded' | 'expired';

const STATUS_STYLES: Record<PaymentStatus, string> = {
  pending: 'bg-slate-50 text-slate-700 border border-slate-200',
  authorized: 'bg-amber-50 text-amber-700 border border-amber-200',
  completed: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  failed: 'bg-rose-50 text-rose-700 border border-rose-200',
  refunded: 'bg-indigo-50 text-indigo-700 border border-indigo-200',
  partially_refunded: 'bg-blue-50 text-blue-700 border border-blue-200',
  expired: 'bg-gray-100 text-gray-700 border border-gray-200',
};

type PaymentStatusLabelKey =
  | 'payments.status.all'
  | 'payments.status.pending'
  | 'payments.status.authorized'
  | 'payments.status.completed'
  | 'payments.status.refunded'
  | 'payments.status.failed'
  | 'payments.status.partiallyRefunded'
  | 'payments.status.expired';

const STATUS_OPTIONS: { key: PaymentStatusLabelKey; value: 'all' | PaymentStatus }[] = [
  { key: 'payments.status.all', value: 'all' },
  { key: 'payments.status.pending', value: 'pending' },
  { key: 'payments.status.authorized', value: 'authorized' },
  { key: 'payments.status.completed', value: 'completed' },
  { key: 'payments.status.refunded', value: 'refunded' },
  { key: 'payments.status.failed', value: 'failed' },
];

/** "Label (n)" when the server sent counts for this facet; the bare label when they are unknown. */
const withFacetCount = (label: string, counts: Record<string, number> | null, key: string) =>
  counts ? `${label} (${facetCount(counts, key)})` : label;

function usePaymentStatusLabel() {
  const t = useTranslations('dashboard');
  return (status: string) => {
    switch (status) {
      case 'pending': return t('payments.status.pending');
      case 'authorized': return t('payments.status.authorized');
      case 'completed': return t('payments.status.completed');
      case 'refunded': return t('payments.status.refunded');
      case 'partially_refunded': return t('payments.status.partiallyRefunded');
      case 'failed': return t('payments.status.failed');
      case 'expired': return t('payments.status.expired');
      case 'transfer_pending': return t('payments.professional.transferPending');
      case 'transfer_failed': return t('payments.professional.transferFailed');
      default: return status.replace(/_/g, ' ');
    }
  };
}

const PaymentStatusBadge = ({ status }: { status: PaymentStatus }) => {
  const statusLabel = usePaymentStatusLabel();
  return (
    <Badge variant="outline" className={`text-xs capitalize ${STATUS_STYLES[status] || 'bg-slate-100'}`}>
      {statusLabel(status)}
    </Badge>
  );
};

// ─── Customer payment types ─────────────────────────────────────────────────

interface CustomerPayment {
  _id: string;
  bookingNumber?: string;
  booking?: {
    _id: string;
    bookingNumber?: string;
    bookingType?: string;
    status?: string;
  };
  professional?: {
    _id: string;
    name?: string;
    email?: string;
    username?: string;
  };
  status: PaymentStatus;
  currency: string;
  amount: number;
  totalWithVat?: number;
  createdAt?: string;
}

interface CustomerPaymentSummary {
  totalPaid: number;
  inEscrow: number;
  refunded: number;
}

// ─── Professional types (existing) ──────────────────────────────────────────

interface PaymentStats {
  totalEarnings: number | null;
  pendingEarnings: number | null;
  completedBookings: number;
  pendingBookings?: number;
  currency: string;
  totalsByCurrency?: Array<{ currency: string; totalEarnings: number; pendingEarnings: number; completedBookings: number; pendingBookings: number }>;
}

interface AccountStatus {
  hasAccount?: boolean;
  isFullyOnboarded?: boolean;
  accountStatus?: string;
  chargesEnabled?: boolean;
  payoutsEnabled?: boolean;
  onboardingCompleted?: boolean;
  detailsSubmitted?: boolean;
}

interface Transaction {
  _id: string;
  date: string | null;
  bookingId?: string | null;
  bookingNumber: string;
  status: string;
  currency: string;
  amount: number;
}

// ─── Main page component ────────────────────────────────────────────────────

export default function PaymentsDashboard() {
  const { user, isAuthenticated, loading: authLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.push('/login?redirect=/dashboard/payments');
    }
  }, [authLoading, isAuthenticated, router]);

  if (authLoading) {
    return (
      <div className="p-6">
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-gray-200 rounded w-1/4"></div>
          <div className="h-32 bg-gray-200 rounded"></div>
        </div>
      </div>
    );
  }

  if (user?.role === 'customer') {
    return <CustomerPaymentsView />;
  }

  return <ProfessionalPaymentsView />;
}

// ═══════════════════════════════════════════════════════════════════════════
// Customer Payment History
// ═══════════════════════════════════════════════════════════════════════════

function CustomerPaymentsView() {
  const t = useTranslations('dashboard');
  const { serviceName } = useCatalogNames();
  const getErrorText = useErrorMessage();
  const { intl } = useFormatLocale();
  const { formatMoney } = useCurrency();
  const API_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:4000';

  const [payments, setPayments] = useState<CustomerPayment[]>([]);
  const [summary, setSummary] = useState<CustomerPaymentSummary | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [statusFilter, setStatusFilter] = useState<'all' | PaymentStatus>('all');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [serviceFilter, setServiceFilter] = useState('all');
  const [services, setServices] = useState<string[]>([]);
  // FT2 #10a: per-option counts from the server; null = unknown (no number shown).
  const [statusCounts, setStatusCounts] = useState<Record<string, number> | null>(null);
  const [serviceCounts, setServiceCounts] = useState<Record<string, number> | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 500);
    return () => clearTimeout(timer);
  }, [search]);

  // Only the latest request may write rows/summary/pages: a slower response
  // for an older filter must never overwrite the current query's results.
  const latestPaymentsRequest = useRef(0);
  const fetchPayments = useCallback(async () => {
    const requestId = ++latestPaymentsRequest.current;
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', '20');
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (debouncedSearch.trim()) params.set('q', debouncedSearch.trim());
      if (serviceFilter !== 'all') params.set('service', serviceFilter);

      const response = await fetch(`${API_URL}/api/bookings/my-payments?${params.toString()}`, {
        credentials: 'include',
      });

      const payload = await response.json();
      if (!response.ok || !payload.success) {
        throw apiErrorFromBody(payload, t('payments.loadFailed'), { status: response.status });
      }
      if (requestId !== latestPaymentsRequest.current) return;

      setPayments(payload.data.payments);
      setSummary(payload.data.summary);
      setTotalPages(payload.data.pagination.totalPages || 1);
      setStatusCounts(readFacetCounts(payload.data.statusCounts));
      setServiceCounts(readFacetCounts(payload.data.serviceCounts));
    } catch (err) {
      if (requestId !== latestPaymentsRequest.current) return;
      setPayments([]);
      setSummary(null);
      setTotalPages(1);
      setStatusCounts(null);
      setServiceCounts(null);
      setError(getErrorText(err, t('payments.loadFailed')));
    } finally {
      if (requestId === latestPaymentsRequest.current) setIsLoading(false);
    }
  }, [API_URL, getErrorText, page, statusFilter, debouncedSearch, serviceFilter, t]);

  // Service options resolve from the customer's own bookings facet.
  useEffect(() => {
    const loadServices = async () => {
      try {
        const response = await fetch(`${API_URL}/api/bookings/my-bookings?page=1&limit=1`, {
          credentials: 'include',
        });
        const payload = await response.json();
        if (response.ok && payload.success && Array.isArray(payload.distinctServices)) {
          setServices(payload.distinctServices);
        }
      } catch {
        // non-blocking
      }
    };
    void loadServices();
  }, [API_URL]);

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white py-10 px-4">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">{t('payments.customer.title')}</h1>
            <p className="text-sm text-gray-600">{t('payments.customer.subtitle')}</p>
          </div>
          <Button variant="outline" onClick={fetchPayments} disabled={isLoading}>
            {isLoading ? (
              <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> {t('payments.refreshing')}</>
            ) : (
              <><RefreshCw className="h-4 w-4 mr-2" /> {t('common.refresh')}</>
            )}
          </Button>
        </div>

        {/* Summary cards */}
        <div className="grid md:grid-cols-3 gap-3">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>{t('payments.summary.totalPaid')}</CardDescription>
              <CardTitle className="text-2xl">
                {summary ? formatMoney(summary.totalPaid) : "—"}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-gray-500">{t('payments.summary.completedPayments')}</CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>{t('payments.summary.inEscrow')}</CardDescription>
              <CardTitle className="text-2xl">
                {summary ? formatMoney(summary.inEscrow) : "—"}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-gray-500">{t('payments.summary.awaitingCompletion')}</CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>{t('payments.summary.refunded')}</CardDescription>
              <CardTitle className="text-2xl">
                {summary ? formatMoney(summary.refunded) : "—"}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-gray-500">{t('payments.summary.totalRefunded')}</CardContent>
          </Card>
        </div>

        {/* Payments table */}
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <CardTitle>{t('payments.table.title')}</CardTitle>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative">
                  <Input
                    aria-label={t('payments.table.search')}
                    placeholder={t('payments.table.search')}
                    value={search}
                    onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                    className="w-64 pl-3 pr-3"
                  />
                </div>
                <Select value={serviceFilter} onValueChange={(val) => { setServiceFilter(val); setPage(1); }}>
                  <SelectTrigger className="w-48">
                    <SelectValue placeholder={t('payments.table.filterService')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('payments.table.allServices')}</SelectItem>
                    {services.map((svc) => (
                      <SelectItem key={svc} value={svc}>{withFacetCount(serviceName(svc), serviceCounts, svc)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={statusFilter} onValueChange={(val) => { setStatusFilter(val as 'all' | PaymentStatus); setPage(1); }}>
                  <SelectTrigger className="w-48">
                    <SelectValue placeholder={t('common.filterStatus')} />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUS_OPTIONS.map(option => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.value === 'all' ? t(option.key) : withFacetCount(t(option.key), statusCounts, option.value)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {error && <p role="alert" className="text-sm text-rose-600 mt-2">{error}</p>}
          </CardHeader>
          <CardContent className="p-0">
            {isLoading ? (
              <div className="p-4 space-y-3">
                {[1, 2, 3, 4, 5].map(i => (
                  <div key={i} className="flex gap-4 py-3 border-b border-gray-50 last:border-0">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-4 flex-1" />
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-5 w-20 rounded-full" />
                  </div>
                ))}
              </div>
            ) : !error && payments.length === 0 ? (
              <div className="py-12 text-center text-sm text-gray-500">
                {t('payments.table.empty')}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-slate-50 text-gray-600 text-xs uppercase tracking-wide">
                    <tr>
                      <th className="px-4 py-3 text-left">{t('payments.table.booking')}</th>
                      <th className="px-4 py-3 text-left">{t('payments.table.professional')}</th>
                      <th className="px-4 py-3 text-left">{t('payments.table.amount')}</th>
                      <th className="px-4 py-3 text-left">{t('payments.table.status')}</th>
                      <th className="px-4 py-3 text-left">{t('payments.table.date')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payments.map((payment) => (
                      <tr
                        key={payment._id}
                        className="hover:bg-slate-50/60"
                      >
                        <td className="px-4 py-4">
                          {payment.booking?._id ? (
                            <Link
                              href={`/bookings/${payment.booking._id}`}
                              className="font-medium text-indigo-700 hover:underline"
                            >
                              {payment.bookingNumber || payment.booking?.bookingNumber || '---'}
                            </Link>
                          ) : (
                            <div className="font-medium text-gray-900">
                              {payment.bookingNumber || payment.booking?.bookingNumber || '---'}
                            </div>
                          )}
                          <div className="text-xs text-gray-500 capitalize">
                            {payment.booking?.bookingType || t('common.notAvailable')}
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="font-medium text-gray-900">
                            {payment.professional?.username || payment.professional?.name || '---'}
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="font-semibold text-gray-900">
                            {formatMoney(payment.totalWithVat ?? payment.amount, payment.currency)}
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <PaymentStatusBadge status={payment.status} />
                        </td>
                        <td className="px-4 py-4 text-gray-600">
                          {payment.createdAt ? new Date(payment.createdAt).toLocaleDateString(intl) : '---'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-gray-600">
                <span>{t('common.pageOf', { page, total: totalPages })}</span>
                <div className="space-x-2">
                  <Button variant="outline" size="sm" disabled={page === 1 || isLoading || search !== debouncedSearch} onClick={() => setPage(p => Math.max(p - 1, 1))}>
                    {t('common.previous')}
                  </Button>
                  <Button variant="outline" size="sm" disabled={page >= totalPages || isLoading || search !== debouncedSearch} onClick={() => setPage(p => p + 1)}>
                    {t('common.next')}
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Professional Payments View (preserved from original)
// ═══════════════════════════════════════════════════════════════════════════

function ProfessionalPaymentsView() {
  const router = useRouter();
  const t = useTranslations('dashboard');
  const { serviceName } = useCatalogNames();
  const { intl } = useFormatLocale();
  const { formatMoney } = useCurrency();
  const statusLabel = usePaymentStatusLabel();
  const [accountStatus, setAccountStatus] = useState<AccountStatus | null>(null);
  const [checkingAccount, setCheckingAccount] = useState(true);
  const [stats, setStats] = useState<PaymentStats>({
    totalEarnings: 0,
    pendingEarnings: 0,
    completedBookings: 0,
    currency: 'EUR',
  });
  const [recentTransactions, setRecentTransactions] = useState<Transaction[]>([]);
  const [txPage, setTxPage] = useState(1);
  const [txTotalPages, setTxTotalPages] = useState(1);
  const [txStatusFilter, setTxStatusFilter] = useState('all');
  // FT2 #10b service filter and FT2 #10a per-option counts (null = unknown).
  const [txServiceFilter, setTxServiceFilter] = useState('all');
  const [txServices, setTxServices] = useState<string[]>([]);
  const [txStatusCounts, setTxStatusCounts] = useState<Record<string, number> | null>(null);
  const [txServiceCounts, setTxServiceCounts] = useState<Record<string, number> | null>(null);
  // Starts true: until the first response arrives nothing is known, so the
  // "no transactions yet" state must not render.
  const [txLoading, setTxLoading] = useState(true);
  const [txSearch, setTxSearch] = useState('');
  const [txDebouncedSearch, setTxDebouncedSearch] = useState('');
  const [txError, setTxError] = useState(false);
  // Bumped by the error's Refresh button to repeat the request that failed
  // (same page, status and search).
  const [txReloadKey, setTxReloadKey] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => { setTxDebouncedSearch(txSearch); setTxPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [txSearch]);
  const API_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:4000';

  useEffect(() => {
    loadPaymentData();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadTransactions = useCallback(async (page: number, status: string, q: string, service: string, signal: AbortSignal) => {
    setTxLoading(true);
    setTxError(false);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '20' });
      if (status !== 'all') params.set('status', status);
      if (service !== 'all') params.set('service', service);
      if (q.trim()) params.set('q', q.trim());
      const transactionsResponse = await fetch(`${API_URL}/api/professional/transactions?${params.toString()}`, {
        credentials: 'include', signal,
      });

      if (!transactionsResponse.ok) throw new Error("Transactions request failed");
      const transactionsData = await transactionsResponse.json();
      if (signal.aborted) return;
      // An ok response with success:false is a failure too: the catch clears
      // the previous rows so the table never shows another filter's results.
      if (!transactionsData.success) throw new Error("Transactions request failed");
      setRecentTransactions(transactionsData.data);
      setTxTotalPages(transactionsData.pagination?.totalPages || 1);
      setTxStatusCounts(readFacetCounts(transactionsData.statusCounts));
      setTxServiceCounts(readFacetCounts(transactionsData.serviceCounts));
      if (Array.isArray(transactionsData.services)) {
        setTxServices(transactionsData.services.filter((svc: unknown): svc is string => typeof svc === 'string' && svc.length > 0));
      }
      setTxPage(Math.min(transactionsData.pagination?.page || page, Math.max(1, transactionsData.pagination?.totalPages || 1)));
    } catch {
      // Keep the requested page (Refresh repeats it) but drop the rows and the
      // page count: both belonged to an earlier query.
      if (!signal.aborted) {
        setRecentTransactions([]); setTxTotalPages(1); setTxError(true);
        setTxStatusCounts(null); setTxServiceCounts(null);
      }
    } finally {
      if (!signal.aborted) setTxLoading(false);
    }
  }, [API_URL]);

  useEffect(() => {
    const controller = new AbortController();
    void loadTransactions(txPage, txStatusFilter, txDebouncedSearch, txServiceFilter, controller.signal);
    return () => controller.abort();
  }, [txPage, txStatusFilter, txDebouncedSearch, txServiceFilter, txReloadKey, loadTransactions]);

  const loadPaymentData = async () => {
    setCheckingAccount(true);
    try {
      try {
        const accountResponse = await fetch(`${API_URL}/api/stripe/connect/account-status`, {
          credentials: 'include',
        });

        if (accountResponse.ok) {
          const accountData = await accountResponse.json();
          if (accountData.success && accountData.data) {
            setAccountStatus({
              ...accountData.data,
              hasAccount: true,
              isFullyOnboarded: accountData.data.onboardingCompleted && accountData.data.chargesEnabled,
            });
          }
        }
      } catch (err) {
        console.error('Error loading account status:', err);
      }

      try {
        const statsResponse = await fetch(`${API_URL}/api/professional/payment-stats`, {
          credentials: 'include',
        });

        if (statsResponse.ok) {
          const statsData = await statsResponse.json();
          if (statsData.success) {
            setStats(statsData.data);
          }
        }
      } catch {
        console.log('Stats endpoint not available yet');
      }

    } finally {
      setCheckingAccount(false);
    }
  };

  // Transactions load through the paged effect below (page + status filter).

  const handleSetupStripe = () => {
    router.push('/professional/stripe/setup');
  };

  const handleOpenDashboard = async () => {
    try {
      const response = await fetch(`${API_URL}/api/stripe/connect/dashboard-link`, {
        credentials: 'include',
      });

      const data = await response.json();

      if (data.success) {
        window.open(data.data.url, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      console.error('Error opening dashboard:', err);
    }
  };

  if (checkingAccount) {
    return (
      <div className="p-6">
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-gray-200 rounded w-1/4"></div>
          <div className="h-32 bg-gray-200 rounded"></div>
        </div>
      </div>
    );
  }

  const hasAccount = accountStatus?.hasAccount || false;
  const isFullyOnboarded = accountStatus?.isFullyOnboarded || false;
  const needsSetup = !hasAccount || !isFullyOnboarded;

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900">{t('payments.professional.title')}</h1>
        <p className="text-gray-600 mt-1">{t('payments.professional.subtitle')}</p>
      </div>

      <div className="bg-white rounded-lg shadow-md p-6 mb-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-semibold text-gray-900">{t('payments.professional.stripeAccount')}</h2>
          {isFullyOnboarded && (
            <button
              type="button"
              onClick={handleOpenDashboard}
              className="text-blue-600 hover:text-blue-700 font-medium text-sm"
            >
              {t('payments.professional.openDashboard')}
            </button>
          )}
        </div>

        {needsSetup ? (
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-6">
            <div className="flex items-start">
              <svg className="h-6 w-6 text-blue-600 mr-3 mt-0.5" aria-hidden="true" focusable="false" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <div className="flex-1">
                <h3 className="text-blue-900 font-semibold mb-1">
                  {!hasAccount ? t('payments.professional.connectTitle') : t('payments.professional.completeTitle')}
                </h3>
                <p className="text-blue-800 text-sm mb-4">
                  {!hasAccount
                    ? t('payments.professional.connectDescription')
                    : t('payments.professional.completeDescription')
                  }
                </p>
                <button
                  type="button"
                  onClick={handleSetupStripe}
                  className="bg-blue-600 text-white px-6 py-2.5 rounded-lg hover:bg-blue-700 font-medium"
                >
                  {!hasAccount ? t('payments.professional.connectButton') : t('payments.professional.completeButton')}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center">
              <div className="flex-shrink-0">
                <div className="h-12 w-12 rounded-full bg-green-100 flex items-center justify-center">
                  <svg className="h-6 w-6 text-green-600" aria-hidden="true" focusable="false" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                </div>
              </div>
              <div className="ml-4">
                <h3 className="text-lg font-semibold text-gray-900">{t('payments.professional.accountActive')}</h3>
                <p className="text-gray-600 text-sm">{t('payments.professional.accountActiveDescription')}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="border rounded-lg p-4">
                <p className="text-sm text-gray-500">{t('payments.professional.status')}</p>
                <p className="text-lg font-semibold text-gray-900 mt-1 capitalize">
                  {accountStatus?.accountStatus || t('payments.professional.active')}
                </p>
              </div>
              <div className="border rounded-lg p-4">
                <p className="text-sm text-gray-500">{t('payments.professional.charges')}</p>
                <p className="text-lg font-semibold text-gray-900 mt-1">
                  {accountStatus?.chargesEnabled ? t('common.enabled') : t('common.disabled')}
                </p>
              </div>
              <div className="border rounded-lg p-4">
                <p className="text-sm text-gray-500">{t('payments.professional.payouts')}</p>
                <p className="text-lg font-semibold text-gray-900 mt-1">
                  {accountStatus?.payoutsEnabled ? t('common.enabled') : t('common.disabled')}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {isFullyOnboarded && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
            <div className="bg-white rounded-lg shadow-md p-6">
              <div className="flex items-center justify-between mb-2">
                <p className="text-gray-600 text-sm">{t('payments.professional.totalEarnings')}</p>
                <svg className="h-5 w-5 text-green-500" aria-hidden="true" focusable="false" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <p className="text-3xl font-bold text-gray-900">
                {stats.totalEarnings != null
                  ? formatMoney(stats.totalEarnings, stats.currency === 'MULTI' ? undefined : stats.currency)
                  : (stats.totalsByCurrency?.length
                    ? stats.totalsByCurrency.map((bucket) => formatMoney(bucket.totalEarnings, bucket.currency)).join(' + ')
                    : '—')}
              </p>
              <p className="text-sm text-gray-500 mt-1">
                {t('payments.professional.fromCompletedBookings', { count: stats.completedBookings })}
              </p>
            </div>

            <div className="bg-white rounded-lg shadow-md p-6">
              <div className="flex items-center justify-between mb-2">
                <p className="text-gray-600 text-sm">{t('payments.professional.pendingEarnings')}</p>
                <svg className="h-5 w-5 text-yellow-500" aria-hidden="true" focusable="false" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <p className="text-3xl font-bold text-gray-900">
                {stats.pendingEarnings != null
                  ? formatMoney(stats.pendingEarnings, stats.currency === 'MULTI' ? undefined : stats.currency)
                  : (stats.totalsByCurrency?.length
                    ? stats.totalsByCurrency.map((bucket) => formatMoney(bucket.pendingEarnings, bucket.currency)).join(' + ')
                    : '—')}
              </p>
              <p className="text-sm text-gray-500 mt-1">
                {stats.pendingBookings != null
                  ? t('payments.professional.pendingBookingsCount', { count: stats.pendingBookings })
                  : t('payments.professional.fromActiveBookings')}
              </p>
            </div>

            <div className="bg-white rounded-lg shadow-md p-6">
              <div className="flex items-center justify-between mb-2">
                <p className="text-gray-600 text-sm">{t('payments.professional.completedJobs')}</p>
                <svg className="h-5 w-5 text-blue-500" aria-hidden="true" focusable="false" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <p className="text-3xl font-bold text-gray-900">
                {stats.completedBookings}
              </p>
              <p className="text-sm text-gray-500 mt-1">
                {t('payments.professional.allTime')}
              </p>
            </div>
          </div>

          <div className="bg-white rounded-lg shadow-md p-6">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between mb-4">
              <h2 className="text-xl font-semibold text-gray-900">{t('payments.professional.recentTransactions')}</h2>
              <Input
                aria-label={t('payments.table.search')}
                placeholder={t('payments.table.search')}
                value={txSearch}
                onChange={e => setTxSearch(e.target.value)}
                className="md:max-w-sm"
              />
              <Select value={txServiceFilter} onValueChange={(val) => { setTxServiceFilter(val); setTxPage(1); }}>
                <SelectTrigger className="w-48" aria-label={t('payments.table.filterService')}>
                  <SelectValue placeholder={t('payments.table.filterService')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('payments.table.allServices')}</SelectItem>
                  {txServices.map((svc) => (
                    <SelectItem key={svc} value={svc}>{withFacetCount(serviceName(svc), txServiceCounts, svc)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={txStatusFilter} onValueChange={(val) => { setTxStatusFilter(val); setTxPage(1); }}>
                <SelectTrigger className="w-56">
                  <SelectValue placeholder={t('common.filterStatus')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('payments.status.all')}</SelectItem>
                  <SelectItem value="pending">{withFacetCount(t('payments.status.pending'), txStatusCounts, 'pending')}</SelectItem>
                  <SelectItem value="authorized">{withFacetCount(t('payments.status.authorized'), txStatusCounts, 'authorized')}</SelectItem>
                  <SelectItem value="completed">{withFacetCount(t('payments.status.completed'), txStatusCounts, 'completed')}</SelectItem>
                  <SelectItem value="transfer_pending">{withFacetCount(t('payments.professional.transferPending'), txStatusCounts, 'transfer_pending')}</SelectItem>
                  <SelectItem value="transfer_failed">{withFacetCount(t('payments.professional.transferFailed'), txStatusCounts, 'transfer_failed')}</SelectItem>
                  <SelectItem value="refunded">{withFacetCount(t('payments.status.refunded'), txStatusCounts, 'refunded')}</SelectItem>
                  <SelectItem value="partially_refunded">{withFacetCount(t('payments.status.partiallyRefunded'), txStatusCounts, 'partially_refunded')}</SelectItem>
                  <SelectItem value="failed">{withFacetCount(t('payments.status.failed'), txStatusCounts, 'failed')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {txError && (
              <div role="alert" className="flex items-center justify-between gap-3 text-sm text-red-600">
                <p>{t('payments.loadFailed')}</p>
                <Button variant="outline" size="sm" onClick={() => setTxReloadKey(k => k + 1)}>
                  <RefreshCw className="h-4 w-4 mr-2" /> {t('common.refresh')}
                </Button>
              </div>
            )}
            {txError ? null : txLoading ? (
              // The previous query's rows are hidden until this one answers.
              <div className="space-y-3 py-2" aria-busy="true">
                {[1, 2, 3].map(i => (
                  <div key={i} className="flex gap-4 py-3">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-4 flex-1" />
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="h-4 w-24" />
                  </div>
                ))}
              </div>
            ) : recentTransactions.length === 0 && (txStatusFilter !== 'all' || txServiceFilter !== 'all' || txDebouncedSearch.trim()) ? (
              // A filter or search matched nothing; the professional may still have transactions.
              <p className="py-8 text-center text-sm text-gray-500">{t('payments.table.empty')}</p>
            ) : recentTransactions.length === 0 ? (
              <div className="text-center py-8">
                <svg className="mx-auto h-12 w-12 text-gray-400" aria-hidden="true" focusable="false" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                </svg>
                <p className="mt-2 text-gray-600">{t('payments.professional.noTransactions')}</p>
                <p className="text-sm text-gray-500">{t('payments.professional.noTransactionsDescription')}</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200">
                  <thead>
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                        {t('payments.table.date')}
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                        {t('payments.table.booking')}
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                        {t('payments.table.status')}
                      </th>
                      <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                        {t('payments.table.amount')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-gray-200">
                    {recentTransactions.map((transaction) => (
                      <tr key={transaction._id} className="hover:bg-gray-50">
                        <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-900">
                          {transaction.date ? new Date(transaction.date).toLocaleDateString(intl) : t('payments.table.unknownDate')}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-900">
                          {transaction.bookingId ? (
                            <Link
                              href={`/bookings/${transaction.bookingId}`}
                              className="font-medium text-indigo-700 hover:underline"
                            >
                              #{transaction.bookingNumber}
                            </Link>
                          ) : (
                            <>#{transaction.bookingNumber}</>
                          )}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            transaction.status === 'completed' ? 'bg-green-100 text-green-800' :
                            transaction.status === 'pending' ? 'bg-yellow-100 text-yellow-800' :
                            'bg-gray-100 text-gray-800'
                          }`}>
                            {statusLabel(transaction.status)}
                          </span>
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-900 text-right font-medium">
                          {formatMoney(transaction.amount, transaction.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!txError && !txLoading && txTotalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-gray-600">
                <span>{t('common.pageOf', { page: txPage, total: txTotalPages })}</span>
                <div className="space-x-2">
                  <Button variant="outline" size="sm" disabled={txPage === 1 || txLoading} onClick={() => setTxPage(p => Math.max(p - 1, 1))}>
                    {t('common.previous')}
                  </Button>
                  <Button variant="outline" size="sm" disabled={txPage >= txTotalPages || txLoading} onClick={() => setTxPage(p => p + 1)}>
                    {t('common.next')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
