<p align="center"><a href="https://tikiapi.com"><img src="https://raw.githubusercontent.com/tikiapi/n8n-nodes-tikiapi/main/.github/assets/banner-light.webp" alt="TikiAPI node for n8n: cheaper video generation in every workflow" width="100%"></a></p>

# n8n-nodes-tikiapi

**Cheaper video generation in n8n: Seedance, Kling, Wan and more, pay per result.**

This is an [n8n](https://n8n.io/) community node for [TikiAPI](https://tikiapi.com). One node and one API key give your
workflows video models (Seedance, Kling, Wan, Gemini Omni and more), image models, songs, sound effects and text models.
You pay for each finished result from your TikiAPI balance, with no subscription. A generation that fails or is canceled
is not charged.

[Installation](#installation) · [Credentials](#credentials) · [Operations](#operations) ·
[Example workflow](#example-workflow) · [Compatibility](#compatibility) · [Resources](#resources)

## Installation

In n8n, open **Settings → Community Nodes → Install**, enter `n8n-nodes-tikiapi` and confirm.

On a self-hosted n8n you can also follow the
[community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/).

## Credentials

1. Sign up at [tikiapi.com](https://tikiapi.com) and create an API key in the
   [dashboard](https://tikiapi.com/dashboard).
2. In n8n, create a **TikiAPI API** credential and paste the key into **API Key**.
3. Save. n8n checks the key by reading your account; "Connection successful" means it works.

The key is sent as `Authorization: Bearer <key>` to `https://api.tikiapi.com`.

## Operations

| Resource | Operation | What it does |
|---|---|---|
| Generation | **Create** | Orders a video, an image, a song or a sound effect. Pick the type and the model (the list and its prices load live from your account), write the prompt, and add seconds, resolution, aspect ratio, sound, reference image, video or audio links, a webhook URL and more under **Additional Fields**. With **Wait for Result** on, the node checks the generation until it finishes and can **download the result** as binary data. |
| Generation | **Estimate Price** | Shows what the same order would cost and whether your balance covers it. Nothing is ordered. |
| Generation | **Get** | Gets one generation and its result links, and can download the files. |
| Generation | **Get Many** | Lists your generations, newest first, with an optional end user filter. |
| Generation | **Cancel** | Cancels a generation that is still queued. |
| File | **Upload** | Uploads binary data from an earlier node and returns a link and an ID to use as a reference in a generation. Links work for 48 hours. |
| Chat | **Message a Model** | Sends chat messages to a text model (OpenAI-style chat completions). **Simplify** returns just the answer and token usage. |
| Account | **Get Balance** | Returns your balance and how many generations may run at once. |

Notes:

- **Models and prices are never fixed in the node.** They load from `GET /v1/models` each time you open the list, so new
  models appear by themselves. Resolution and aspect ratio lists follow the model you picked.
- **Waiting.** A video can take several minutes. Under **Options** you can set how often to check (default 10 seconds)
  and the longest wait (default 30 minutes). If the wait ends first, the node stops with the generation ID; the
  generation keeps running and you can fetch it later with **Get**. For long jobs you can also turn **Wait for Result**
  off and use a **Webhook URL**.
- **Failed generations.** If a generation fails or is canceled, the node stops with TikiAPI's code and message (for
  example `content_refused`), so you can route it with n8n's error output.
- **Retries.** Set an **Idempotency Key** under **Options** if you use n8n's *Retry On Fail*: the same key returns the
  same generation and is never charged twice.
- **Result links are temporary.** Turn on **Download Result** to keep the files.
- **AI agents.** The node can be used as a tool by n8n's AI Agent node.

## Example workflow

Text to video, saved as a file:

1. **Manual Trigger** (or any trigger: a form, a sheet row, a chat message).
2. **TikiAPI** → Resource *Generation*, Operation *Estimate Price*: check the price first (optional).
3. **TikiAPI** → Resource *Generation*, Operation *Create*:
   - Type: *Video*, Model: pick one from the list
   - Prompt: `A cat surfs a big wave at sunset, slow motion`
   - Additional Fields: Seconds `5`, Aspect Ratio `9:16`
   - Wait for Result: on, Download Result: on
4. Any node that takes a file, for example **Google Drive → Upload** or **Telegram → Send Video**, using the binary
   field `data`.

To animate your own picture, put a **TikiAPI → File → Upload** node before step 3 and pass `{{ $json.url }}` into
**Reference Image URLs** (Image Mode *First Frame* makes it the opening frame).

You can paste this into n8n to start (pick your credential and a model after pasting):

```json
{
  "nodes": [
    {
      "parameters": {},
      "name": "Start",
      "type": "n8n-nodes-base.manualTrigger",
      "typeVersion": 1,
      "position": [0, 0]
    },
    {
      "parameters": {
        "resource": "generation",
        "operation": "create",
        "kind": "video",
        "model": "",
        "prompt": "A cat surfs a big wave at sunset, slow motion",
        "additionalFields": { "duration": 5, "aspectRatio": "9:16" },
        "waitForResult": true,
        "downloadResult": true,
        "binaryPropertyName": "data"
      },
      "name": "Make a video",
      "type": "n8n-nodes-tikiapi.tikiApi",
      "typeVersion": 1,
      "position": [240, 0]
    }
  ],
  "connections": {
    "Start": { "main": [[{ "node": "Make a video", "type": "main", "index": 0 }]] }
  }
}
```

## Compatibility

- Built with `@n8n/node-cli` 1.7 and `n8n-workflow` 3.
- Tested on n8n 3.7.6 (self-hosted, Docker). Older n8n versions with community node support should work but are not
  tested.

## Resources

- [TikiAPI documentation](https://tikiapi.com/docs)
- [TikiAPI OpenAPI description](https://api.tikiapi.com/openapi.json)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)

## Development

```bash
npm install
npm run lint     # n8n's community node linter
npm run build
npm test         # unit tests on the build output, no network
npm run dev      # n8n with this node and hot reload (needs Docker or Podman)
```

Releases are published to npm from GitHub Actions with a provenance statement when a version tag (for example
`0.1.0`) is pushed: see `.github/workflows/publish.yml`.

## License

[MIT](LICENSE)
