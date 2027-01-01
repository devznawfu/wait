# wait.dcism.org

1. Copy `.env.example` to `.env` and set `ADMIN_PASSWORD` (12+ characters).
2. Run `docker compose up -d --build`.
3. Open http://localhost:8080 for the cat and http://localhost:8080/admin/ for its sounds.
   The cat lounge, still being built, is at http://localhost:8080/next/.

Uploaded sounds live in the `sounds` Docker volume and survive restarts and rebuilds.
`docker compose down -v` deletes them.

Add `?dev` to the address (http://localhost:8080/?dev) for buttons that jump to any state, with
made-up check data.

## The checker

While it runs, the `checker` container contacts the real ISMIS once a minute, and while ISMIS is up
it also loads the public page once a minute for the screenshot. To stop that:
`docker compose stop checker`. The site then says the checker is asleep.

Every check is kept in the `audit` Docker volume, which the website cannot serve. To read it:
`docker compose cp checker:/data/audit/ismis_audit.csv .`
