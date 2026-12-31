import React, { useState, useCallback, useRef, useEffect } from 'react';
import type { MindMapNode } from './types';
import {
  generateMindMapFromText,
  convertDocumentFile,
  fetchUserQuota,
  fetchApiHealth,
  QuotaExceededError,
  type ConvertedDocumentResult,
  type UserQuotaStatus,
} from './services/geminiService';
import MindMap from './components/MindMap';
import Loader from './components/Loader';
import WelcomeScreen from './components/WelcomeScreen';
import QuotaLockedScreen from './components/QuotaLockedScreen';
import AdminPanel from './components/AdminPanel';
import DocumentConverterModal, {
  ACCEPTED_DOCUMENT_TYPES,
  downloadMarkdownFile,
} from './components/DocumentConverterModal';

const BrainIcon: React.FC<{className?: string}> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm-1.5 5c.414 0 .75.336.75.75v.5a.75.75 0 0 1-1.5 0v-.5c0-.414.336-.75.75-.75zm3 0c.414 0 .75.336.75.75v.5a.75.75 0 0 1-1.5 0v-.5c0-.414.336-.75.75-.75zm-6.023 6.949c.277-2.904 2.51-5.188 5.42-5.402a.75.75 0 0 1 .853.645l.23 1.595c.06.413-.23.79-.64.85l-1.135.162c-1.07.153-1.956.76-2.498 1.638-.542.877-.662 1.94-.343 2.912a.75.75 0 0 1-1.447.4zM15 9.25c.414 0 .75.336.75.75v.5a.75.75 0 0 1-1.5 0v-.5c0-.414.336-.75.75-.75zm1.53 4.253c.32-1.002.193-2.09-.344-2.99-1.03-1.66-2.855-2.73-4.883-2.93l-.23-1.594a2.25 2.25 0 0 0-2.558-1.935c-3.515.538-6.288 3.48-6.49 7.08-.203 3.6.868 6.95 3.282 9.112A7.954 7.954 0 0 1 4 12c0-3.64 2.455-6.684 5.75-7.752a.75.75 0 0 1 .843.64l.322 2.252c.07.49-.283.94-.77.99l-1.168.12c-.92.094-1.743.6-2.26 1.405-.517.804-.595 1.79-.22 2.67a.75.75 0 0 1-1.42.544z" />
  </svg>
);

const WandIcon: React.FC<{className?: string}> = ({ className }) => (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className={className}>
        <path fillRule="evenodd" d="M14.064 1.75a2.25 2.25 0 0 1 3.182 3.182l-2.122 2.12L17.243 9.17a2.25 2.25 0 0 1 3.182 3.182l-5.656 5.658a2.25 2.25 0 0 1-3.182 0L9.47 15.892l-2.12 2.122a2.25 2.25 0 0 1-3.182-3.182L9.824 9.17l-2.12-2.122a2.25 2.25 0 0 1 3.182-3.182L12.94 6.09l2.122-2.121-1.001-1.001a.75.75 0 0 1 0-1.06l1.002-1.003ZM10.53 7.22l-1.06-1.06L3.814 11.817l1.06 1.06L10.53 7.22Zm3.183 3.182 1.06 1.06-5.656 5.657-1.06-1.06 5.656-5.657Z" clipRule="evenodd" />
    </svg>
);

const UploadIcon: React.FC<{className?: string}> = ({ className }) => (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className={className}>
        <path fillRule="evenodd" d="M11.25 4.509V15.75h1.5V4.509l3.47 3.47a.75.75 0 1 0 1.06-1.06l-4.5-4.5a.75.75 0 0 0-1.06 0l-4.5 4.5a.75.75 0 1 0 1.06 1.06L11.25 4.509ZM3 17.25a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 0 .75.75h15a.75.75 0 0 0 .75-.75v-1.5a.75.75 0 0 1 1.5 0v1.5A2.25 2.25 0 0 1 20.25 22.5H3.75A2.25 2.25 0 0 1 1.5 20.25v-1.5a.75.75 0 0 1 .75-.75Z" clipRule="evenodd" />
    </svg>
);

const SplitIcon: React.FC<{className?: string}> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <line x1="12" y1="4" x2="12" y2="20" />
  </svg>
);

const MaximizeIcon: React.FC<{className?: string}> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <polyline points="15 3 21 3 21 9" />
    <polyline points="9 21 3 21 3 15" />
    <line x1="21" y1="3" x2="14" y2="10" />
    <line x1="3" y1="21" x2="10" y2="14" />
  </svg>
);

const DocumentIcon: React.FC<{className?: string}> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <line x1="8" y1="13" x2="16" y2="13" />
    <line x1="8" y1="17" x2="14" y2="17" />
  </svg>
);

const ConvertIcon: React.FC<{className?: string}> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <polyline points="16 3 21 3 21 8" />
    <line x1="4" y1="20" x2="21" y2="3" />
    <polyline points="21 16 21 21 16 21" />
    <line x1="15" y1="15" x2="21" y2="21" />
    <line x1="4" y1="4" x2="9" y2="9" />
  </svg>
);

type ViewMode = 'split' | 'mindmap' | 'text';

const App: React.FC = () => {
  const [documentText, setDocumentText] = useState<string>('');
  const [mindMapData, setMindMapData] = useState<MindMapNode | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isConverting, setIsConverting] = useState<boolean>(false);
  const [convertingFileName, setConvertingFileName] = useState<string | null>(null);
  const [convertedInfo, setConvertedInfo] = useState<{ fileName: string; detectedFormat: string } | null>(null);
  const [isConverterOpen, setIsConverterOpen] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [hasEnteredApp, setHasEnteredApp] = useState<boolean>(false);
  const [quota, setQuota] = useState<UserQuotaStatus | null>(null);
  const [isTopUpModalOpen, setIsTopUpModalOpen] = useState<boolean>(false);
  const [copiedUserCode, setCopiedUserCode] = useState<boolean>(false);
  const [maxUploadBytes, setMaxUploadBytes] = useState<number>(20 * 1024 * 1024);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isAdminRoute =
    typeof window !== 'undefined' &&
    window.location.pathname.replace(/\/+$/, '') === '/admin';

  const refreshQuota = useCallback(async () => {
    const status = await fetchUserQuota();
    if (status) {
      setQuota(status);
    }
  }, []);

  useEffect(() => {
    if (isAdminRoute) return;
    void fetchApiHealth().then((health) => {
      if (health?.maxUploadBytes) {
        setMaxUploadBytes(health.maxUploadBytes);
      }
    });
    void refreshQuota();
  }, [isAdminRoute, refreshQuota]);

  const runMindMapGeneration = useCallback(async (textToProcess: string) => {
    if (!textToProcess.trim()) {
      setError('Please paste text or upload a document to generate a mind map.');
      return;
    }
    setIsLoading(true);
    setError(null);
    setMindMapData(null);
    if (viewMode === 'text') {
      setViewMode('mindmap');
    }

    try {
      const data = await generateMindMapFromText(textToProcess);
      setMindMapData(data);
      setViewMode('mindmap');
    } catch (err) {
      if (err instanceof QuotaExceededError) {
        if (err.quota) {
          setQuota(err.quota);
        }
        setError(err.message);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('An unknown error occurred.');
      }
    } finally {
      setIsLoading(false);
      void refreshQuota();
    }
  }, [viewMode, refreshQuota]);

  const handleGenerateClick = useCallback(async () => {
    await runMindMapGeneration(documentText);
  }, [documentText, runMindMapGeneration]);

  const handleApplyConvertedMarkdown = useCallback(
    (result: ConvertedDocumentResult, autoGenerate: boolean) => {
      setDocumentText(result.markdown);
      setConvertedInfo({
        fileName: result.fileName,
        detectedFormat: result.detectedFormat,
      });
      setError(null);
      void refreshQuota();
      if (autoGenerate) {
        void runMindMapGeneration(result.markdown);
      }
    },
    [runMindMapGeneration, refreshQuota]
  );

  const placeholderText = `Paste your document, notes, or article here...

For example:

The Solar System

Our solar system consists of the Sun and everything that orbits it. This includes eight planets and their moons, dwarf planets, asteroids, and comets.

The Sun is at the center. It's a star that provides heat and light.

Inner Planets:
- Mercury: The smallest and closest to the Sun.
- Venus: The hottest planet with a thick atmosphere.
- Earth: Our home, with liquid water and life.
- Mars: The "Red Planet," known for its iron oxide surface.

Outer Planets (Gas Giants):
- Jupiter: The largest planet, with a Great Red Spot.
- Saturn: Famous for its beautiful ring system.

Outer Planets (Ice Giants):
- Uranus: Rotates on its side.
- Neptune: The most distant planet, very cold and windy.`;

  const processFile = async (file: File) => {
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    const isDirectPlainText =
      lowerName.endsWith('.txt') ||
      lowerName.endsWith('.md') ||
      lowerName.endsWith('.markdown');

    if (isDirectPlainText) {
      const reader = new FileReader();
      reader.onload = (e) => {
        const text = (e.target?.result as string) ?? '';
        setDocumentText(text);
        setConvertedInfo({
          fileName: file.name,
          detectedFormat: lowerName.endsWith('.txt') ? 'Teks' : 'Markdown',
        });
        setError(null);
      };
      reader.onerror = () => {
        setError('Gagal membaca berkas teks.');
      };
      reader.readAsText(file);
      return;
    }

    // Convert any other document format (PDF, DOCX, PPTX, XLSX, ODT, HTML, RTF, CSV, JSON, Images, etc.) via server
    if (file.size > maxUploadBytes) {
      const maxMb = maxUploadBytes / (1024 * 1024);
      const maxLabel = Number.isInteger(maxMb) ? `${maxMb} MB` : `${maxMb.toFixed(1)} MB`;
      setError(`Ukuran berkas "${file.name}" melebihi batas maksimum ${maxLabel}.`);
      return;
    }

    setIsConverting(true);
    setConvertingFileName(file.name);
    setError(null);

    try {
      const converted = await convertDocumentFile(file);
      setDocumentText(converted.markdown);
      setConvertedInfo({
        fileName: converted.fileName,
        detectedFormat: converted.detectedFormat,
      });
    } catch (err) {
      if (err instanceof QuotaExceededError) {
        if (err.quota) {
          setQuota(err.quota);
        }
        setIsTopUpModalOpen(true);
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal mengonversi dokumen. Pastikan format berkas didukung.'
      );
    } finally {
      setIsConverting(false);
      setConvertingFileName(null);
      void refreshQuota();
    }
  };
  
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processFile(e.target.files[0]);
      e.target.value = ''; // Reset file input to allow re-uploading the same file
    }
  };

  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault(); // This is necessary to allow dropping
    e.stopPropagation();
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processFile(e.dataTransfer.files[0]);
    }
  };


  if (isAdminRoute) {
    return <AdminPanel />;
  }

  if (!hasEnteredApp) {
    return <WelcomeScreen onEnter={() => setHasEnteredApp(true)} />;
  }

  if (quota?.isLocked && !mindMapData && !isLoading) {
    return (
      <QuotaLockedScreen
        quota={quota}
        onQuotaUpdated={(next) => {
          setQuota(next);
          setError(null);
        }}
        onRefreshQuota={refreshQuota}
        onBackHome={() => setHasEnteredApp(false)}
      />
    );
  }

  return (
    <div className="min-h-screen lg:h-screen bg-gray-900 text-white flex flex-col p-4 sm:p-5 lg:p-6 lg:overflow-hidden">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-4 shrink-0">
        <button
          type="button"
          onClick={() => setHasEnteredApp(false)}
          className="flex items-center space-x-3 text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-lg"
          title="Kembali ke halaman awal"
        >
          <img
            src="/assets/aistudio/logo_produksi_82e572a0.jpeg"
            alt="Logo RAEP Applications"
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-lg object-cover border border-gray-700 shrink-0"
          />
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-gray-100 group-hover:text-sky-300 transition-colors leading-tight">
              AI Mind Map Generator
            </h1>
            <p className="text-xs sm:text-sm text-gray-400">RAEP Applications · Peta Pikiran Interaktif</p>
          </div>
        </button>

        <div
          role="tablist"
          aria-label="Mode tampilan layar"
          className="inline-flex items-center bg-gray-800 border border-gray-700 rounded-lg p-1 self-start sm:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'text'}
            onClick={() => setViewMode('text')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors ${
              viewMode === 'text'
                ? 'bg-sky-600 text-white shadow-sm'
                : 'text-gray-300 hover:text-white hover:bg-gray-700/70'
            }`}
          >
            <DocumentIcon className="w-4 h-4" />
            <span>Teks Penuh</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'split'}
            onClick={() => setViewMode('split')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors ${
              viewMode === 'split'
                ? 'bg-sky-600 text-white shadow-sm'
                : 'text-gray-300 hover:text-white hover:bg-gray-700/70'
            }`}
          >
            <SplitIcon className="w-4 h-4" />
            <span>Seimbang (50:50)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'mindmap'}
            onClick={() => setViewMode('mindmap')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors ${
              viewMode === 'mindmap'
                ? 'bg-sky-600 text-white shadow-sm'
                : 'text-gray-300 hover:text-white hover:bg-gray-700/70'
            }`}
          >
            <MaximizeIcon className="w-4 h-4" />
            <span>Mind Map Penuh</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex flex-col lg:flex-row gap-4 min-h-0">
        {/* Text Input Panel */}
        <section
          aria-label="Panel teks sumber"
          className={`${
            viewMode === 'mindmap'
              ? 'hidden'
              : viewMode === 'split'
              ? 'w-full lg:w-1/2'
              : 'w-full'
          } flex flex-col min-h-[420px] lg:min-h-0 bg-gray-800/40 border border-gray-700/80 rounded-xl p-3 sm:p-4`}
        >
          <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
            <div className="flex items-center gap-2">
              <DocumentIcon className="w-4 h-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-gray-200">Teks Sumber</h2>
              {documentText.trim().length > 0 && (
                <span className="text-xs text-gray-400">
                  ({documentText.trim().split(/\s+/).length.toLocaleString()} kata)
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsConverterOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-teal-300 hover:text-white bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                title="Buka alat konversi dokumen ke Markdown (PDF, Word, PPTX, Excel, Gambar, dll.)"
              >
                <ConvertIcon className="w-3.5 h-3.5" />
                <span>Konverter Dokumen</span>
              </button>
              {viewMode === 'split' ? (
                <button
                  type="button"
                  onClick={() => setViewMode('text')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-gray-300 hover:text-white bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                  title="Maksimalkan panel teks"
                >
                  <MaximizeIcon className="w-3.5 h-3.5" />
                  <span>Maksimalkan</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setViewMode('split')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-gray-300 hover:text-white bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                  title="Tampilkan teks dan mind map seimbang 50:50"
                >
                  <SplitIcon className="w-3.5 h-3.5" />
                  <span>Bagi Layar</span>
                </button>
              )}
            </div>
          </div>

          {convertedInfo && (
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-900/80 border border-slate-700/80 text-xs text-slate-300 shrink-0">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="text-teal-400 font-medium">Sumber:</span>
                <span className="truncate max-w-[220px] font-medium text-slate-100" title={convertedInfo.fileName}>
                  {convertedInfo.fileName}
                </span>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span className="text-slate-400">{convertedInfo.detectedFormat}</span>
              </div>
              <button
                type="button"
                onClick={() => downloadMarkdownFile(documentText, convertedInfo.fileName)}
                className="text-sky-400 hover:text-sky-300 font-medium whitespace-nowrap shrink-0"
              >
                Unduh .md
              </button>
            </div>
          )}

          <div
            onDragEnter={handleDragEnter}
            onDragLeave={handleDragLeave}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            className={`relative w-full flex-1 min-h-[260px] flex flex-col bg-gray-800 border-2 rounded-lg transition-all duration-300 focus-within:ring-2 focus-within:ring-sky-500 focus-within:border-sky-500 ${isDragging ? 'border-sky-400' : 'border-gray-700'}`}
          >
            {isDragging && (
                <div className="absolute inset-0 bg-gray-900/85 border-2 border-dashed border-sky-400 rounded-lg flex flex-col items-center justify-center z-10 pointer-events-none px-4 text-center">
                    <UploadIcon className="w-12 h-12 text-sky-400 animate-bounce" />
                    <p className="mt-4 text-base sm:text-lg font-semibold text-sky-300">Lepaskan dokumen di sini</p>
                    <p className="mt-1 text-xs text-gray-300">PDF, Word, PowerPoint, Excel, Gambar (OCR), HTML, CSV, TXT, MD</p>
                </div>
            )}
            {isConverting && (
                <div className="absolute inset-0 bg-gray-900/85 rounded-lg flex flex-col items-center justify-center z-10 px-4 text-center">
                    <div className="w-9 h-9 border-2 border-sky-400 border-t-transparent rounded-full animate-spin" />
                    <p className="mt-3 text-sm font-semibold text-gray-100">
                      Mengonversi dokumen{convertingFileName ? `: ${convertingFileName}` : '...'}
                    </p>
                    <p className="mt-1 text-xs text-gray-400">Menyiapkan teks Markdown terstruktur</p>
                </div>
            )}
            <textarea
              value={documentText}
              onChange={(e) => setDocumentText(e.target.value)}
              placeholder={placeholderText}
              className="w-full flex-1 p-4 bg-transparent outline-none text-gray-200 leading-relaxed resize-none"
              rows={12}
            />
          </div>

          {error && viewMode === 'text' && (
            <div className="mt-3 text-sm text-red-300 bg-red-900/40 border border-red-800/70 px-3 py-2 rounded-lg">
              {error}
            </div>
          )}
          
          <input 
            type="file" 
            ref={fileInputRef} 
            onChange={handleFileChange} 
            className="hidden" 
            accept={ACCEPTED_DOCUMENT_TYPES}
          />

          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 shrink-0">
              <button
                onClick={handleUploadClick}
                disabled={isLoading || isConverting}
                className="w-full flex items-center justify-center px-5 py-2.5 bg-gray-700 hover:bg-gray-600 disabled:bg-gray-500 disabled:cursor-not-allowed rounded-lg font-semibold text-sm text-white transition-all duration-200"
              >
                <UploadIcon className="w-5 h-5 mr-2"/>
                {isConverting ? 'Mengonversi...' : 'Unggah Dokumen'}
              </button>
              <button
                onClick={handleGenerateClick}
                disabled={isLoading || isConverting || !documentText.trim()}
                className="w-full flex items-center justify-center px-5 py-2.5 bg-sky-600 hover:bg-sky-700 disabled:bg-sky-800 disabled:text-gray-400 disabled:cursor-not-allowed rounded-lg font-semibold text-sm text-white transition-all duration-200"
              >
                {isLoading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-dashed rounded-full animate-spin mr-2.5"></div>
                    Generating...
                  </>
                ) : (
                  <>
                    <WandIcon className="w-5 h-5 mr-2"/>
                    Generate Mind Map
                  </>
                )}
              </button>
          </div>

          {quota && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs text-slate-400 tabular-nums shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  Sisa kuota AI Anda:{' '}
                  <strong
                    className={
                      quota.remainingQuota === 0
                        ? 'text-red-400 font-semibold'
                        : quota.remainingQuota <= 1
                        ? 'text-amber-300 font-semibold'
                        : 'text-slate-200 font-semibold'
                    }
                  >
                    {quota.remainingQuota}/{quota.totalQuota}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(quota.userCode);
                    setCopiedUserCode(true);
                    setTimeout(() => setCopiedUserCode(false), 1800);
                  }}
                  className="font-mono text-slate-300 hover:text-sky-300 transition-colors cursor-pointer"
                  title="Klik untuk menyalin ID Pengguna Anda"
                >
                  ID: {quota.userCode} {copiedUserCode ? '✓' : ''}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setIsTopUpModalOpen(true)}
                className="text-emerald-400 hover:text-emerald-300 font-semibold transition-colors cursor-pointer"
              >
                {quota.isLocked ? '🔒 Kuota Habis · Top-Up WA' : '+ Isi Kuota / Voucher'}
              </button>
            </div>
          )}
        </section>

        {/* Mind Map Panel */}
        <section
          aria-label="Panel hasil mind map"
          className={`${
            viewMode === 'text'
              ? 'hidden'
              : viewMode === 'split'
              ? 'w-full lg:w-1/2'
              : 'w-full'
          } flex flex-col min-h-[520px] lg:min-h-0 bg-gray-800/40 border border-gray-700/80 rounded-xl p-3 sm:p-4`}
        >
          <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
            <div className="flex items-center gap-2">
              <BrainIcon className="w-4 h-4 text-teal-400" />
              <h2 className="text-sm font-semibold text-gray-200">Hasil Mind Map</h2>
            </div>
            <div className="flex items-center gap-1.5">
              {viewMode === 'mindmap' ? (
                <>
                  <button
                    type="button"
                    onClick={() => setViewMode('split')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-gray-200 hover:text-white bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-md transition-colors"
                    title="Tampilkan teks dan mind map seimbang 50:50"
                  >
                    <SplitIcon className="w-3.5 h-3.5" />
                    <span>Buka Teks (50:50)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('text')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-gray-300 hover:text-white bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-md transition-colors"
                    title="Maksimalkan panel teks"
                  >
                    <DocumentIcon className="w-3.5 h-3.5" />
                    <span>Teks Penuh</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setViewMode('mindmap')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-300 hover:text-white bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-md transition-colors"
                  title="Maksimalkan tampilan mind map"
                >
                  <MaximizeIcon className="w-3.5 h-3.5" />
                  <span>Maksimalkan</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 flex flex-col min-h-0">
            {isLoading && (
              <div className="flex-1 flex items-center justify-center bg-gray-900/60 border border-dashed border-gray-700 rounded-lg">
                <Loader />
              </div>
            )}
            {error && !isLoading && (
              <div className="flex-1 flex items-center justify-center bg-gray-900/60 border border-dashed border-gray-700 rounded-lg p-4">
                <div className="text-center text-red-400 bg-red-900/40 border border-red-800/60 p-4 rounded-lg max-w-lg">
                  <h3 className="font-bold text-lg mb-2">Error</h3>
                  <p className="text-sm">{error}</p>
                </div>
              </div>
            )}
            {!isLoading && !error && mindMapData && (
              <MindMap data={mindMapData} layoutKey={viewMode} />
            )}
            {!isLoading && !error && !mindMapData && (
              <div className="flex-1 flex flex-col items-center justify-center text-center text-gray-500 bg-gray-900/50 border-2 border-dashed border-gray-700 rounded-lg p-6">
                <BrainIcon className="w-20 h-20 mx-auto opacity-20"/>
                <p className="mt-4 text-base sm:text-lg text-gray-400">Your generated mind map will appear here.</p>
                <p className="text-xs sm:text-sm mt-1">Upload a document or paste some text, then click "Generate Mind Map".</p>
                {viewMode === 'mindmap' && (
                  <button
                    type="button"
                    onClick={() => setViewMode('split')}
                    className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors"
                  >
                    <DocumentIcon className="w-4 h-4" />
                    <span>Buka Panel Teks</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      </main>

      <DocumentConverterModal
        isOpen={isConverterOpen}
        onClose={() => setIsConverterOpen(false)}
        onApplyMarkdown={handleApplyConvertedMarkdown}
        maxUploadBytes={maxUploadBytes}
      />

      {quota && isTopUpModalOpen && (
        <QuotaLockedScreen
          quota={quota}
          isModal
          onCloseModal={() => setIsTopUpModalOpen(false)}
          onQuotaUpdated={(next) => {
            setQuota(next);
            setError(null);
          }}
          onRefreshQuota={refreshQuota}
        />
      )}
    </div>
  );
};

export default App;
