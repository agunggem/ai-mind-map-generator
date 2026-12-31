import { upload } from '@vercel/blob/client';
import type { MindMapNode } from '../types';

const DEFAULT_DIRECT_UPLOAD_MAX_BYTES = Math.floor(3.8 * 1024 * 1024);

export class QuotaExceededError extends Error {
  quota?: UserQuotaStatus;
  constructor(message: string, quota?: UserQuotaStatus) {
    super(message);
    this.name = 'QuotaExceededError';
    this.quota = quota;
  }
}

async function parseApiResponse<T>(response: Response, fallbackError: string): Promise<T> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  if (!response.ok) {
    if (response.status === 402) {
      const data = await response.json().catch(() => null);
      const message =
        data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
          ? data.error
          : 'Kuota pemakaian Anda telah habis. Silakan hubungi admin via WhatsApp untuk top-up kuota.';
      const quota =
        data && typeof data === 'object' && 'quota' in data
          ? (data.quota as UserQuotaStatus)
          : undefined;
      throw new QuotaExceededError(message, quota);
    }

    if (response.status === 413) {
      const data = await response.json().catch(() => null);
      if (data && typeof data === 'object' && 'error' in data && typeof data.error === 'string') {
        throw new Error(data.error);
      }
      throw new Error(
        'Ukuran berkas melebihi batas maksimum yang diizinkan server (20 MB).'
      );
    }

    const data = await response.json().catch(() => null);
    const errorMessage =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `${fallbackError} (status ${response.status})`;
    throw new Error(errorMessage);
  }

  if (contentType.includes('text/event-stream') && response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let resultData: T | null = null;
    let streamError: string | null = null;

    const processEventBlock = (block: string) => {
      const lines = block.split(/\r?\n/);
      let eventName = 'message';
      const dataLines: string[] = [];

      for (const line of lines) {
        if (!line || line.startsWith(':')) continue;
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }

      if (dataLines.length === 0) return;
      const rawData = dataLines.join('\n');
      try {
        const parsed = JSON.parse(rawData);
        if (eventName === 'error') {
          streamError =
            parsed && typeof parsed === 'object' && typeof parsed.error === 'string'
              ? parsed.error
              : fallbackError;
        } else if (eventName === 'result') {
          resultData = parsed as T;
        }
      } catch {
        if (eventName === 'error') {
          streamError = rawData || fallbackError;
        }
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (value) {
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split(/\r?\n\r?\n/);
        buffer = parts.pop() ?? '';
        for (const part of parts) {
          processEventBlock(part);
        }
      }
      if (done) {
        buffer += decoder.decode();
        if (buffer.trim()) {
          processEventBlock(buffer);
        }
        break;
      }
    }

    if (streamError) {
      throw new Error(streamError);
    }
    if (resultData !== null) {
      return resultData;
    }
    throw new Error('Server closed the stream before returning a result. Please try again.');
  }

  return (await response.json()) as T;
}

export const generateMindMapFromText = async (documentText: string): Promise<MindMapNode> => {
  try {
    const response = await fetch('/api/mindmap', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ documentText }),
    });

    return await parseApiResponse<MindMapNode>(response, 'Request failed');
  } catch (error) {
    console.error('Error generating mind map:', error);
    if (error instanceof Error) {
      throw error;
    }
    throw new Error('An unknown error occurred while generating the mind map.');
  }
};

export interface ConvertedDocumentResult {
  markdown: string;
  fileName: string;
  detectedFormat: string;
  wordCount: number;
  method: 'direct' | 'parser' | 'ai-ocr';
}

export interface ApiHealthStatus {
  status: string;
  runtime: 'vercel' | 'node';
  configured: boolean;
  databaseConfigured?: boolean;
  maxUploadBytes: number;
  directUploadMaxBytes?: number;
  blobUploadEnabled?: boolean;
}

let cachedHealth: ApiHealthStatus | null = null;
let pendingHealthRequest: Promise<ApiHealthStatus | null> | null = null;

export const fetchApiHealth = async (): Promise<ApiHealthStatus | null> => {
  if (cachedHealth) return cachedHealth;
  if (pendingHealthRequest) return pendingHealthRequest;

  pendingHealthRequest = (async () => {
    try {
      const response = await fetch('/api/health');
      if (!response.ok) return null;
      const data = (await response.json()) as ApiHealthStatus;
      cachedHealth = data;
      return data;
    } catch {
      return null;
    } finally {
      pendingHealthRequest = null;
    }
  })();

  return pendingHealthRequest;
};

function sanitizeUploadPathname(fileName: string): string {
  const cleaned = (fileName || 'dokumen')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
  return `tmp-uploads/${cleaned || 'dokumen'}`;
}

export const convertDocumentFile = async (file: File): Promise<ConvertedDocumentResult> => {
  const health = await fetchApiHealth();
  const directLimit = health?.directUploadMaxBytes ?? DEFAULT_DIRECT_UPLOAD_MAX_BYTES;
  const shouldUseBlob = Boolean(health?.blobUploadEnabled) && file.size > directLimit;

  if (shouldUseBlob) {
    const blob = await upload(sanitizeUploadPathname(file.name), file, {
      access: 'private',
      handleUploadUrl: '/api/blob-upload',
      multipart: file.size > 5 * 1024 * 1024,
    });

    const response = await fetch('/api/convert-document', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        blobPathname: blob.pathname,
        fileName: file.name,
        mimeType: file.type,
      }),
    });

    return await parseApiResponse<ConvertedDocumentResult>(
      response,
      'Gagal mengonversi dokumen'
    );
  }

  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch('/api/convert-document', {
    method: 'POST',
    body: formData,
  });

  return await parseApiResponse<ConvertedDocumentResult>(
    response,
    'Gagal mengonversi dokumen'
  );
};

export interface UserQuotaStatus {
  userCode: string;
  remainingQuota: number;
  totalQuota: number;
  usedCount: number;
  paidQuotaAdded: number;
  freeQuotaLimit: number;
  isLocked: boolean;
  isBlocked: boolean;
  whatsappNumber: string;
  note?: string | null;
  remainingWindow: number;
  limitWindow: number;
  windowMinutes: number;
  remainingDay: number;
  limitDay: number;
  resetAt: string | null;
}

export const fetchUserQuota = async (): Promise<UserQuotaStatus | null> => {
  try {
    const response = await fetch('/api/quota', { cache: 'no-store' });
    if (!response.ok) return null;
    return (await response.json()) as UserQuotaStatus;
  } catch {
    return null;
  }
};

export interface RedeemVoucherResponse {
  ok: boolean;
  message: string;
  addedQuota?: number;
  quota?: UserQuotaStatus;
}

export const redeemVoucherCode = async (code: string): Promise<RedeemVoucherResponse> => {
  const response = await fetch('/api/redeem', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });

  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(
      typeof data.error === 'string'
        ? data.error
        : 'Gagal mengaktifkan kode voucher.'
    );
  }

  return {
    ok: true,
    message: typeof data.message === 'string' ? data.message : 'Voucher berhasil diaktifkan!',
    addedQuota: typeof data.addedQuota === 'number' ? data.addedQuota : undefined,
    quota: data.quota as UserQuotaStatus | undefined,
  };
};
