import React, { useState, useRef } from 'react';
import { convertDocumentFile, type ConvertedDocumentResult } from '../services/geminiService';

export const ACCEPTED_DOCUMENT_TYPES =
  '.pdf,.docx,.pptx,.xlsx,.odt,.ods,.odp,.epub,.html,.htm,.rtf,.csv,.tsv,.json,.xml,.txt,.md,.markdown,.png,.jpg,.jpeg,.webp,.gif';

interface DocumentConverterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyMarkdown: (result: ConvertedDocumentResult, autoGenerate: boolean) => void;
  maxUploadBytes?: number;
}

const CloseIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

const UploadCloudIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="17 8 12 3 7 8" />
    <line x1="12" y1="3" x2="12" y2="15" />
  </svg>
);

const DownloadIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);

export function downloadMarkdownFile(markdown: string, originalFileName: string) {
  const baseName = originalFileName.replace(/\.[^.]+$/, '') || 'dokumen';
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${baseName}.md`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const DocumentConverterModal: React.FC<DocumentConverterModalProps> = ({
  isOpen,
  onClose,
  onApplyMarkdown,
  maxUploadBytes = 20 * 1024 * 1024,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isConverting, setIsConverting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ConvertedDocumentResult | null>(null);
  const [activeFileName, setActiveFileName] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const maxMb = maxUploadBytes / (1024 * 1024);
  const maxSizeLabel = Number.isInteger(maxMb) ? `${maxMb} MB` : `${maxMb.toFixed(1)} MB`;

  const handleFile = async (file: File) => {
    if (file.size > maxUploadBytes) {
      setError(`Ukuran berkas "${file.name}" melebihi batas maksimum ${maxSizeLabel}.`);
      setResult(null);
      return;
    }

    setIsConverting(true);
    setError(null);
    setResult(null);
    setActiveFileName(file.name);

    try {
      const converted = await convertDocumentFile(file);
      setResult(converted);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Terjadi kesalahan saat mengonversi dokumen.'
      );
    } finally {
      setIsConverting(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFile(file);
      e.target.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleFile(file);
    }
  };

  const handleReset = () => {
    setResult(null);
    setError(null);
    setActiveFileName(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="converter-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-[#0f172a] border border-slate-700/90 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-800 shrink-0">
          <div>
            <h2 id="converter-modal-title" className="text-lg font-bold text-slate-100">
              Konverter Dokumen ke Markdown
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Ubah berbagai jenis dokumen menjadi teks Markdown terstruktur agar siap dibuat mind map.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
            aria-label="Tutup konverter dokumen"
          >
            <CloseIcon className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Dropzone */}
          <div
            onDragEnter={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDragging(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDragging(false);
            }}
            onDrop={handleDrop}
            onClick={() => !isConverting && inputRef.current?.click()}
            className={`cursor-pointer rounded-xl border-2 border-dashed p-6 sm:p-8 text-center transition-colors ${
              isDragging
                ? 'border-sky-400 bg-sky-950/30'
                : 'border-slate-700 bg-slate-900/70 hover:border-slate-500 hover:bg-slate-900'
            } ${isConverting ? 'pointer-events-none opacity-75' : ''}`}
          >
            <input
              ref={inputRef}
              type="file"
              className="hidden"
              accept={ACCEPTED_DOCUMENT_TYPES}
              onChange={handleInputChange}
            />

            {isConverting ? (
              <div className="flex flex-col items-center py-2">
                <div className="w-9 h-9 border-2 border-sky-400 border-t-transparent rounded-full animate-spin" />
                <p className="mt-3 text-sm font-semibold text-slate-100">
                  Mengonversi dokumen{activeFileName ? `: ${activeFileName}` : '...'}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Mengekstrak teks dan struktur halaman ke format Markdown
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center">
                <UploadCloudIcon className="w-10 h-10 text-sky-400" />
                <p className="mt-3 text-sm sm:text-base font-semibold text-slate-100">
                  Seret dokumen ke sini atau klik untuk memilih berkas
                </p>
                <p className="mt-2 text-xs text-slate-400 max-w-xl leading-relaxed">
                  PDF · Word (DOCX) · PowerPoint (PPTX) · Excel (XLSX) · OpenDocument (ODT/ODS/ODP) · EPUB · HTML · RTF · CSV/TSV · JSON · Gambar/Scan (PNG, JPG, WEBP) · TXT/MD
                </p>
                <p className="mt-1 text-xs text-slate-500">Maksimal {maxSizeLabel} per berkas</p>
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-lg border border-red-800/80 bg-red-950/50 px-4 py-3 text-sm text-red-300">
              {error}
            </div>
          )}

          {/* Preview Converted Result */}
          {result && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <span className="font-semibold text-teal-400">Konversi berhasil</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-200 font-medium">{result.fileName}</span>
                  <span aria-hidden="true">·</span>
                  <span>{result.detectedFormat}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{result.wordCount.toLocaleString()} kata</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadMarkdownFile(result.markdown, result.fileName)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md transition-colors"
                  >
                    <DownloadIcon className="w-3.5 h-3.5" />
                    <span>Unduh .md</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors"
                  >
                    Ganti Berkas
                  </button>
                </div>
              </div>

              <textarea
                value={result.markdown}
                onChange={(e) =>
                  setResult({
                    ...result,
                    markdown: e.target.value,
                    wordCount: e.target.value.trim().split(/\s+/).filter(Boolean).length,
                  })
                }
                rows={10}
                className="w-full rounded-lg bg-slate-950 border border-slate-800 p-3.5 text-xs sm:text-sm text-slate-200 font-mono leading-relaxed outline-none focus:border-sky-500 resize-y"
                aria-label="Pratinjau hasil konversi Markdown"
              />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 px-6 py-4 border-t border-slate-800 bg-slate-900/60 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
          >
            Tutup
          </button>
          {result && (
            <>
              <button
                type="button"
                onClick={() => {
                  onApplyMarkdown(result, false);
                  onClose();
                }}
                className="px-4 py-2 text-sm font-medium text-slate-100 bg-slate-700 hover:bg-slate-600 rounded-lg transition-colors"
              >
                Muat ke Editor
              </button>
              <button
                type="button"
                onClick={() => {
                  onApplyMarkdown(result, true);
                  onClose();
                }}
                className="px-5 py-2 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors"
              >
                Muat & Buat Mind Map
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default DocumentConverterModal;
