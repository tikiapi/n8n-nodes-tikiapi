// Unit tests for the pure helpers. They run against the build output: npm run build && npm test.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import utils from '../dist/nodes/TikiApi/shared/utils.js';

const {
	binaryFieldName,
	compact,
	extractApiError,
	generationProblem,
	isFinished,
	isGenerationModel,
	outputFileName,
	priceSummary,
	splitList,
	waitForGeneration,
} = utils;

function fakeClock() {
	let time = 0;
	const sleeps = [];
	return {
		now: () => time,
		sleep: async (ms) => {
			sleeps.push(ms);
			time += ms;
		},
		sleeps,
	};
}

test('isFinished knows the final statuses', () => {
	for (const status of ['succeeded', 'failed', 'canceled']) assert.equal(isFinished(status), true);
	for (const status of ['queued', 'running', undefined, 42])
		assert.equal(isFinished(status), false);
});

test('waitForGeneration polls until the generation succeeds', async () => {
	const clock = fakeClock();
	const statuses = ['queued', 'running', 'running', 'succeeded'];
	let calls = 0;
	const result = await waitForGeneration(async () => ({ id: 'gen_1', status: statuses[calls++] }), {
		intervalMs: 5000,
		maxWaitMs: 60000,
		sleep: clock.sleep,
		now: clock.now,
	});
	assert.equal(result.timedOut, false);
	assert.equal(result.generation.status, 'succeeded');
	assert.equal(result.checks, 4);
	assert.deepEqual(clock.sleeps, [5000, 5000, 5000]);
});

test('waitForGeneration returns at once when the first answer is final', async () => {
	const clock = fakeClock();
	const result = await waitForGeneration(async () => ({ status: 'failed' }), {
		intervalMs: 5000,
		maxWaitMs: 60000,
		sleep: clock.sleep,
		now: clock.now,
	});
	assert.equal(result.checks, 1);
	assert.equal(clock.sleeps.length, 0);
});

test('waitForGeneration stops at the max wait and never sleeps past it', async () => {
	const clock = fakeClock();
	const result = await waitForGeneration(async () => ({ status: 'running' }), {
		intervalMs: 4000,
		maxWaitMs: 10000,
		sleep: clock.sleep,
		now: clock.now,
	});
	assert.equal(result.timedOut, true);
	assert.deepEqual(clock.sleeps, [4000, 4000, 2000]);
	assert.equal(result.checks, 4);
});

test('waitForGeneration keeps at least one second between checks', async () => {
	const clock = fakeClock();
	let calls = 0;
	await waitForGeneration(async () => ({ status: calls++ < 2 ? 'running' : 'succeeded' }), {
		intervalMs: 10,
		maxWaitMs: 60000,
		sleep: clock.sleep,
		now: clock.now,
	});
	assert.deepEqual(clock.sleeps, [1000, 1000]);
});

test('generationProblem gives the code and message of a failed or canceled generation', () => {
	assert.equal(generationProblem({ status: 'succeeded' }), undefined);
	assert.equal(generationProblem({ status: 'running' }), undefined);
	assert.deepEqual(
		generationProblem({
			status: 'failed',
			error: { code: 'content_refused', message: 'The model refused the prompt.' },
		}),
		{ code: 'content_refused', message: 'The model refused the prompt.' },
	);
	assert.equal(generationProblem({ status: 'failed', error: null }).code, 'generation_failed');
	assert.equal(generationProblem({ status: 'canceled', error: null }).code, 'canceled');
});

test('extractApiError finds the API body in an axios-like error', () => {
	const thrown = {
		message: 'Request failed with status code 402',
		response: {
			status: 402,
			data: {
				error: {
					code: 'insufficient_balance',
					message: 'Top up to place this order.',
					hint: 'Open the dashboard.',
					request_id: 'req_1',
					retryable: false,
				},
			},
		},
	};
	assert.deepEqual(extractApiError(thrown), {
		code: 'insufficient_balance',
		message: 'Top up to place this order.',
		hint: 'Open the dashboard.',
		requestId: 'req_1',
		httpCode: '402',
	});
});

test('extractApiError looks inside wrapped errors and JSON strings', () => {
	const wrapped = {
		message: 'Bad request',
		cause: {
			response: {
				status: 400,
				body: JSON.stringify({
					error: { code: 'invalid_request', message: 'Bad model.', path: 'model' },
				}),
			},
		},
	};
	const found = extractApiError(wrapped);
	assert.equal(found.code, 'invalid_request');
	assert.equal(found.path, 'model');
	assert.equal(found.httpCode, '400');
	assert.equal(extractApiError(new Error('socket hang up')), undefined);
	assert.equal(extractApiError(undefined), undefined);
});

test('extractApiError survives circular objects', () => {
	const a = { message: 'x' };
	a.cause = a;
	assert.equal(extractApiError(a), undefined);
});

test('splitList takes arrays and text split by commas or new lines', () => {
	assert.deepEqual(splitList(' https://a.com/1.jpg ,https://a.com/2.jpg\nupl_3\n\n'), [
		'https://a.com/1.jpg',
		'https://a.com/2.jpg',
		'upl_3',
	]);
	assert.deepEqual(splitList(['x', ' y ', '']), ['x', 'y']);
	assert.deepEqual(splitList(''), []);
	assert.deepEqual(splitList(undefined), []);
});

test('compact drops empty values but keeps false and zero', () => {
	assert.deepEqual(compact({ a: '', b: undefined, c: null, d: [], e: false, f: 0, g: 'x' }), {
		e: false,
		f: 0,
		g: 'x',
	});
});

test('outputFileName and binaryFieldName', () => {
	assert.equal(outputFileName('gen_1', 0, 'video/mp4'), 'gen_1.mp4');
	assert.equal(outputFileName('gen_1', 1, 'image/png; charset=binary'), 'gen_1-2.png');
	assert.equal(
		outputFileName('gen_1', 0, undefined, 'https://cdn.example.com/a/b.webm?sig=1'),
		'gen_1.webm',
	);
	assert.equal(outputFileName('', 0, 'application/x-unknown'), 'result.x-unknown');
	assert.equal(binaryFieldName('data', 0), 'data');
	assert.equal(binaryFieldName('data', 2), 'data_3');
});

test('isGenerationModel keeps songs and sound effects but not speech or transcription', () => {
	assert.equal(isGenerationModel({ id: 'v', kind: 'video' }, 'video'), true);
	assert.equal(isGenerationModel({ id: 'v', kind: 'video' }, 'image'), false);
	assert.equal(
		isGenerationModel({ id: 's', kind: 'audio', capabilities: { min_seconds: 10 } }, 'audio'),
		true,
	);
	assert.equal(
		isGenerationModel({ id: 't', kind: 'audio', capabilities: { min_seconds: null } }, 'audio'),
		false,
	);
});

test('priceSummary reads the live prices', () => {
	assert.equal(priceSummary({ id: 'a', pricing: [] }), '');
	assert.equal(
		priceSummary({ id: 'a', pricing: [{ unit: 'item', usd: '2.50' }] }),
		'$2.50 per result',
	);
	assert.equal(
		priceSummary({
			id: 'a',
			pricing: [
				{ unit: 'second', usd: '0.20', resolution: '1080p' },
				{ unit: 'second', usd: '0.10', resolution: '720p' },
			],
		}),
		'From $0.10 per second',
	);
	assert.equal(
		priceSummary({ id: 'a', pricing: [{ unit: 'minute', usd: '0.004' }] }),
		'$0.0040 per minute',
	);
});
