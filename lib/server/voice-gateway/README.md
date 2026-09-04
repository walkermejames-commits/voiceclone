# Next.js voice gateway client

Server-only client for the versioned local Python `/v1` voice gateway. Tokens, URLs with credentials, and filesystem paths never leave the server.

## Server-only environment variables

These initialize **new** projects. Saved `project.voiceEngineSettings` override them at runtime.

| Variable | Default | Role |
| --- | --- | --- |
| `VOICE_ENGINE_DEFAULT` | `windows-system-speech` | Default engine id for a new project |
| `LOCAL_VOICE_SERVER_URL` | `http://127.0.0.1:8090` | Loopback origin for the `/v1` gateway |
| `ENABLE_LOCAL_CLONING` | `false` | Default for `enableLocalCloning` |
| `ENABLE_EXPERIMENTAL_VOICE_CONVERSION` | `false` | Flag only; conversion is not implemented |
| `VOICE_GATEWAY_TOKEN` | empty | Shared token sent as `X-ChipVoice-Token` |
| `LOCAL_TTS_SERVER_TOKEN` | empty | Backward-compatible alias for the token |

`VOICE_GATEWAY_TOKEN` must stay in the Next.js server environment. Do not put it in project JSON, browser props, client bundles, or logs.

Health checks and synthesis resolve the same project settings. The `/health` page shows environment defaults only.
