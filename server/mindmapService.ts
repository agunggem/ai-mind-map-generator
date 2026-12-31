import {
  MAX_AI_INPUT_LENGTH,
  MAX_DOCUMENT_LENGTH,
  MAX_TREE_DEPTH,
} from "./config.js";
import {
  getErrorStatus,
  getGeminiClient,
  getOrderedModels,
  markModelRateLimited,
  withRetry,
} from "./geminiClient.js";

export const SYSTEM_INSTRUCTION = `You are an expert at analyzing documents and summarizing them into a concise, well-structured hierarchical mind map.
Your output must be only a single valid JSON object.
Do not include any surrounding text, explanations, or markdown code fences like \`\`\`json.
The JSON object must represent a tree structure. The root node should be the central topic.
The structure for each node is: { "name": "...", "children": [...] }.
Keep node names clear and concise (ideally 2-10 words), organized into 3-4 balanced hierarchy levels covering all key points of the document.
Use the same language as the source document.
If a node has no sub-topics, omit the "children" array.`;

export interface ServerMindMapNode {
  id: string;
  name: string;
  children?: ServerMindMapNode[];
}

export type ValidationResult =
  | { ok: true; text: string }
  | { ok: false; status: number; error: string };

export function validateDocumentText(documentText: unknown): ValidationResult {
  if (typeof documentText !== "string" || !documentText.trim()) {
    return {
      ok: false,
      status: 400,
      error: "Please provide non-empty document text to generate a mind map.",
    };
  }

  if (documentText.length > MAX_DOCUMENT_LENGTH) {
    return {
      ok: false,
      status: 413,
      error: `Document text is too long. Please limit input to ${MAX_DOCUMENT_LENGTH.toLocaleString()} characters.`,
    };
  }

  return { ok: true, text: documentText };
}

export function normalizeTree(rawNode: unknown): ServerMindMapNode {
  let idCounter = 0;

  const visit = (node: unknown, depth: number): ServerMindMapNode => {
    if (typeof node !== "object" || node === null || Array.isArray(node)) {
      throw new Error("Invalid mind map node structure returned by AI.");
    }

    const record = node as Record<string, unknown>;
    const rawName = record.name;
    const name =
      typeof rawName === "string" && rawName.trim().length > 0
        ? rawName.trim()
        : "Untitled";

    idCounter += 1;
    const normalized: ServerMindMapNode = {
      id: `node-${idCounter}`,
      name,
    };

    if (depth < MAX_TREE_DEPTH && Array.isArray(record.children)) {
      const validChildren = record.children
        .filter(
          (child) =>
            typeof child === "object" && child !== null && !Array.isArray(child)
        )
        .map((child) => visit(child, depth + 1));
      if (validChildren.length > 0) {
        normalized.children = validChildren;
      }
    }

    return normalized;
  };

  return visit(rawNode, 0);
}

export async function generateMindMap(
  documentText: string
): Promise<{ mindMap: ServerMindMapNode; modelUsed: string }> {
  const ai = getGeminiClient();
  const preparedText =
    documentText.length > MAX_AI_INPUT_LENGTH
      ? documentText.slice(0, MAX_AI_INPUT_LENGTH)
      : documentText;

  const modelsToTry = getOrderedModels();
  let rawOutput = "";
  let modelUsed = modelsToTry[0] ?? "unknown";
  let lastModelError: unknown;

  for (const model of modelsToTry) {
    try {
      rawOutput = await withRetry(async () => {
        const stream = await ai.interactions.create({
          model,
          input: `Generate a mind map for the following document:\n\n---\n${preparedText}\n---`,
          system_instruction: SYSTEM_INSTRUCTION,
          ...(model === "gemini-3.5-flash-lite"
            ? {}
            : { generation_config: { thinking_level: "low" as const } }),
          response_format: {
            type: "text",
            mime_type: "application/json",
          },
          stream: true,
          store: false,
        });

        let accumulated = "";
        for await (const event of stream) {
          if (
            event.event_type === "step.delta" &&
            event.delta.type === "text" &&
            event.delta.text
          ) {
            accumulated += event.delta.text;
          }
        }
        return accumulated;
      });
      modelUsed = model;
      lastModelError = undefined;
      break;
    } catch (modelErr) {
      lastModelError = modelErr;
      if (getErrorStatus(modelErr) === 429) {
        markModelRateLimited(model);
        console.warn(
          `Model ${model} reached rate limit (429); trying fallback model...`
        );
        continue;
      }
      throw modelErr;
    }
  }

  if (lastModelError) {
    throw lastModelError;
  }

  let jsonStr = rawOutput.trim();
  if (!jsonStr) {
    throw new Error("The AI model returned an empty response. Please try again.");
  }

  const fenceRegex = /^```(?:json)?\s*\n?(.*?)\n?\s*```$/s;
  const match = jsonStr.match(fenceRegex);
  if (match && match[1]) {
    jsonStr = match[1].trim();
  }

  const parsedData: unknown = JSON.parse(jsonStr);
  return {
    mindMap: normalizeTree(parsedData),
    modelUsed,
  };
}
