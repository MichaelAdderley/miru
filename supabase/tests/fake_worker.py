"""Stands in for Modal. Uses the real reporting code in workers/report.py, and with REAL_3D=1 the real 3D code too."""
import json, os, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[2] / "workers"))
import report

if os.environ.get("REAL_3D"):
    import pipeline
    threading.Thread(target=pipeline.warm_up, daemon=True).start()

state = {"mode": "ok", "delay": float(os.environ["DELAY"])}
started = []
seen = {}  # what the worker was given, for tests


def work(job):
    if job["kind"] != "test" and os.environ.get("REAL_3D"):
        return pipeline.run(job)
    time.sleep(state["delay"])
    if state["mode"] == "crash":
        raise ValueError("a private detail: chest 95.5 cm")
    if state["mode"] == "reject":
        raise report.Rejected("NO_SHIRT_PHOTO")
    seen[job["kind"]] = job["input"]
    if job["kind"] != "test":
        return b"glTF", "model/gltf-binary", {"shape": [0.5] * 55} if job["kind"] == "avatar" else {"made_from": "photo"} if job["kind"] == "try_on" and job["input"].get("slot") == "shoes" else {}
    return f"Test job {job['job_id']} finished.\n".encode(), "text/plain", {}


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path == "/mode":
            state.update(body)
            started.clear()
        elif self.headers["Modal-Key"] != "wk-local" or state["mode"] == "refuse":
            return self.reply(401, {})
        else:
            started.append(f"{body['job_id']}:{body['attempt']}")
            if state["mode"] != "silent":
                threading.Thread(target=report.run, daemon=True, args=(
                    body, work, 0.003, os.environ["CALLBACK_URL"], os.environ["CALLBACK_SECRET"])).start()
        self.reply(200, {"started": started, "seen": seen})

    def reply(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", int(os.environ["PORT"])), Handler)
print("ready", flush=True)
server.serve_forever()
