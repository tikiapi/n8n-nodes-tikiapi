// Runs the node's execute() with a fake n8n context and a fake API: no network, no charges.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

// The node is CommonJS, so n8n-workflow is loaded the same way to share its error classes.
const require = createRequire(import.meta.url);
const { TikiApi } = require('../dist/nodes/TikiApi/TikiApi.node.js');
const { NodeApiError, NodeOperationError } = require('n8n-workflow');

function context(params, api, { items = [{ json: {} }], continueOnFail = false } = {}) {
	const calls = [];
	const ctx = {
		calls,
		getInputData: () => items,
		getNodeParameter: (name, _i, fallback) => {
			if (name in params) return params[name];
			if (fallback !== undefined) return fallback;
			throw new Error(`Missing parameter ${name}`);
		},
		getNode: () => ({
			id: '1',
			name: 'TikiAPI',
			type: 'n8n-nodes-tikiapi.tikiApi',
			typeVersion: 1,
			position: [0, 0],
			parameters: {},
		}),
		continueOnFail: () => continueOnFail,
		getExecutionCancelSignal: () => undefined,
		helpers: {
			httpRequestWithAuthentication: async (credential, request) => {
				assert.equal(credential, 'tikiApiApi');
				calls.push(request);
				return await api(request);
			},
			httpRequest: async (request) => {
				calls.push(request);
				return Buffer.from('video-bytes');
			},
			prepareBinaryData: async (data, fileName, mimeType) => ({
				data: data.toString('base64'),
				fileName,
				mimeType,
			}),
			assertBinaryData: () => ({ mimeType: 'image/png', fileName: 'photo.png' }),
			getBinaryDataBuffer: async () => Buffer.from('png-bytes'),
		},
	};
	return ctx;
}

function httpError(status, body) {
	const error = new Error(`Request failed with status code ${status}`);
	error.response = { status, data: body };
	return error;
}

const createParams = {
	resource: 'generation',
	operation: 'create',
	kind: 'video',
	model: 'some-video-model',
	prompt: 'A cat surfs',
	additionalFields: {
		duration: 5,
		aspectRatio: '9:16',
		images: 'https://a.com/1.jpg, https://a.com/2.jpg',
	},
	waitForResult: true,
	downloadResult: true,
	binaryPropertyName: 'data',
	options: { pollInterval: 1, maxWait: 30, idempotencyKey: 'k1' },
};

test('Create sends the order, waits for the result and downloads it', async () => {
	let polls = 0;
	const ctx = context(createParams, async (request) => {
		if (request.method === 'POST' && request.url.endsWith('/v1/generations')) {
			return { id: 'gen_1', status: 'queued' };
		}
		if (request.method === 'GET' && request.url.endsWith('/v1/generations/gen_1')) {
			polls++;
			return polls < 2
				? { id: 'gen_1', status: 'running', outputs: [] }
				: {
						id: 'gen_1',
						status: 'succeeded',
						outputs: [{ url: 'https://cdn.example.com/gen_1.mp4', content_type: 'video/mp4' }],
					};
		}
		throw new Error(`Unexpected ${request.method} ${request.url}`);
	});
	const [out] = await new TikiApi().execute.call(ctx);
	const order = ctx.calls[0];
	assert.equal(order.url, 'https://api.tikiapi.com/v1/generations');
	assert.equal(order.headers['Idempotency-Key'], 'k1');
	assert.deepEqual(order.body, {
		model: 'some-video-model',
		prompt: 'A cat surfs',
		duration: 5,
		aspect_ratio: '9:16',
		images: ['https://a.com/1.jpg', 'https://a.com/2.jpg'],
	});
	assert.equal(out.length, 1);
	assert.equal(out[0].json.status, 'succeeded');
	assert.deepEqual(out[0].pairedItem, { item: 0 });
	assert.equal(out[0].binary.data.fileName, 'gen_1.mp4');
	assert.equal(out[0].binary.data.mimeType, 'video/mp4');
	const download = ctx.calls.at(-1);
	assert.equal(download.url, 'https://cdn.example.com/gen_1.mp4');
	assert.equal(download.headers, undefined, 'result links are fetched without the API key');
});

test('Create throws NodeApiError with the code and message of a failed generation', async () => {
	const ctx = context({ ...createParams, downloadResult: false }, async (request) => {
		if (request.method === 'POST') return { id: 'gen_2', status: 'queued' };
		return {
			id: 'gen_2',
			status: 'failed',
			error: { code: 'content_refused', message: 'The model refused the prompt.' },
		};
	});
	await assert.rejects(new TikiApi().execute.call(ctx), (error) => {
		assert.ok(error instanceof NodeApiError);
		assert.match(error.message, /The model refused the prompt\. \[content_refused\]/);
		assert.match(error.description, /gen_2/);
		return true;
	});
});

test('Create without waiting returns the order at once', async () => {
	const ctx = context({ ...createParams, waitForResult: false }, async () => ({
		id: 'gen_3',
		status: 'queued',
	}));
	const [out] = await new TikiApi().execute.call(ctx);
	assert.equal(out[0].json.id, 'gen_3');
	assert.equal(ctx.calls.length, 1);
});

test('API errors carry the API code, message and HTTP status', async () => {
	const ctx = context({ ...createParams, operation: 'estimate' }, async () => {
		throw httpError(400, {
			error: { code: 'unknown_model', message: 'No such model.', retryable: false, docs_url: 'x' },
		});
	});
	await assert.rejects(new TikiApi().execute.call(ctx), (error) => {
		assert.ok(error instanceof NodeApiError);
		assert.equal(error.message, 'No such model. [unknown_model]');
		assert.equal(error.httpCode, '400');
		return true;
	});
});

test('continueOnFail turns an error into an output item', async () => {
	const ctx = context(
		{ resource: 'account', operation: 'getBalance' },
		async () => {
			throw httpError(401, { error: { code: 'invalid_api_key', message: 'Check your key.' } });
		},
		{ continueOnFail: true },
	);
	const [out] = await new TikiApi().execute.call(ctx);
	assert.equal(out[0].json.error, 'Check your key. [invalid_api_key]');
	assert.deepEqual(out[0].pairedItem, { item: 0 });
});

test('Estimate leaves out the webhook and end user', async () => {
	const ctx = context(
		{
			...createParams,
			operation: 'estimate',
			additionalFields: { webhookUrl: 'https://example.com/hook', endUser: 'u1', audio: false },
		},
		async () => ({ object: 'estimate', price: '1.00', can_order_now: true }),
	);
	const [out] = await new TikiApi().execute.call(ctx);
	assert.equal(ctx.calls[0].url, 'https://api.tikiapi.com/v1/generations/estimate');
	assert.deepEqual(ctx.calls[0].body, {
		model: 'some-video-model',
		prompt: 'A cat surfs',
		audio: false,
	});
	assert.equal(out[0].json.price, '1.00');
});

test('Get Many follows the next cursor up to the limit', async () => {
	const pages = {
		undefined: { data: [{ id: 'a' }, { id: 'b' }], next: 'c1' },
		c1: { data: [{ id: 'c' }, { id: 'd' }], next: 'c2' },
		c2: { data: [{ id: 'e' }], next: null },
	};
	const ctx = context(
		{ resource: 'generation', operation: 'getAll', returnAll: true, filters: { endUser: 'u1' } },
		async (request) => pages[String(request.qs.before)],
	);
	const [out] = await new TikiApi().execute.call(ctx);
	assert.deepEqual(
		out.map((item) => item.json.id),
		['a', 'b', 'c', 'd', 'e'],
	);
	assert.equal(ctx.calls[0].qs.end_user, 'u1');
	assert.equal(ctx.calls[0].qs.limit, 100);

	const limited = context(
		{ resource: 'generation', operation: 'getAll', returnAll: false, limit: 3, filters: {} },
		async (request) => pages[String(request.qs.before)],
	);
	const [few] = await new TikiApi().execute.call(limited);
	assert.equal(few.length, 3);
	assert.equal(limited.calls[0].qs.limit, 3);
	assert.equal(limited.calls[1].qs.limit, 1);
});

test('Upload sends the raw bytes with their content type', async () => {
	const ctx = context(
		{ resource: 'file', operation: 'upload', binaryPropertyName: 'data' },
		async () => JSON.stringify({ id: 'upl_1', url: 'https://cdn.example.com/upl_1.png' }),
	);
	const [out] = await new TikiApi().execute.call(ctx);
	const request = ctx.calls[0];
	assert.equal(request.url, 'https://api.tikiapi.com/v1/uploads');
	assert.equal(request.headers['Content-Type'], 'image/png');
	assert.equal(request.json, false);
	assert.equal(request.body.toString(), 'png-bytes');
	assert.equal(out[0].json.id, 'upl_1');
	assert.equal(out[0].json.url, 'https://cdn.example.com/upl_1.png');
});

test('Chat sends OpenAI-shaped messages and simplifies the answer', async () => {
	const ctx = context(
		{
			resource: 'chat',
			operation: 'complete',
			model: 'some-text-model',
			'messages.values': [
				{ role: 'system', content: 'Be short.' },
				{ role: 'user', content: 'Hi' },
			],
			simplify: true,
			options: { maxTokens: 50 },
		},
		async () => ({
			id: 'chat_1',
			model: 'some-text-model',
			choices: [{ message: { role: 'assistant', content: 'Hello!' }, finish_reason: 'stop' }],
			usage: { total_tokens: 5 },
		}),
	);
	const [out] = await new TikiApi().execute.call(ctx);
	assert.deepEqual(ctx.calls[0].body, {
		model: 'some-text-model',
		messages: [
			{ role: 'system', content: 'Be short.' },
			{ role: 'user', content: 'Hi' },
		],
		max_tokens: 50,
	});
	assert.equal(out[0].json.content, 'Hello!');
	assert.equal(out[0].json.finish_reason, 'stop');
});

test('An unknown operation is a NodeOperationError', async () => {
	const ctx = context({ resource: 'account', operation: 'nope' }, async () => ({}));
	await assert.rejects(new TikiApi().execute.call(ctx), NodeOperationError);
});
