# MAT COURSES AI Setup

The frontend calls `POST /api/ai/chat`. The browser never receives the NVIDIA API key.

1. Rotate the exposed NVIDIA key before using this.
2. Copy `.env.example` to `.env`.
3. Put the fresh key in `.env` as `NVIDIA_API_KEY`.
4. Run:

```bash
node server.js
```

5. Open:

```text
http://localhost:4173
```

If `NVIDIA_API_KEY` is missing, the app still works with local fallback tutor responses.
