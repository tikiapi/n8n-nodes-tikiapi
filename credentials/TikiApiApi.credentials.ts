import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class TikiApiApi implements ICredentialType {
	name = 'tikiApiApi';

	displayName = 'TikiAPI API';

	icon: Icon = { light: 'file:../icons/tikiapi.svg', dark: 'file:../icons/tikiapi.dark.svg' };

	documentationUrl = 'https://tikiapi.com/docs';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description: 'Your TikiAPI key. Create one at https://tikiapi.com/dashboard.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://api.tikiapi.com',
			url: '/v1/account',
			method: 'GET',
		},
	};
}
