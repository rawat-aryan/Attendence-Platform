FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt .
# generous timeout/retries: on a slow link pip hits its 15s socket timeout and
# reports "no matching distribution", which reads as a dependency bug and isn't
RUN pip install --no-cache-dir --timeout 120 --retries 10 -r requirements.txt

COPY . .

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload"]
