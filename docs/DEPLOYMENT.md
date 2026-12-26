# Putting Axiom online for free

For a few invited people. Not for a public launch: see "Limits" below.

```
Browser ─▶ Vercel ─────────────▶ Render ────────────▶ Neon
           the pages, and        the API              PostgreSQL + pgvector:
           /api/* forwarded      (512 MB, sleeps)     all records and the PDFs
                                    └─▶ Google Gemini, OpenAlex, arXiv
```

The browser only ever talks to the Vercel address. So the sign-in cookie belongs to one site, and the API needs no address people know.

You need free accounts at [Neon](https://neon.com), [Render](https://render.com) and [Vercel](https://vercel.com). Sign in to Render and Vercel with GitHub, because both read the repository. Push all your work first.

**Never put a password, key or invite code in a file of the repository. It's public.** They go in Render's settings only.

## 1. Database (Neon)

1. Create a project: name `axiom`, **PostgreSQL 16**, region **Singapore** (the same as the API).
2. Open **Connect**, turn **Connection pooling off**, and copy the address that starts with `postgresql://`.

## 2. API (Render)

1. **New → Blueprint**, and choose the `axiom` repository. Render reads `render.yaml`.
2. Fill in what it asks for:

   | Setting | Value |
   |---|---|
   | `DATABASE_URL` | The address from Neon |
   | `CORS_ORIGINS` | `https://YOUR-NAME.vercel.app`: the address you plan to use on Vercel, without a slash at the end |
   | `SIGNUP_INVITE_CODE` | A code you make up, at least 12 characters, such as three words and a number |
   | `GEMINI_API_KEY` | The key from `backend/.env` on your computer |

3. Check that the plan says **Free**, then create it. The first build takes several minutes. It also creates the tables.
4. Open `https://YOUR-API.onrender.com/api/v1/health/db`. It should say `"status":"ok"`.

## 3. Pages (Vercel)

1. In `frontend/vercel.json`, replace `CHANGE-ME.onrender.com` with your API's address from Render. Commit and push.
2. **Add New → Project**, choose the repository, and set **Root Directory** to `frontend`. Add no environment variables. Deploy.
3. If Vercel gave you another address than you planned, put the real one in `CORS_ORIGINS` on Render.

## 4. Check it before inviting anyone

From your phone, not on your own Wi-Fi:

- Create an account through `https://YOUR-NAME.vercel.app/?invite=YOUR-CODE`. That's also the link to send people: it opens the landing page, and the code is filled in when they sign up. (`/signup?invite=` opens the form directly.)
- Without the code, creating an account must be refused.
- Upload a paper, wait until it's ready, open it in the Reader, search for something in it, and ask one question.
- In Render, open **Metrics**: memory should stay well under 512 MB.

## Afterwards

- **An update:** push to `main`. Vercel and Render both deploy it, and Render applies new migrations.
- **Stop new sign-ups:** change `SIGNUP_INVITE_CODE` on Render. Existing accounts keep working.
- **Someone forgot their password** (PowerShell, in `backend/`; it asks for the email and the new password):
  ```powershell
  $env:DATABASE_URL = "the address from Neon"
  uv run python -m app.commands.account set-password
  Remove-Item Env:DATABASE_URL    # or the next command also changes the online database
  ```
- **Back up, about once a week.** Neon's free plan can only go back 6 hours. This makes one file with every record and PDF:
  ```powershell
  conda run -n axiom-pg pg_dump --format=custom --file=backups\online.dump "the address from Neon"
  ```

## Limits

| | |
|---|---|
| Quiet for 15 minutes | Render stops the API. The next visitor waits about a minute; Axiom says so |
| Processing a paper | Slow: a tenth of a processor. Expect minutes, not seconds |
| Space | 1 GB for everything. PDFs can be 20 MB each |
| Traffic | 5 GB a month from Neon. Check Render's and Vercel's own pages for theirs |
| AI | Everyone shares your Gemini quota. `AI_DAILY_REQUESTS` (default 20) limits each person |
| Experiments | Templates don't run (the worker needs Windows). Recording results works |
| Sign-in attempts | All visitors share one count, because the API sees only the proxy's address: 10 wrong invite codes an hour, 50 wrong sign-ins in 15 minutes |

Before a public launch: a paid Gemini plan, email for password resets, account deletion, a privacy page and terms, automatic backups, monitoring.

## When something is wrong

- **"This request didn't come from an Axiom page"**: `CORS_ORIGINS` on Render isn't exactly the address in the browser.
- **404 or "Bad Gateway" on everything**: the address in `frontend/vercel.json`, or the API is still starting. Look at Render's **Logs**.
- **The API restarts by itself**: out of memory. Render's **Events** say so.
