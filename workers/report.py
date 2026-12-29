"""Tells Supabase how a job ended. Uses only Python's standard library."""
import hashlib, hmac, json, time, urllib.error, urllib.request


class Rejected(Exception):
    """The job can't work with what it was given, so trying again won't help. The code is shown as a message in the app."""


def sign(secret: str, timestamp: str, body: str) -> str:
    return hmac.new(secret.encode(), f"{timestamp}.{body}".encode(), hashlib.sha256).hexdigest()


def send(url: str, secret: str, report: dict, tries: int = 5) -> str:
    """Safe to repeat: the server only counts the first report for each attempt."""
    body = json.dumps(report, separators=(",", ":"))
    for n in range(tries):
        stamp = str(int(time.time()))
        request = urllib.request.Request(url, body.encode(), {
            "Content-Type": "application/json", "X-Timestamp": stamp, "X-Signature": sign(secret, stamp, body)})
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                return json.load(response)["outcome"]
        except urllib.error.HTTPError as error:
            if error.code < 500:
                raise
        except OSError:
            pass
        time.sleep(2 ** n)
    raise RuntimeError("Supabase did not accept the report")


def upload(url: str, data: bytes, content_type: str) -> None:
    request = urllib.request.Request(url, data, {"Content-Type": content_type}, method="PUT")
    urllib.request.urlopen(request, timeout=60).close()


def run(job: dict, work, cents_per_second: float, callback_url: str, secret: str) -> str:
    """Runs work(job) -> (bytes, content type, result), uploads the file and always reports back."""
    started = time.monotonic()
    report = {"job_id": job["job_id"], "attempt": job["attempt"], "path": job["path"]}
    try:
        data, content_type, result = work(job)
        upload(job["upload_url"], data, content_type)
        report |= {"ok": True, "result": result}
    except Rejected as error:
        report |= {"ok": False, "error": str(error), "retry": False}
    except Exception as error:  # the message may hold personal data, so only its type leaves here
        report |= {"ok": False, "error": type(error).__name__}
    report["cost_cents"] = round((time.monotonic() - started) * cents_per_second, 2)
    return send(callback_url, secret, report)
