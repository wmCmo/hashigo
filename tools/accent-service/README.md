# The accent service (decision 87)

The accent pipeline in a container on Cloud Run: every device's 読み, 型 and OJAD come from
here (decision 94). Same functions (`tools/accent_answers.py`), same pinned packages, and the UniDic
dictionary copied from `.venv-accent` (2.3.0+20201004). On 2026-12-20 it gave answers
identical to the laptop pipeline for 8 words and 2 sentences, run locally as plain Python.

It answers only `/derive` and `/sentences`, and only with `X-Hashigo-Secret`; `/health`
is open and says only the version. With `ACCENT_SECRET` unset it refuses everything.

## Run it locally

```powershell
$env:ACCENT_SECRET="any-local-value"; $env:PORT="8099"; $env:HOST="127.0.0.1"; C:\DEV\WEB\hashigo\.venv-accent\Scripts\python tools\accent_service.py
```

The dev server forwards to it when started with `$env:ACCENT_URL="http://127.0.0.1:8099"`
and the same `$env:ACCENT_SECRET`; `wrangler dev` reads both from `cloud/app/.dev.vars`.

## Deploy (not done yet: needs his gcloud login)

The image has not been built yet: Docker Desktop was not running on 2026-12-20, so the
first build is Cloud Build's. Run each command from `C:\DEV\WEB\hashigo-friends`.

1. Make the build folder (tools + Dockerfile + the 1 GB dictionary):

   ```powershell
   python tools\accent-service\prepare.py --venv C:\DEV\WEB\hashigo\.venv-accent
   ```

2. Sign in and pick the project:

   ```powershell
   gcloud auth login
   gcloud config set project hashigo-518308
   gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com
   ```

3. Make the shared secret without printing it, and store it in Secret Manager:

   ```powershell
   $file = "$env:TEMP\accent-secret.txt"; [IO.File]::WriteAllText($file, (python -c "import secrets; print(secrets.token_hex(32), end='')")); gcloud secrets create accent-secret --data-file=$file; Remove-Item $file
   ```

4. Build and deploy (Tokyo, scales to zero; 2 GiB for the dictionaries):

   ```powershell
   gcloud run deploy hashigo-accent --source build\accent-service --region asia-northeast1 --memory 2Gi --cpu 1 --min-instances 0 --max-instances 2 --concurrency 8 --timeout 30 --allow-unauthenticated --set-secrets ACCENT_SECRET=accent-secret:latest
   ```

   `--allow-unauthenticated` is deliberate: the Worker cannot mint Google ID tokens, so
   the lock is the secret header. Note the service URL it prints.

5. Check it, then give the Worker the URL and the secret:

   ```powershell
   curl.exe https://<service-url>/health
   gcloud secrets versions access latest --secret accent-secret | Set-Clipboard
   ```

   Then, in `cloud\app`, run `npx wrangler@4 secret put ACCENT_SECRET` (paste) and
   `npx wrangler@4 secret put ACCENT_URL` (the service URL, no trailing slash).
   Clear the clipboard afterwards.

Until step 5, friends' cards keep empty 読み, 型 and OJAD and fill on a later open; the
app treats "not set up" exactly like "not answering".
