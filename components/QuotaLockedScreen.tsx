import React, { useState } from 'react';
import {
  redeemVoucherCode,
  type UserQuotaStatus,
} from '../services/geminiService';

interface QuotaLockedScreenProps {
  quota: UserQuotaStatus;
  onQuotaUpdated: (next: UserQuotaStatus) => void;
  onRefreshQuota: () => Promise<void>;
  onBackHome?: () => void;
  isModal?: boolean;
  onCloseModal?: () => void;
}

function formatWaDisplay(waInternational: string): string {
  const digits = waInternational.replace(/\D/g, '');
  const local = digits.startsWith('62') ? `0${digits.slice(2)}` : digits;
  if (local.length === 12) {
    return `${local.slice(0, 4)}-${local.slice(4, 8)}-${local.slice(8)}`;
  }
  return local || '0851-7248-1940';
}

export function buildWhatsappTopUpUrl(quota: UserQuotaStatus): string {
  const waNumber = quota.whatsappNumber || '6285172481940';
  const text = `Halo Admin RAEP Applications, saya ingin melakukan pembayaran untuk penambahan kuota AI Mind Map Generator.\n\nID Pengguna: ${quota.userCode}\nPemakaian saat ini: ${quota.usedCount}/${quota.totalQuota}\n\nMohon info paket kuota dan nomor rekening/QRIS pembayarannya. Terima kasih.`;
  return `https://wa.me/${waNumber}?text=${encodeURIComponent(text)}`;
}

const QuotaLockedScreen: React.FC<QuotaLockedScreenProps> = ({
  quota,
  onQuotaUpdated,
  onRefreshQuota,
  onBackHome,
  isModal = false,
  onCloseModal,
}) => {
  const [voucherCode, setVoucherCode] = useState('');
  const [isRedeeming, setIsRedeeming] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  const waDisplay = formatWaDisplay(quota.whatsappNumber);
  const waUrl = buildWhatsappTopUpUrl(quota);

  const handleCopyUserId = async () => {
    try {
      await navigator.clipboard.writeText(quota.userCode);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voucherCode.trim()) {
      setError('Masukkan kode voucher dari admin terlebih dahulu.');
      return;
    }

    setIsRedeeming(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const res = await redeemVoucherCode(voucherCode);
      setSuccessMsg(res.message);
      setVoucherCode('');
      if (res.quota) {
        onQuotaUpdated(res.quota);
      } else {
        await onRefreshQuota();
      }
      if (isModal && onCloseModal) {
        setTimeout(() => onCloseModal(), 1200);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal memverifikasi kode voucher.'
      );
    } finally {
      setIsRedeeming(false);
    }
  };

  const handleCheckStatus = async () => {
    setIsChecking(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await onRefreshQuota();
    } finally {
      setIsChecking(false);
    }
  };

  const card = (
    <div className="w-full max-w-xl bg-[#0f172a] border border-slate-700/90 rounded-2xl shadow-2xl shadow-black/60 overflow-hidden">
      {/* Header */}
      <div className="px-6 pt-6 pb-5 border-b border-slate-800/90 bg-gradient-to-b from-slate-900 to-[#0f172a]">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/logo_produksi_82e572a0.jpeg"
              alt="Logo RAEP Applications"
              className="w-11 h-11 rounded-xl object-cover border border-slate-700 shrink-0"
            />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-sky-400">
                RAEP Applications · AI Mind Map Generator
              </p>
              <h2 className="text-xl sm:text-2xl font-bold text-white leading-tight mt-0.5">
                {isModal
                  ? 'Isi Ulang Kuota / Aktivasi Voucher'
                  : quota.isBlocked
                  ? 'Akses Akun Sedang Dibatasi'
                  : 'Kuota Pemakaian Anda Telah Habis'}
              </h2>
            </div>
          </div>

          {isModal && onCloseModal && (
            <button
              type="button"
              onClick={onCloseModal}
              className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
              aria-label="Tutup"
            >
              ✕
            </button>
          )}
        </div>

        <p className="mt-3 text-sm text-slate-300 leading-relaxed">
          {isModal
            ? 'Tambah kuota pemakaian AI Anda kapan saja melalui WhatsApp admin atau masukkan kode voucher yang sudah Anda terima.'
            : quota.isBlocked
            ? 'Akses perangkat ini sedang dinonaktifkan sementara oleh admin. Silakan hubungi admin melalui WhatsApp untuk informasi lebih lanjut.'
            : 'Anda telah mencapai batas pemakaian kuota Anda. Untuk melanjutkan menggunakan AI Mind Map Generator, silakan hubungi admin melalui WhatsApp untuk melakukan pembayaran & top-up kuota.'}
        </p>
      </div>

      {/* Body */}
      <div className="p-6 space-y-5">
        {/* User Identity Box */}
        <div className="rounded-xl bg-slate-900/90 border border-slate-700/80 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <p className="text-xs text-slate-400">ID Pengguna Anda (Sebutkan saat chat WA)</p>
            <div className="flex items-center gap-2.5 mt-1">
              <span className="font-mono text-lg font-bold tracking-wider text-sky-300">
                {quota.userCode}
              </span>
              <button
                type="button"
                onClick={handleCopyUserId}
                className="px-2.5 py-1 text-xs font-medium rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 transition-colors"
              >
                {copiedId ? 'Tersalin ✓' : 'Salin ID'}
              </button>
            </div>
          </div>
          <div className="text-left sm:text-right tabular-nums">
            <p className="text-xs text-slate-400">Status Kuota</p>
            <p className="text-sm font-semibold mt-1">
              <span className={quota.remainingQuota === 0 ? 'text-red-400' : 'text-teal-400'}>
                Sisa {quota.remainingQuota}
              </span>
              <span className="text-slate-500"> / {quota.totalQuota} pemakaian</span>
            </p>
          </div>
        </div>

        {/* Step 1: WhatsApp CTA */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-400">
            <span>Langkah 1 · Pembayaran & Top-Up via WhatsApp</span>
          </div>
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full flex items-center justify-center gap-2.5 px-5 py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] text-slate-950 font-bold text-sm sm:text-base shadow-lg shadow-emerald-950/50 transition-all"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="currentColor"
              className="w-5 h-5 shrink-0"
              aria-hidden="true"
            >
              <path d="M12.031 2C6.494 2 2 6.494 2 12.031c0 1.766.462 3.49 1.339 5.008L2 22l5.095-1.336a9.974 9.974 0 0 0 4.936 1.298h.004c5.537 0 10.031-4.494 10.031-10.031S17.568 2 12.031 2zm5.847 14.172c-.248.698-1.45 1.334-2.008 1.414-.516.074-1.184.105-1.911-.12-.442-.14-1.01-.326-1.74-.64-3.063-1.32-5.063-4.415-5.217-4.62-.152-.205-1.246-1.658-1.246-3.164s.788-2.244 1.068-2.55c.28-.306.61-.383.814-.383.204 0 .407.002.586.01.188.009.44-.071.688.525.255.612.866 2.117.943 2.27.076.153.127.331.025.535-.102.204-.153.331-.306.51-.153.178-.321.398-.458.535-.153.153-.312.318-.134.624.178.306.793 1.309 1.703 2.12 1.17 1.043 2.156 1.367 2.462 1.52.306.153.484.127.662-.076.178-.204.764-.892.968-1.198.204-.306.408-.255.688-.153.28.102 1.782.84 2.088.993.306.153.51.229.586.357.076.127.076.739-.172 1.437z" />
            </svg>
            <span>Hubungi Admin WA: {waDisplay}</span>
          </a>
        </div>

        {/* Divider */}
        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-slate-800" />
          <span className="mx-3 text-xs text-slate-500">Sudah melakukan pembayaran?</span>
          <div className="flex-grow border-t border-slate-800" />
        </div>

        {/* Step 2: Redeem Voucher */}
        <form onSubmit={handleRedeem} className="space-y-3">
          <label
            htmlFor="voucher-input"
            className="block text-xs font-semibold uppercase tracking-wider text-sky-400"
          >
            Langkah 2 · Masukkan Kode Voucher dari Admin
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              id="voucher-input"
              type="text"
              value={voucherCode}
              onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
              placeholder="Contoh: RAEP-8K4M-9X2P"
              className="flex-1 px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/30 outline-none font-mono text-sm text-white placeholder:text-slate-500 uppercase tracking-wider"
              disabled={isRedeeming}
            />
            <button
              type="submit"
              disabled={isRedeeming || !voucherCode.trim()}
              className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 font-semibold text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isRedeeming ? 'Memverifikasi...' : 'Aktifkan Voucher'}
            </button>
          </div>
        </form>

        {error && (
          <div className="rounded-lg border border-red-800/80 bg-red-950/60 px-4 py-2.5 text-sm text-red-300">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="rounded-lg border border-emerald-700/80 bg-emerald-950/60 px-4 py-2.5 text-sm text-emerald-300">
            {successMsg}
          </div>
        )}

        {/* Alternative: Admin Direct Top-Up Refresh */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/90">
          <button
            type="button"
            onClick={handleCheckStatus}
            disabled={isChecking}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs sm:text-sm font-medium text-slate-200 transition-colors cursor-pointer"
          >
            <span>{isChecking ? 'Memeriksa...' : '🔄 Cek Status Kuota (Jika Top-Up Langsung)'}</span>
          </button>

          {!isModal && onBackHome && (
            <button
              type="button"
              onClick={onBackHome}
              className="text-xs sm:text-sm text-slate-400 hover:text-slate-200 transition-colors"
            >
              ← Halaman Utama
            </button>
          )}
        </div>
      </div>
    </div>
  );

  if (isModal) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto"
        role="dialog"
        aria-modal="true"
        onClick={onCloseModal}
      >
        <div className="w-full max-w-xl my-auto" onClick={(e) => e.stopPropagation()}>
          {card}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0b1120] text-slate-100 flex items-center justify-center p-4 sm:p-6">
      {card}
    </div>
  );
};

export default QuotaLockedScreen;
