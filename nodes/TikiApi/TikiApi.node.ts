import type {
	IBinaryKeyData,
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError, sleep } from 'n8n-workflow';

import { generationFields, generationOperations } from './resources/generation';
import {
	accountOperations,
	chatFields,
	chatOperations,
	fileFields,
	fileOperations,
} from './resources/other';
import {
	getAspectRatios,
	getGenerationModels,
	getResolutions,
	getTextModels,
} from './shared/loadOptions';
import { tikiApiRequest, toNodeApiError } from './shared/transport';
import type { GenerationLike } from './shared/utils';
import {
	binaryFieldName,
	compact,
	generationProblem,
	outputFileName,
	splitList,
	waitForGeneration,
} from './shared/utils';

// Programmatic style: Create waits for the result by polling, downloads results as binary data
// and Upload sends raw binary data. None of these fit the declarative routing model.
export class TikiApi implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'TikiAPI',
		name: 'tikiApi',
		icon: { light: 'file:../../icons/tikiapi.svg', dark: 'file:../../icons/tikiapi.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Generate videos, images, songs and text with TikiAPI',
		defaults: {
			name: 'TikiAPI',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'tikiApiApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Account', value: 'account' },
					{ name: 'Chat', value: 'chat' },
					{ name: 'File', value: 'file' },
					{ name: 'Generation', value: 'generation' },
				],
				default: 'generation',
			},
			...generationOperations,
			...generationFields,
			...fileOperations,
			...fileFields,
			...chatOperations,
			...chatFields,
			...accountOperations,
		],
	};

	methods = {
		loadOptions: {
			getGenerationModels,
			getTextModels,
			getResolutions,
			getAspectRatios,
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				let results: INodeExecutionData[];

				if (resource === 'generation') {
					results = await runGeneration.call(this, operation, i);
				} else if (resource === 'file' && operation === 'upload') {
					results = [{ json: await uploadFile.call(this, i), pairedItem: { item: i } }];
				} else if (resource === 'chat' && operation === 'complete') {
					results = [{ json: await chat.call(this, i), pairedItem: { item: i } }];
				} else if (resource === 'account' && operation === 'getBalance') {
					const account = await tikiApiRequest.call(this, 'GET', '/v1/account', { itemIndex: i });
					results = [{ json: account, pairedItem: { item: i } }];
				} else {
					throw new NodeOperationError(
						this.getNode(),
						`The operation '${operation}' is not supported for the resource '${resource}'`,
						{ itemIndex: i },
					);
				}

				for (const result of results) {
					returnData.push({ ...result, pairedItem: { item: i } });
				}
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				if (error instanceof NodeApiError) {
					// Hands back the same error: it already carries TikiAPI's code and message.
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, { itemIndex: i });
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}

function orderBody(this: IExecuteFunctions, i: number, forEstimate: boolean): IDataObject {
	const fields = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
	const body = compact({
		model: this.getNodeParameter('model', i) as string,
		prompt: this.getNodeParameter('prompt', i) as string,
		duration: fields.duration,
		resolution: fields.resolution,
		aspect_ratio: fields.aspectRatio,
		audio: fields.audio,
		images: splitList(fields.images),
		videos: splitList(fields.videos),
		audios: splitList(fields.audios),
		image_mode: fields.imageMode,
		lyrics: fields.lyrics,
		style: fields.style,
		instrumental: fields.instrumental,
		webhook_url: forEstimate ? undefined : fields.webhookUrl,
		end_user: forEstimate ? undefined : fields.endUser,
	});
	return body as IDataObject;
}

async function fetchGeneration(this: IExecuteFunctions, id: string, i: number) {
	return await tikiApiRequest.call(this, 'GET', `/v1/generations/${encodeURIComponent(id)}`, {
		itemIndex: i,
	});
}

async function runGeneration(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<INodeExecutionData[]> {
	if (operation === 'estimate') {
		const body = orderBody.call(this, i, true);
		return [
			{
				json: await tikiApiRequest.call(this, 'POST', '/v1/generations/estimate', {
					body,
					itemIndex: i,
				}),
			},
		];
	}

	if (operation === 'create') {
		const body = orderBody.call(this, i, false);
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		const headers: IDataObject = {};
		if (options.idempotencyKey) headers['Idempotency-Key'] = String(options.idempotencyKey);
		const created = await tikiApiRequest.call(this, 'POST', '/v1/generations', {
			body,
			headers,
			itemIndex: i,
		});
		const waitForResult = this.getNodeParameter('waitForResult', i, true) as boolean;
		if (!waitForResult) return [{ json: created }];

		const id = String(created.id ?? '');
		const intervalMs = Number(options.pollInterval ?? 10) * 1000;
		const maxWaitMs = Number(options.maxWait ?? 1800) * 1000;
		const { generation, timedOut } = await waitForGeneration<IDataObject & GenerationLike>(
			async () => {
				const signal = this.getExecutionCancelSignal?.();
				if (signal?.aborted) {
					throw new NodeOperationError(this.getNode(), 'The execution was canceled', {
						itemIndex: i,
					});
				}
				return (await fetchGeneration.call(this, id, i)) as IDataObject & GenerationLike;
			},
			{ intervalMs, maxWaitMs, sleep: async (ms) => await sleep(ms) },
		);
		if (timedOut) {
			throw new NodeOperationError(
				this.getNode(),
				`Generation ${id} is still ${String(generation.status)} after ${maxWaitMs / 1000} seconds`,
				{
					itemIndex: i,
					description:
						"It keeps running and is charged only if it succeeds. Raise 'Max Wait (Seconds)', or fetch it later with the Get operation.",
				},
			);
		}
		const problem = generationProblem(generation);
		if (problem) {
			throw new NodeApiError(this.getNode(), generation as unknown as JsonObject, {
				message: `${problem.message} [${problem.code}]`,
				description: `Generation ${id} ended with status '${String(generation.status)}' and code '${problem.code}'. Nothing was charged.`,
				itemIndex: i,
			});
		}
		return [await withDownloads.call(this, generation, i)];
	}

	if (operation === 'get') {
		const id = this.getNodeParameter('generationId', i) as string;
		const generation = (await fetchGeneration.call(this, id, i)) as IDataObject & GenerationLike;
		return [await withDownloads.call(this, generation, i)];
	}

	if (operation === 'cancel') {
		const id = this.getNodeParameter('generationId', i) as string;
		return [
			{
				json: await tikiApiRequest.call(
					this,
					'POST',
					`/v1/generations/${encodeURIComponent(id)}/cancel`,
					{ itemIndex: i },
				),
			},
		];
	}

	if (operation === 'getAll') {
		const returnAll = this.getNodeParameter('returnAll', i, false) as boolean;
		const limit = returnAll ? Infinity : (this.getNodeParameter('limit', i, 50) as number);
		const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
		const found: IDataObject[] = [];
		let before: string | undefined;
		do {
			const qs: IDataObject = compact({
				limit: Math.min(100, limit - found.length),
				before,
				end_user: filters.endUser,
			});
			const page = await tikiApiRequest.call(this, 'GET', '/v1/generations', { qs, itemIndex: i });
			found.push(...((page.data as IDataObject[] | undefined) ?? []));
			before = typeof page.next === 'string' && page.next ? page.next : undefined;
		} while (before && found.length < limit);
		return found.slice(0, limit).map((json) => ({ json }));
	}

	throw new NodeOperationError(
		this.getNode(),
		`The operation '${operation}' is not supported for the resource 'generation'`,
		{ itemIndex: i },
	);
}

async function withDownloads(
	this: IExecuteFunctions,
	generation: IDataObject & GenerationLike,
	i: number,
): Promise<INodeExecutionData> {
	const download = this.getNodeParameter('downloadResult', i, false) as boolean;
	if (!download || generation.status !== 'succeeded') {
		return { json: generation };
	}
	const base = this.getNodeParameter('binaryPropertyName', i, 'data') as string;
	const binary: IBinaryKeyData = {};
	const outputs = generation.outputs ?? [];
	for (let index = 0; index < outputs.length; index++) {
		const output = outputs[index];
		if (!output.url) continue;
		let data: Buffer;
		try {
			// Result links are public and signed, so they are fetched without the API key.
			data = (await this.helpers.httpRequest({
				method: 'GET',
				url: output.url,
				encoding: 'arraybuffer',
				json: false,
			})) as Buffer;
		} catch (thrown) {
			throw toNodeApiError(this.getNode(), thrown, i);
		}
		const fileName = outputFileName(
			String(generation.id ?? ''),
			index,
			output.content_type,
			output.url,
		);
		binary[binaryFieldName(base, index)] = await this.helpers.prepareBinaryData(
			Buffer.from(data),
			fileName,
			output.content_type,
		);
	}
	return { json: generation, binary };
}

async function uploadFile(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const field = this.getNodeParameter('binaryPropertyName', i) as string;
	const binaryData = this.helpers.assertBinaryData(i, field);
	const buffer = await this.helpers.getBinaryDataBuffer(i, field);
	const upload = await tikiApiRequest.call(this, 'POST', '/v1/uploads', {
		body: buffer,
		headers: { 'Content-Type': binaryData.mimeType || 'application/octet-stream' },
		itemIndex: i,
		raw: true,
	});
	return { ...upload, fileName: binaryData.fileName, mimeType: binaryData.mimeType };
}

async function chat(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const messages = (this.getNodeParameter('messages.values', i, []) as IDataObject[]).map(
		(message) => ({ role: String(message.role), content: String(message.content ?? '') }),
	);
	if (messages.length === 0) {
		throw new NodeOperationError(this.getNode(), "Add at least one message in 'Messages'", {
			itemIndex: i,
		});
	}
	const options = this.getNodeParameter('options', i, {}) as IDataObject;
	const body = compact({
		model: this.getNodeParameter('model', i) as string,
		messages,
		max_tokens: options.maxTokens,
		temperature: options.temperature,
	}) as IDataObject;
	const response = await tikiApiRequest.call(this, 'POST', '/v1/chat/completions', {
		body,
		itemIndex: i,
	});
	if (!(this.getNodeParameter('simplify', i, true) as boolean)) return response;
	const choice = ((response.choices as IDataObject[] | undefined) ?? [])[0] ?? {};
	const message = (choice.message as IDataObject | undefined) ?? {};
	return {
		id: response.id,
		model: response.model,
		content: message.content ?? '',
		finish_reason: choice.finish_reason,
		usage: response.usage,
	};
}
