/**
 * Pure helpers with no n8n runtime calls, so they can be unit tested on their own.
 */

export const FINISHED_STATUSES = ['succeeded', 'failed', 'canceled'] as const;

export interface GenerationLike {
	id?: string;
	status?: string;
	error?: { code?: string; message?: string } | null;
	outputs?: Array<{ url?: string; content_type?: string }>;
}

export interface ApiErrorDetails {
	code: string;
	message: string;
	hint?: string;
	path?: string;
	requestId?: string;
	httpCode?: string;
}

export interface WaitOptions {
	/** Milliseconds between two checks. */
	intervalMs: number;
	/** Milliseconds to wait in total before giving up. */
	maxWaitMs: number;
	sleep: (ms: number) => Promise<void>;
	now?: () => number;
}

export interface WaitResult<T> {
	generation: T;
	timedOut: boolean;
	checks: number;
}

export function isFinished(status: unknown): boolean {
	return typeof status === 'string' && (FINISHED_STATUSES as readonly string[]).includes(status);
}

/**
 * Checks a generation until it reaches a final status or the time runs out.
 * `fetchGeneration` is called once at the start, then after every interval.
 */
export async function waitForGeneration<T extends GenerationLike>(
	fetchGeneration: () => Promise<T>,
	options: WaitOptions,
): Promise<WaitResult<T>> {
	const now = options.now ?? (() => Date.now());
	const intervalMs = Math.max(1000, options.intervalMs);
	const deadline = now() + Math.max(0, options.maxWaitMs);
	let checks = 1;
	let generation = await fetchGeneration();
	while (!isFinished(generation.status)) {
		const left = deadline - now();
		if (left <= 0) {
			return { generation, timedOut: true, checks };
		}
		await options.sleep(Math.min(intervalMs, left));
		generation = await fetchGeneration();
		checks++;
	}
	return { generation, timedOut: false, checks };
}

/** The code and message of a generation that did not succeed. */
export function generationProblem(generation: GenerationLike): ApiErrorDetails | undefined {
	if (generation.status === 'succeeded' || !isFinished(generation.status)) {
		return undefined;
	}
	if (generation.status === 'canceled') {
		return {
			code: generation.error?.code ?? 'canceled',
			message: generation.error?.message ?? 'The generation was canceled.',
		};
	}
	return {
		code: generation.error?.code ?? 'generation_failed',
		message: generation.error?.message ?? 'The generation did not produce a result.',
	};
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	if (value && typeof value === 'object' && !Array.isArray(value)) {
		return value as Record<string, unknown>;
	}
	if (typeof value === 'string' && value.trim().startsWith('{')) {
		try {
			return asRecord(JSON.parse(value));
		} catch {
			return undefined;
		}
	}
	return undefined;
}

function errorBodyOf(candidate: unknown): ApiErrorDetails | undefined {
	const body = asRecord(candidate);
	const inner = asRecord(body?.error);
	if (!inner || typeof inner.code !== 'string' || typeof inner.message !== 'string') {
		return undefined;
	}
	const details: ApiErrorDetails = { code: inner.code, message: inner.message };
	if (typeof inner.hint === 'string') details.hint = inner.hint;
	if (typeof inner.path === 'string') details.path = inner.path;
	if (typeof inner.request_id === 'string') details.requestId = inner.request_id;
	return details;
}

/**
 * Finds TikiAPI's `{ error: { code, message } }` body inside whatever an HTTP helper threw.
 * n8n wraps request errors in different ways across versions, so several places are checked.
 */
export function extractApiError(thrown: unknown): ApiErrorDetails | undefined {
	const seen = new Set<unknown>();
	const queue: unknown[] = [thrown];
	while (queue.length > 0) {
		const item = queue.shift();
		if (!item || seen.has(item)) continue;
		seen.add(item);
		const direct = errorBodyOf(item);
		if (direct) return direct;
		const record = asRecord(item);
		if (!record) continue;
		const response = asRecord(record.response);
		const status = response?.status ?? response?.statusCode ?? record.httpCode ?? record.statusCode;
		for (const next of [
			response?.data,
			response?.body,
			record.body,
			record.data,
			record.error,
			record.description,
			record.cause,
			asRecord(record.context)?.data,
			record.errorResponse,
		]) {
			const found = errorBodyOf(next);
			if (found) {
				if (status !== undefined && status !== null) found.httpCode = String(status);
				return found;
			}
			if (next && typeof next === 'object') queue.push(next);
		}
	}
	return undefined;
}

/** Splits links or upload ids given as an array, or as text separated by commas or new lines. */
export function splitList(value: unknown): string[] {
	if (value === undefined || value === null) return [];
	const parts = Array.isArray(value) ? value : String(value).split(/[\n,]/);
	return parts.map((part) => String(part).trim()).filter((part) => part.length > 0);
}

/** Drops empty values so the API only gets what the user set. */
export function compact<T extends Record<string, unknown>>(body: T): Partial<T> {
	const result: Partial<T> = {};
	for (const [key, value] of Object.entries(body)) {
		if (value === undefined || value === null || value === '') continue;
		if (Array.isArray(value) && value.length === 0) continue;
		(result as Record<string, unknown>)[key] = value;
	}
	return result;
}

const EXTENSIONS: Record<string, string> = {
	'video/mp4': 'mp4',
	'video/webm': 'webm',
	'video/quicktime': 'mov',
	'image/png': 'png',
	'image/jpeg': 'jpg',
	'image/webp': 'webp',
	'image/gif': 'gif',
	'audio/mpeg': 'mp3',
	'audio/mp3': 'mp3',
	'audio/wav': 'wav',
	'audio/x-wav': 'wav',
	'audio/ogg': 'ogg',
	'audio/aac': 'aac',
	'audio/flac': 'flac',
};

/** A file name for a downloaded result, from its content type or its link. */
export function outputFileName(
	generationId: string,
	index: number,
	contentType?: string,
	url?: string,
): string {
	const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
	let extension = EXTENSIONS[type];
	if (!extension && url) {
		const match = /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(url);
		if (match) extension = match[1].toLowerCase();
	}
	if (!extension && type.includes('/')) extension = type.split('/')[1];
	const suffix = index > 0 ? `-${index + 1}` : '';
	return `${generationId || 'result'}${suffix}.${extension || 'bin'}`;
}

/** The binary field for each result: `data`, then `data_2`, `data_3`... */
export function binaryFieldName(base: string, index: number): string {
	return index === 0 ? base : `${base}_${index + 1}`;
}

export interface ModelLike {
	id: string;
	name?: string;
	kind?: string;
	description?: string | null;
	capabilities?: Record<string, unknown>;
	pricing?: Array<{ unit?: string; usd?: string; resolution?: string | null }>;
}

/** Whether a model takes orders through /v1/generations (speech and transcription models do not). */
export function isGenerationModel(model: ModelLike, kind: string): boolean {
	if (model.kind !== kind) return false;
	if (kind !== 'audio') return true;
	const capabilities = model.capabilities ?? {};
	return typeof capabilities.min_seconds === 'number';
}

/** "From $0.06 per second" from the model's live prices, or an empty string. */
export function priceSummary(model: ModelLike): string {
	const prices = (model.pricing ?? [])
		.map((price) => ({ unit: price.unit, usd: Number(price.usd) }))
		.filter((price) => price.unit && Number.isFinite(price.usd));
	if (prices.length === 0) return '';
	const cheapest = prices.reduce((low, price) => (price.usd < low.usd ? price : low));
	const unit = cheapest.unit === 'item' ? 'result' : cheapest.unit;
	const usd = cheapest.usd.toFixed(cheapest.usd < 0.01 ? 4 : 2);
	return `${prices.length > 1 ? 'From ' : ''}$${usd} per ${unit}`;
}
