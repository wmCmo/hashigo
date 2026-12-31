# The accent pipeline as a Cloud Run service (decision 87).
# Build from the folder `python tools/accent-service/prepare.py` makes, which holds
# the pipeline's tools and a COPY of the UniDic dictionary from .venv-accent
# (2.3.0+20201004): `python -m unidic download` would fetch a different version.
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=8080
WORKDIR /srv

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# The dictionary goes where `unidic` (and so fugashi.Tagger()) looks for it.
COPY unidic-dicdir/ /tmp/dicdir/
RUN python -c "import shutil, unidic, os; d = unidic.DICDIR; shutil.rmtree(d, ignore_errors=True); shutil.move('/tmp/dicdir', d); print(d, os.listdir(d))"

COPY tools/ ./tools/
# Warm both dictionaries at build time, and fail the build if they don't load.
RUN python -c "import sys; sys.path.insert(0, 'tools'); import accent_answers as h; print(h.VERSION, h.derive('梯子')['openjtalk'].get('type'))"

USER 65534
CMD ["python", "tools/accent_service.py"]
