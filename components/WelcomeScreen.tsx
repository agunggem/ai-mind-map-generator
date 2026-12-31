import React, { useState } from 'react';

interface WelcomeScreenProps {
  onEnter: () => void;
}

const ArrowRightIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <line x1="5" y1="12" x2="19" y2="12" />
    <polyline points="12 5 19 12 12 19" />
  </svg>
);

const CAPABILITIES = [
  {
    number: '01.',
    title: 'Konversi & Input Semua Jenis Dokumen',
    description:
      'Mendukung PDF, Word (DOCX), PowerPoint (PPTX), Excel (XLSX), gambar/scan (OCR), HTML, CSV, hingga TXT dan Markdown dengan alat konverter bawaan.',
  },
  {
    number: '02.',
    title: 'Pemetaan Hierarki Otomatis',
    description:
      'Menyusun pokok bahasan dan sub-topik ke dalam diagram pohon interaktif yang dapat dibuka-tutup per cabang.',
  },
  {
    number: '03.',
    title: 'Tata Letak Ruang Kerja Fleksibel',
    description:
      'Beralih cepat antara mode Teks Penuh, Seimbang 50:50, dan Mind Map Penuh lengkap dengan kontrol zoom dan fit layar.',
  },
];

const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ onEnter }) => {
  const [logoFailed, setLogoFailed] = useState(false);

  return (
    <div className="min-h-screen bg-[#0b1120] text-slate-100 flex flex-col justify-between selection:bg-sky-500/30 selection:text-sky-100">
      <main className="flex-1 flex items-center justify-center px-6 py-12 sm:px-10 lg:px-16">
        <div className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 items-center gap-10 lg:gap-16">
          {/* Logo Showcase Column */}
          <div className="lg:col-span-5 flex justify-center">
            <div className="w-full max-w-[360px] sm:max-w-[400px] aspect-square rounded-2xl overflow-hidden border border-slate-800/90 bg-[#0d1323] shadow-2xl shadow-black/50">
              {!logoFailed ? (
                <img
                  src="/assets/aistudio/logo_produksi_82e572a0.jpeg"
                  alt="Logo RAEP Applications Production 2027"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-slate-900 to-slate-950">
                  <span className="text-3xl font-bold tracking-tight text-slate-100">
                    RAEP
                  </span>
                  <span className="mt-1 text-sm tracking-widest text-slate-400">
                    APPLICATIONS
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* App Introduction Column */}
          <div className="lg:col-span-7 flex flex-col items-start">
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-400 mb-4">
              <span className="font-semibold text-sky-400">RAEP Applications</span>
              <span aria-hidden="true">·</span>
              <span>AI Mind Map Generator</span>
            </div>

            <h1 className="font-bold tracking-tight text-slate-50 leading-[1.15] text-3xl sm:text-4xl lg:text-[2.75rem] [text-wrap:balance] max-w-2xl">
              Ubah Dokumen Panjang Menjadi Peta Pikiran Interaktif
            </h1>

            <p className="mt-5 text-base sm:text-lg text-slate-300 leading-relaxed max-w-2xl">
              AI Mind Map Generator menganalisis teks, catatan, maupun laporan kajian secara
              otomatis lalu memetakannya ke dalam struktur visual yang terorganisasi. Dirancang
              untuk membantu Anda menangkap inti informasi dan melihat keterkaitan antar konsep
              dengan lebih cepat.
            </p>

            <div className="mt-8 w-full max-w-2xl divide-y divide-slate-800/90 border-y border-slate-800/90">
              {CAPABILITIES.map((item) => (
                <div
                  key={item.number}
                  className="py-4 flex items-baseline gap-4"
                >
                  <span className="text-sm font-semibold text-sky-400 tabular-nums shrink-0">
                    {item.number}
                  </span>
                  <div>
                    <h2 className="text-sm sm:text-base font-semibold text-slate-100">
                      {item.title}
                    </h2>
                    <p className="mt-1 text-sm text-slate-400 leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={onEnter}
                className="inline-flex items-center justify-center gap-2.5 px-7 py-3.5 rounded-lg bg-sky-500 hover:bg-sky-400 active:scale-[0.99] text-slate-950 font-semibold text-sm sm:text-base transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b1120] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Masuk ke Aplikasi</span>
                <ArrowRightIcon className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </main>

      <footer className="px-6 py-5 sm:px-10 lg:px-16 border-t border-slate-800/70">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>RAEP Applications · Production 2027</span>
          <span>AI Mind Map Generator</span>
        </div>
      </footer>
    </div>
  );
};

export default WelcomeScreen;
