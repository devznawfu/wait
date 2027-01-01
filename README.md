# wait.dcism.org

1. Copy `.env.example` to `.env` and set `ADMIN_PASSWORD` (12+ characters).
2. Run `docker compose up -d --build`.
3. Open http://localhost:8080 for the cat and http://localhost:8080/admin/ for its sounds.

Uploaded sounds live in the `sounds` Docker volume and survive restarts and rebuilds.
`docker compose down -v` deletes them.

Add `?dev` to the address (http://localhost:8080/?dev) for buttons that jump to any state, with
made-up check data.

The uptime checker is not connected yet. See the build order in `CLAUDE.md`.
