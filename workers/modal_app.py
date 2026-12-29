"""Miru jobs on Modal. Deploy with: modal deploy workers/modal_app.py

Needs a Modal secret named "miru" holding CALLBACK_URL and CALLBACK_SECRET.
"""
import os, time
import modal

app = modal.App("miru")
image = modal.Image.debian_slim().pip_install("fastapi[standard]").add_local_python_source("report")
secret = modal.Secret.from_name("miru")
CENTS_PER_SECOND = 0.003  # rough upper guess for a small CPU container; check against Modal's bill


def make_test_file(job: dict):
    time.sleep(20)  # long enough to close the app while it runs
    return f"Miru test job {job['job_id']} finished.\n".encode(), "text/plain", {}


# No retries here: the database decides when to try again, so nothing runs or bills twice.
@app.function(image=image, secrets=[secret], timeout=120, retries=0, max_containers=2)
def work(job: dict):
    import report
    return report.run(job, {"test": make_test_file}[job["kind"]], CENTS_PER_SECOND,
                      os.environ["CALLBACK_URL"], os.environ["CALLBACK_SECRET"])


@app.function(image=image, max_containers=2)
@modal.fastapi_endpoint(method="POST", requires_proxy_auth=True)
def start(job: dict):
    work.spawn(job)
    return {"started": True}
