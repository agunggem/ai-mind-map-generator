import React, { useState, useEffect, useCallback } from 'react';

interface AdminUserRecord {
  userCode: string;
  totalQuota: number;
  usedCount: number;
  remainingQuota: number;
  paidQuotaAdded: number;
  isBlocked: boolean;
  isLocked: boolean;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
}

interface VoucherRecord {
  code: string;
  quotaAmount: number;
  note: string | null;
  createdAt: string;
  redeemedBy: string | null;
  redeemedAt: string | null;
}

interface AdminOverviewData {
  stats: {
    totalUsers: number;
    lockedUsers: number;
    totalAiUses: number;
    activeVouchers: number;
    redeemedVouchers: number;
    freeQuotaLimit: number;
    whatsappNumber: string;
    storageMode: 'postgres' | 'memory';
  };
  users: AdminUserRecord[];
  vouchers: VoucherRecord[];
}

const PRESET_QUOTAS = [5, 10, 25, 50, 100];

const AdminPanel: React.FC = () => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [activeTab, setActiveTab] = useState<'vouchers' | 'users'>('vouchers');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Voucher creation form
  const [voucherQuota, setVoucherQuota] = useState<number>(10);
  const [voucherCount, setVoucherCount] = useState<number>(1);
  const [voucherNote, setVoucherNote] = useState('');
  const [isCreatingVoucher, setIsCreatingVoucher] = useState(false);
  const [latestCreatedVouchers, setLatestCreatedVouchers] = useState<VoucherRecord[]>([]);

  // Direct top-up form
  const [topUpUserCode, setTopUpUserCode] = useState('');
  const [topUpAmount, setTopUpAmount] = useState<number>(10);
  const [topUpNote, setTopUpNote] = useState('');
  const [isToppingUp, setIsToppingUp] = useState(false);

  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const loadOverview = useCallback(async (q = '') => {
    const url = q.trim()
      ? `/api/admin/overview?q=${encodeURIComponent(q.trim())}`
      : '/api/admin/overview';
    const res = await fetch(url, { cache: 'no-store' });
    if (res.status === 401) {
      setIsAuthenticated(false);
      setOverview(null);
      return false;
    }
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || 'Gagal memuat dashboard admin.');
    }
    const data = (await res.json()) as AdminOverviewData;
    setOverview(data);
    setIsAuthenticated(true);
    return true;
  }, []);

  useEffect(() => {
    void loadOverview()
      .catch(() => {
        setIsAuthenticated(false);
      })
      .finally(() => setCheckingAuth(false));
  }, [loadOverview]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoggingIn(true);
    setLoginError(null);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Login admin gagal.');
      }
      setPassword('');
      await loadOverview();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Login admin gagal.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/admin/login', { method: 'DELETE' });
    setIsAuthenticated(false);
    setOverview(null);
  };

  const handleCreateVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCreatingVoucher(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/admin/vouchers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quotaAmount: voucherQuota,
          count: voucherCount,
          note: voucherNote,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        vouchers?: VoucherRecord[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Gagal membuat voucher.');
      }
      const created = data.vouchers || [];
      setLatestCreatedVouchers(created);
      setVoucherNote('');
      setStatusMessage({
        type: 'success',
        text: `Berhasil membuat ${created.length} kode voucher (+${voucherQuota} kuota).`,
      });
      await loadOverview(searchQuery);
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membuat voucher.',
      });
    } finally {
      setIsCreatingVoucher(false);
    }
  };

  const handleTopUp = async (options: {
    userCode: string;
    amount: number;
    note?: string;
    setBlocked?: boolean;
  }) => {
    setIsToppingUp(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/admin/topup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(options),
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: AdminUserRecord;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Gagal memperbarui kuota pengguna.');
      }
      setStatusMessage({
        type: 'success',
        text:
          typeof options.setBlocked === 'boolean' && options.amount === 0
            ? `Status blokir ${options.userCode.toUpperCase()} berhasil diperbarui.`
            : `Kuota ${options.userCode.toUpperCase()} berhasil ditambah +${options.amount} (sisa sekarang: ${data.user?.remainingQuota ?? '-'}).`,
      });
      setTopUpUserCode('');
      setTopUpNote('');
      await loadOverview(searchQuery);
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui kuota.',
      });
    } finally {
      setIsToppingUp(false);
    }
  };

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(key);
      setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      // ignore
    }
  };

  const buildVoucherWaReply = (v: VoucherRecord) => {
    const appUrl = window.location.origin;
    return `Terima kasih atas pembayarannya! 🙏\n\nBerikut kode voucher aktivasi kuota AI Mind Map Generator Anda (+${v.quotaAmount} pemakaian):\n\n*${v.code}*\n\nCara menggunakan:\n1. Buka ${appUrl}\n2. Masukkan kode di kolom "Masukkan Kode Voucher dari Admin"\n3. Klik "Aktifkan Voucher" — kuota langsung aktif otomatis! ✨`;
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-[#0b1120] text-slate-200 flex items-center justify-center">
        <div className="flex items-center gap-3">
          <div className="w-6 h-6 border-2 border-sky-400 border-t-transparent rounded-full animate-spin" />
          <span className="text-sm">Memeriksa sesi admin...</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-[#0b1120] text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-[#0f172a] border border-slate-700/90 rounded-2xl p-6 sm:p-8 shadow-2xl">
          <div className="flex items-center gap-3 mb-6">
            <img
              src="/assets/aistudio/logo_produksi_82e572a0.jpeg"
              alt="RAEP Applications"
              className="w-11 h-11 rounded-xl object-cover border border-slate-700"
            />
            <div>
              <h1 className="text-xl font-bold text-white">Panel Admin</h1>
              <p className="text-xs text-slate-400">
                Kelola Kuota & Voucher · AI Mind Map Generator
              </p>
            </div>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label
                htmlFor="admin-password"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5"
              >
                Password Admin
              </label>
              <input
                id="admin-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password admin..."
                className="w-full px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/30 outline-none text-sm text-white"
                autoFocus
              />
            </div>

            {loginError && (
              <div className="rounded-lg border border-red-800/80 bg-red-950/50 px-3.5 py-2.5 text-xs text-red-300">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={isLoggingIn || !password.trim()}
              className="w-full py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
            >
              {isLoggingIn ? 'Memverifikasi...' : 'Masuk ke Panel Admin'}
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-slate-800 text-center">
            <a
              href="/"
              className="text-xs text-slate-400 hover:text-sky-300 transition-colors"
            >
              ← Kembali ke Aplikasi Utama
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0b1120] text-slate-100 p-4 sm:p-6 lg:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Top Bar */}
        <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/logo_produksi_82e572a0.jpeg"
              alt="RAEP Applications"
              className="w-10 h-10 rounded-xl object-cover border border-slate-700"
            />
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-white">
                Dashboard Admin Kuota & Voucher
              </h1>
              <p className="text-xs text-slate-400">
                RAEP Applications · Storage:{' '}
                <span className="text-teal-400 font-semibold">
                  {overview?.stats.storageMode === 'postgres'
                    ? 'Neon Postgres Aktif'
                    : 'Mode Memori Lokal'}
                </span>{' '}
                · Gratis Awal: {overview?.stats.freeQuotaLimit ?? 3}x
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="/"
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 transition-colors"
            >
              Buka Aplikasi
            </a>
            <button
              type="button"
              onClick={() => void loadOverview(searchQuery)}
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-sky-300 transition-colors cursor-pointer"
            >
              🔄 Muat Ulang
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="px-3.5 py-2 rounded-lg bg-red-950/60 hover:bg-red-900/70 border border-red-800/70 text-xs font-medium text-red-300 transition-colors cursor-pointer"
            >
              Keluar
            </button>
          </div>
        </header>

        {/* Stats Cards */}
        {overview && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-4">
              <p className="text-xs text-slate-400">Total Pengguna</p>
              <p className="text-2xl font-bold text-white mt-1 tabular-nums">
                {overview.stats.totalUsers}
              </p>
            </div>
            <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-4">
              <p className="text-xs text-slate-400">Terkunci (Kuota Habis)</p>
              <p className="text-2xl font-bold text-amber-400 mt-1 tabular-nums">
                {overview.stats.lockedUsers}
              </p>
            </div>
            <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-4">
              <p className="text-xs text-slate-400">Total Pemakaian AI</p>
              <p className="text-2xl font-bold text-sky-400 mt-1 tabular-nums">
                {overview.stats.totalAiUses}
              </p>
            </div>
            <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-4">
              <p className="text-xs text-slate-400">Voucher Aktif / Terpakai</p>
              <p className="text-2xl font-bold text-teal-400 mt-1 tabular-nums">
                {overview.stats.activeVouchers}{' '}
                <span className="text-sm font-medium text-slate-500">
                  / {overview.stats.redeemedVouchers}
                </span>
              </p>
            </div>
          </div>
        )}

        {statusMessage && (
          <div
            className={`rounded-xl px-4 py-3 text-sm border ${
              statusMessage.type === 'success'
                ? 'bg-emerald-950/50 border-emerald-700/70 text-emerald-300'
                : 'bg-red-950/50 border-red-800/70 text-red-300'
            }`}
          >
            {statusMessage.text}
          </div>
        )}

        {/* Tabs */}
        <div className="inline-flex bg-slate-900 border border-slate-800 rounded-xl p-1">
          <button
            type="button"
            onClick={() => setActiveTab('vouchers')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
              activeTab === 'vouchers'
                ? 'bg-sky-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            🎟️ Buat & Kelola Voucher WA
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
              activeTab === 'users'
                ? 'bg-sky-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            👥 Daftar Pengguna & Top-Up Langsung
          </button>
        </div>

        {/* TAB 1: VOUCHERS */}
        {activeTab === 'vouchers' && (
          <div className="space-y-6">
            <form
              onSubmit={handleCreateVoucher}
              className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5 sm:p-6 space-y-4"
            >
              <div>
                <h2 className="text-base font-bold text-white">
                  Buat Kode Voucher Top-Up (Sekali Pakai)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Buat kode voucher setelah user membayar di WA, lalu salin dan kirimkan ke pembeli.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {PRESET_QUOTAS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setVoucherQuota(preset)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      voucherQuota === preset
                        ? 'bg-sky-500 text-slate-950 border-sky-400'
                        : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                    }`}
                  >
                    +{preset} Kuota
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Jumlah Kuota per Voucher
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={voucherQuota}
                    onChange={(e) => setVoucherQuota(Number(e.target.value) || 1)}
                    className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Jumlah Kode Dibuat
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={voucherCount}
                    onChange={(e) => setVoucherCount(Number(e.target.value) || 1)}
                    className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Catatan Pembeli (Opsional)
                  </label>
                  <input
                    type="text"
                    value={voucherNote}
                    onChange={(e) => setVoucherNote(e.target.value)}
                    placeholder="Contoh: Budi - QRIS Rp25rb"
                    className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white outline-none focus:border-sky-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isCreatingVoucher}
                className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:bg-slate-700 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
              >
                {isCreatingVoucher ? 'Membuat...' : '+ Buat Kode Voucher'}
              </button>

              {latestCreatedVouchers.length > 0 && (
                <div className="mt-4 pt-4 border-t border-slate-800 space-y-2.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-teal-400">
                    Voucher Baru Siap Dikirim ke WA Pembeli:
                  </p>
                  {latestCreatedVouchers.map((v) => (
                    <div
                      key={v.code}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3.5 rounded-xl bg-slate-950 border border-teal-700/60"
                    >
                      <div>
                        <span className="font-mono text-base font-bold text-teal-300 tracking-wider">
                          {v.code}
                        </span>
                        <span className="ml-2.5 text-xs text-slate-400">
                          +{v.quotaAmount} kuota{v.note ? ` · ${v.note}` : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => copyText(v.code, `code-${v.code}`)}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                        >
                          {copiedCode === `code-${v.code}` ? 'Tersalin ✓' : 'Salin Kode'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            copyText(buildVoucherWaReply(v), `wa-${v.code}`)
                          }
                          className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-slate-950 cursor-pointer"
                        >
                          {copiedCode === `wa-${v.code}`
                            ? 'Pesan WA Tersalin ✓'
                            : '📋 Salin Balasan WA'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </form>

            {/* Voucher History List */}
            <div className="rounded-2xl bg-slate-900/80 border border-slate-800 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-800">
                <h3 className="text-sm font-bold text-white">Riwayat Voucher Terbaru</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-slate-950/70 text-slate-400 text-xs uppercase">
                    <tr>
                      <th className="px-4 py-3">Kode</th>
                      <th className="px-4 py-3">Kuota</th>
                      <th className="px-4 py-3">Catatan</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {(overview?.vouchers || []).length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-8 text-center text-slate-500"
                        >
                          Belum ada kode voucher dibuat.
                        </td>
                      </tr>
                    ) : (
                      (overview?.vouchers || []).map((v) => (
                        <tr key={v.code} className="hover:bg-slate-800/30">
                          <td className="px-4 py-3 font-mono font-bold text-sky-300 whitespace-nowrap">
                            {v.code}
                          </td>
                          <td className="px-4 py-3 tabular-nums font-semibold text-white">
                            +{v.quotaAmount}
                          </td>
                          <td className="px-4 py-3 text-slate-300">
                            {v.note || <span className="text-slate-600">—</span>}
                          </td>
                          <td className="px-4 py-3">
                            {v.redeemedAt ? (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-800 text-slate-400">
                                Terpakai oleh {v.redeemedBy}
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-950 text-emerald-400 border border-emerald-800/70">
                                Aktif (Belum Dipakai)
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {!v.redeemedAt && (
                              <button
                                type="button"
                                onClick={() =>
                                  copyText(buildVoucherWaReply(v), `tbl-${v.code}`)
                                }
                                className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-medium text-emerald-300 cursor-pointer"
                              >
                                {copiedCode === `tbl-${v.code}`
                                  ? 'Tersalin ✓'
                                  : 'Salin Pesan WA'}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: USERS & DIRECT TOP-UP */}
        {activeTab === 'users' && (
          <div className="space-y-6">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleTopUp({
                  userCode: topUpUserCode,
                  amount: topUpAmount,
                  note: topUpNote,
                });
              }}
              className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5 sm:p-6 space-y-4"
            >
              <div>
                <h2 className="text-base font-bold text-white">
                  Top-Up Langsung via ID Pengguna
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Masukkan ID Pengguna dari chat WA user (misal USR-7K9M2P) untuk langsung membuka blokir & menambah kuotanya.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    ID Pengguna
                  </label>
                  <input
                    type="text"
                    value={topUpUserCode}
                    onChange={(e) => setTopUpUserCode(e.target.value.toUpperCase())}
                    placeholder="USR-XXXXXX"
                    className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 font-mono text-sm text-white uppercase outline-none focus:border-sky-500"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Tambah Kuota
                  </label>
                  <input
                    type="number"
                    value={topUpAmount}
                    onChange={(e) => setTopUpAmount(Number(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Catatan Nama / Pembayaran
                  </label>
                  <input
                    type="text"
                    value={topUpNote}
                    onChange={(e) => setTopUpNote(e.target.value)}
                    placeholder="Contoh: Ibu Ani - Transfer Mandiri"
                    className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white outline-none focus:border-sky-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isToppingUp || !topUpUserCode.trim()}
                className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-700 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
              >
                {isToppingUp ? 'Menyimpan...' : 'Tambah Kuota & Buka Akses'}
              </button>
            </form>

            {/* Users Table */}
            <div className="rounded-2xl bg-slate-900/80 border border-slate-800 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-white">Daftar Pengguna</h3>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void loadOverview(searchQuery);
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari ID USR-... atau nama..."
                    className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white outline-none focus:border-sky-500"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    Cari
                  </button>
                </form>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-slate-950/70 text-slate-400 text-xs uppercase">
                    <tr>
                      <th className="px-4 py-3">ID Pengguna</th>
                      <th className="px-4 py-3">Sisa / Total</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Catatan</th>
                      <th className="px-4 py-3 text-right">Aksi Cepat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {(overview?.users || []).length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-8 text-center text-slate-500"
                        >
                          Belum ada pengguna tercatat.
                        </td>
                      </tr>
                    ) : (
                      (overview?.users || []).map((u) => (
                        <tr key={u.userCode} className="hover:bg-slate-800/30">
                          <td className="px-4 py-3 font-mono font-bold text-sky-300 whitespace-nowrap">
                            {u.userCode}
                          </td>
                          <td className="px-4 py-3 tabular-nums">
                            <span
                              className={
                                u.remainingQuota === 0
                                  ? 'text-red-400 font-bold'
                                  : 'text-teal-300 font-bold'
                              }
                            >
                              {u.remainingQuota}
                            </span>
                            <span className="text-slate-500">
                              {' '}
                              / {u.totalQuota} (pakai {u.usedCount})
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            {u.isBlocked ? (
                              <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-950 text-red-400 border border-red-800/70">
                                Diblokir
                              </span>
                            ) : u.isLocked ? (
                              <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-950 text-amber-300 border border-amber-800/70">
                                Kuota Habis
                              </span>
                            ) : (
                              <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-950 text-emerald-400 border border-emerald-800/70">
                                Aktif
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-300">
                            {u.note || <span className="text-slate-600">—</span>}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                            {[5, 10, 25].map((amt) => (
                              <button
                                key={amt}
                                type="button"
                                disabled={isToppingUp}
                                onClick={() =>
                                  void handleTopUp({
                                    userCode: u.userCode,
                                    amount: amt,
                                  })
                                }
                                className="px-2.5 py-1 rounded-md bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-700/60 text-xs font-semibold text-emerald-300 cursor-pointer"
                              >
                                +{amt}
                              </button>
                            ))}
                            <button
                              type="button"
                              disabled={isToppingUp}
                              onClick={() =>
                                void handleTopUp({
                                  userCode: u.userCode,
                                  amount: 0,
                                  setBlocked: !u.isBlocked,
                                })
                              }
                              className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-300 cursor-pointer"
                            >
                              {u.isBlocked ? 'Buka Blokir' : 'Blokir'}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminPanel;
