# platform

Infrastructure and the two small services of the shop. There is no Docker and no cluster on this machine:
check changes with `python3 -m pytest`, `python3 tools/render.py staging` and `bash -n scripts/*.sh`.

- Objects go in `k8s/base`, one file per service or job. Only what really differs goes in `k8s/env`.
- `tools/render.py` fills in namespace, image and version. Write images in base as just `api` or `worker`.
- Every container has requests and a memory limit.
- Scripts: bash with `set -euo pipefail`, and a usage line for wrong arguments.
- Workflows pin actions to a major version.
- I commit and deploy myself.
