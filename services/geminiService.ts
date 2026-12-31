import type { MindMapNode } from '../types';

async function parseApiResponse<T>(response: Response, fallbackError: string): Promise<T> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  if (!response.ok) {
    if (response.status === 413) {
      const data = await response.json().catch(() => null);
      if (data && typeof data === 'object' && 'error' in data && typeof data.error === 'string') {
        throw new Error(data.error);
      }
      throw new Error(
        'Ukuran berkas atau permintaan melebihi batas server (maksimal 4 MB pada deployment serverless Vercel).'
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

export const convertDocumentFile = async (file: File): Promise<ConvertedDocumentResult> => {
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
  remainingWindow: number;
  limitWindow: number;
  windowMinutes: number;
  remainingDay: number;
  limitDay: number;
  resetAt: string | null;
}

export const fetchUserQuota = async (): Promise<UserQuotaStatus | null> => {
  try {
    const response = await fetch('/api/quota');
    if (!response.ok) return null;
    return (await response.json()) as UserQuotaStatus;
  } catch {
    return null;
  }
};

export interface ApiHealthStatus {
  status: string;
  runtime: 'vercel' | 'node';
  configured: boolean;
  maxUploadBytes: number;
}

export const fetchApiHealth = async (): Promise<ApiHealthStatus | null> => {
  try {
    const response = await fetch('/api/health');
    if (!response.ok) return null;
    return (await response.json()) as ApiHealthStatus;
  } catch {
    return null;
  }
};
