import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INode,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';
import { extractApiError } from './utils';

export const BASE_URL = 'https://api.tikiapi.com';
export const CREDENTIAL_NAME = 'tikiApiApi';

/** Turns whatever an HTTP call threw into a NodeApiError with TikiAPI's own code and message. */
export function toNodeApiError(node: INode, thrown: unknown, itemIndex?: number): NodeApiError {
	const details = extractApiError(thrown);
	if (!details) {
		if (thrown instanceof NodeApiError) return thrown;
		return new NodeApiError(node, thrown as JsonObject, { itemIndex });
	}
	const description = [
		`Code: ${details.code}`,
		details.path ? `Field: ${details.path}` : undefined,
		details.hint,
		details.requestId ? `Request ID: ${details.requestId}` : undefined,
	]
		.filter((part): part is string => Boolean(part))
		.map((part) => (/[.!?]$/.test(part) ? part : `${part}.`))
		.join(' ');
	return new NodeApiError(node, { error: { ...details } } as unknown as JsonObject, {
		message: `${details.message} [${details.code}]`,
		description,
		httpCode: details.httpCode,
		itemIndex,
	});
}

export async function tikiApiRequest(
	this: IExecuteFunctions | ILoadOptionsFunctions,
	method: IHttpRequestMethods,
	path: string,
	options: {
		body?: IDataObject | Buffer;
		qs?: IDataObject;
		headers?: IDataObject;
		itemIndex?: number;
		raw?: boolean;
	} = {},
): Promise<IDataObject> {
	const request: IHttpRequestOptions = {
		method,
		url: `${BASE_URL}${path}`,
		headers: { Accept: 'application/json', ...(options.headers ?? {}) },
		json: !options.raw,
	};
	if (options.qs && Object.keys(options.qs).length > 0) request.qs = options.qs;
	if (options.body !== undefined) request.body = options.body;
	try {
		const response: unknown = await this.helpers.httpRequestWithAuthentication.call(
			this,
			CREDENTIAL_NAME,
			request,
		);
		if (typeof response === 'string') {
			return JSON.parse(response) as IDataObject;
		}
		if (response instanceof Buffer) {
			return JSON.parse(response.toString('utf8')) as IDataObject;
		}
		return (response ?? {}) as IDataObject;
	} catch (thrown) {
		throw toNodeApiError(this.getNode(), thrown, options.itemIndex);
	}
}
