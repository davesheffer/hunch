# platform

How the shop runs: images, local setup, CI and the cluster. The code of the services lives here too, in `services/`.

| Folder | What is in it |
| --- | --- |
| `services/api` | The shop's API. Node, port 8080 |
| `services/worker` | Works through the queue: mail, payments. Node, no port |
| `compose.yaml` | Everything on your own machine: `docker compose up` |
| `k8s/base` | The cluster's objects, the same everywhere |
| `k8s/env` | What differs between staging and production |
| `tools/render.py` | Puts the two together: `VERSION=v1.4.0 python3 tools/render.py staging` |
| `scripts` | `deploy.sh` and `backup.sh` |

## The services

- `GET /health` of the api checks the database, the queue and the mail server, and answers 503 when one is down.
  `GET /live` answers 200 as soon as the process runs.
- Settings come from the environment. Each setting `X` can also be given as `X_FILE`, the path of a file that holds
  the value.
- Jobs are scripts in `services/<name>/jobs`, started with `node jobs/<job>.js` in the image of that service.

## Changing something

```bash
python3 -m pytest               # renders both environments and looks for mistakes
```

Production is deployed from a tag, with `scripts/deploy.sh production v1.4.0`.
