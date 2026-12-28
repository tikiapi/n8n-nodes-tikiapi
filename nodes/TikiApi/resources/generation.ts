import type { INodeProperties } from 'n8n-workflow';

const forGeneration = { resource: ['generation'] };
const forOrder = { resource: ['generation'], operation: ['create', 'estimate'] };
const forId = { resource: ['generation'], operation: ['get', 'cancel'] };

export const generationOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: forGeneration },
		options: [
			{
				name: 'Cancel',
				value: 'cancel',
				description: 'Cancel a generation that is still queued',
				action: 'Cancel a generation',
			},
			{
				name: 'Create',
				value: 'create',
				description: 'Order a video, an image, a song or a sound effect',
				action: 'Create a generation',
			},
			{
				name: 'Estimate Price',
				value: 'estimate',
				description: 'See what a generation would cost before you order it',
				action: 'Estimate the price of a generation',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get one generation and its result',
				action: 'Get a generation',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List your generations, newest first',
				action: 'Get many generations',
			},
		],
		default: 'create',
	},
];

export const generationFields: INodeProperties[] = [
	// ----------------------------------
	//         create, estimate
	// ----------------------------------
	{
		displayName: 'Type',
		name: 'kind',
		type: 'options',
		required: true,
		displayOptions: { show: forOrder },
		options: [
			{ name: 'Audio', value: 'audio', description: 'Songs and sound effects' },
			{ name: 'Image', value: 'image' },
			{ name: 'Video', value: 'video' },
		],
		default: 'video',
		description: 'What to make. The model list below shows the models of this type.',
	},
	{
		displayName: 'Model Name or ID',
		name: 'model',
		type: 'options',
		required: true,
		displayOptions: { show: forOrder },
		typeOptions: {
			loadOptionsMethod: 'getGenerationModels',
			loadOptionsDependsOn: ['kind'],
		},
		default: '',
		description:
			'The model to use, with its live price. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Prompt',
		name: 'prompt',
		type: 'string',
		required: true,
		displayOptions: { show: forOrder },
		typeOptions: { rows: 4 },
		default: '',
		placeholder: 'e.g. A cat surfs a big wave at sunset, slow motion',
		description: 'What to make. Each model has its own longest prompt.',
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		displayOptions: { show: forOrder },
		default: {},
		options: [
			{
				displayName: 'Aspect Ratio Name or ID',
				name: 'aspectRatio',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getAspectRatios',
					loadOptionsDependsOn: ['model'],
				},
				default: '',
				description:
					'The shape of the result, such as 9:16 or 16:9. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'End User ID',
				name: 'endUser',
				type: 'string',
				displayOptions: { show: { '/operation': ['create'] } },
				default: '',
				description:
					'Your own ID for the customer this generation is for. It is kept and returned, never sent to the model.',
			},
			{
				displayName: 'Image Mode',
				name: 'imageMode',
				type: 'options',
				options: [
					{
						name: 'First Frame',
						value: 'first_frame',
						description: 'The first image opens the clip',
					},
					{
						name: 'First and Last Frame',
						value: 'first_last_frame',
						description: 'The first image opens the clip and the second one ends it',
					},
					{
						name: 'Reference',
						value: 'reference',
						description: 'The images show people, objects or places to keep',
					},
				],
				default: 'reference',
				description: 'How a video model uses the reference images',
			},
			{
				displayName: 'Instrumental',
				name: 'instrumental',
				type: 'boolean',
				default: false,
				description: 'Whether a song has no vocals',
			},
			{
				displayName: 'Lyrics',
				name: 'lyrics',
				type: 'string',
				typeOptions: { rows: 4 },
				default: '',
				description: 'For songs: the words to sing',
			},
			{
				displayName: 'Reference Audio URLs',
				name: 'audios',
				type: 'string',
				default: '',
				placeholder: 'e.g. https://example.com/voice.mp3',
				description:
					'Links or upload IDs of reference audio, separated by commas or new lines. Use the File resource to upload binary data.',
			},
			{
				displayName: 'Reference Image URLs',
				name: 'images',
				type: 'string',
				default: '',
				placeholder: 'e.g. https://example.com/photo.jpg',
				description:
					'Links or upload IDs of reference images, separated by commas or new lines. Use the File resource to upload binary data.',
			},
			{
				displayName: 'Reference Video URLs',
				name: 'videos',
				type: 'string',
				default: '',
				placeholder: 'e.g. https://example.com/clip.mp4',
				description:
					'Links or upload IDs of reference videos, separated by commas or new lines. Use the File resource to upload binary data.',
			},
			{
				displayName: 'Resolution Name or ID',
				name: 'resolution',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getResolutions',
					loadOptionsDependsOn: ['model'],
				},
				default: '',
				description:
					'Such as 720p for a clip or 2K for an image. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Seconds',
				name: 'duration',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 360 },
				default: 5,
				description: 'Length of a clip, a song or a sound effect. Each model has its own range.',
			},
			{
				displayName: 'Sound',
				name: 'audio',
				type: 'boolean',
				default: true,
				description:
					'Whether the clip has sound. Turn it off for a silent clip where the model allows it.',
			},
			{
				displayName: 'Style',
				name: 'style',
				type: 'string',
				default: '',
				placeholder: 'e.g. upbeat synth pop',
				description: 'For songs: the music style',
			},
			{
				displayName: 'Webhook URL',
				name: 'webhookUrl',
				type: 'string',
				displayOptions: { show: { '/operation': ['create'] } },
				default: '',
				placeholder: 'e.g. https://example.com/webhook',
				description: 'A public HTTPS address that receives the finished generation',
			},
		],
	},

	// ----------------------------------
	//         create: waiting
	// ----------------------------------
	{
		displayName: 'Wait for Result',
		name: 'waitForResult',
		type: 'boolean',
		required: true,
		displayOptions: { show: { resource: ['generation'], operation: ['create'] } },
		default: true,
		description:
			'Whether to wait until the generation finishes. Turn it off to get the ID at once and check it later with Get.',
	},

	// ----------------------------------
	//         get, cancel
	// ----------------------------------
	{
		displayName: 'Generation ID',
		name: 'generationId',
		type: 'string',
		required: true,
		displayOptions: { show: forId },
		default: '',
		placeholder: 'e.g. gen_abc123',
		description: 'The ID returned when the generation was created',
	},

	// ----------------------------------
	//         download (create, get)
	// ----------------------------------
	{
		displayName: 'Download Result',
		name: 'downloadResult',
		type: 'boolean',
		required: true,
		default: false,
		description:
			'Whether to download the finished files as binary data. Result links are temporary, so download them to keep them.',
		displayOptions: {
			show: { resource: ['generation'], operation: ['create'], waitForResult: [true] },
		},
	},
	{
		displayName: 'Download Result',
		name: 'downloadResult',
		type: 'boolean',
		required: true,
		default: false,
		description:
			'Whether to download the finished files as binary data. Result links are temporary, so download them to keep them.',
		displayOptions: { show: { resource: ['generation'], operation: ['get'] } },
	},
	{
		displayName: 'Put Output File in Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		hint: 'The name of the output binary field. More results go to data_2, data_3 and so on.',
		displayOptions: {
			show: {
				resource: ['generation'],
				operation: ['create'],
				waitForResult: [true],
				downloadResult: [true],
			},
		},
	},
	{
		displayName: 'Put Output File in Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		hint: 'The name of the output binary field. More results go to data_2, data_3 and so on.',
		displayOptions: {
			show: { resource: ['generation'], operation: ['get'], downloadResult: [true] },
		},
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		displayOptions: { show: { resource: ['generation'], operation: ['create'] } },
		default: {},
		options: [
			{
				displayName: 'Check Every (Seconds)',
				name: 'pollInterval',
				type: 'number',
				typeOptions: { minValue: 2 },
				displayOptions: { hide: { '/waitForResult': [false] } },
				default: 10,
				description: 'How often to check the generation while waiting',
			},
			{
				displayName: 'Idempotency Key',
				name: 'idempotencyKey',
				type: 'string',
				default: '',
				description:
					'Any text of yours. Sending the same key again returns the same generation and never charges twice.',
			},
			{
				displayName: 'Max Wait (Seconds)',
				name: 'maxWait',
				type: 'number',
				typeOptions: { minValue: 10 },
				displayOptions: { hide: { '/waitForResult': [false] } },
				default: 1800,
				description:
					'How long to wait before stopping. The generation keeps running and can be fetched later with Get.',
			},
		],
	},

	// ----------------------------------
	//         getAll
	// ----------------------------------
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		displayOptions: { show: { resource: ['generation'], operation: ['getAll'] } },
		default: false,
		description: 'Whether to return all results or only up to a given limit',
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		displayOptions: {
			show: { resource: ['generation'], operation: ['getAll'], returnAll: [false] },
		},
		typeOptions: { minValue: 1 },
		default: 50,
		description: 'Max number of results to return',
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		displayOptions: { show: { resource: ['generation'], operation: ['getAll'] } },
		default: {},
		options: [
			{
				displayName: 'End User ID',
				name: 'endUser',
				type: 'string',
				default: '',
				description: 'Only generations made for this end user',
			},
		],
	},
];
