import type { IDataObject, ILoadOptionsFunctions, INodePropertyOptions } from 'n8n-workflow';
import { tikiApiRequest } from './transport';
import type { ModelLike } from './utils';
import { isGenerationModel, priceSummary } from './utils';

async function listModels(this: ILoadOptionsFunctions): Promise<ModelLike[]> {
	const response = await tikiApiRequest.call(this, 'GET', '/v1/models');
	return ((response.data as IDataObject[] | undefined) ?? []) as unknown as ModelLike[];
}

function toOption(model: ModelLike): INodePropertyOptions {
	const price = priceSummary(model);
	const description = [price, model.description ?? ''].filter(Boolean).join('. ');
	return { name: model.name || model.id, value: model.id, description };
}

function currentModelId(this: ILoadOptionsFunctions): string {
	const value = this.getCurrentNodeParameter('model');
	return typeof value === 'string' ? value : '';
}

async function capabilityList(
	this: ILoadOptionsFunctions,
	field: 'resolutions' | 'aspect_ratios',
): Promise<INodePropertyOptions[]> {
	const modelId = currentModelId.call(this);
	if (!modelId) return [];
	const model = (await listModels.call(this)).find((entry) => entry.id === modelId);
	const values = model?.capabilities?.[field];
	if (!Array.isArray(values)) return [];
	return values
		.filter((value): value is string => typeof value === 'string')
		.map((value) => ({ name: value, value }));
}

export async function getGenerationModels(
	this: ILoadOptionsFunctions,
): Promise<INodePropertyOptions[]> {
	const kind = String(this.getCurrentNodeParameter('kind') ?? 'video');
	return (await listModels.call(this))
		.filter((model) => isGenerationModel(model, kind))
		.map(toOption);
}

export async function getTextModels(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	return (await listModels.call(this)).filter((model) => model.kind === 'text').map(toOption);
}

export async function getResolutions(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	return await capabilityList.call(this, 'resolutions');
}

export async function getAspectRatios(
	this: ILoadOptionsFunctions,
): Promise<INodePropertyOptions[]> {
	return await capabilityList.call(this, 'aspect_ratios');
}
