"""Prints the objects of one environment: python3 tools/render.py staging|production"""

import os
import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
VERSION = re.compile(r"v\d+\.\d+\.\d+")


def pod_specs(thing: dict):
    """The pod of a Deployment, a Job or a CronJob, if it has one."""
    spec = thing.get("spec", {})
    if thing["kind"] == "CronJob":
        spec = spec["jobTemplate"]["spec"]
    if "template" in spec:
        yield spec["template"]["spec"]


def render(environment: str, version: str) -> list[dict]:
    env = yaml.safe_load((ROOT / "k8s" / "env" / f"{environment}.yaml").read_text())
    things = []
    for path in sorted((ROOT / "k8s" / "base").glob("*.yaml")):
        things += [t for t in yaml.safe_load_all(path.read_text()) if t]
    for thing in things:
        name = thing["metadata"]["name"]
        thing["metadata"]["namespace"] = env["namespace"]
        if thing["kind"] == "Deployment" and name in env["replicas"]:
            thing["spec"]["replicas"] = env["replicas"][name]
        if thing["kind"] == "ConfigMap" and name == "settings":
            thing["data"].update(env["settings"])
        for pod in pod_specs(thing):
            for container in pod["containers"]:
                if "/" not in container["image"]:
                    container["image"] = f"{env['registry']}/{container['image']}:{version}"
    return things


def main() -> int:
    if len(sys.argv) != 2 or not (ROOT / "k8s" / "env" / f"{sys.argv[1]}.yaml").exists():
        print(__doc__, file=sys.stderr)
        return 2
    version = os.environ.get("VERSION", "v0.0.0")
    if not VERSION.fullmatch(version):
        print(f"VERSION is like v1.4.0, not {version}", file=sys.stderr)
        return 2
    yaml.safe_dump_all(render(sys.argv[1], version), sys.stdout, sort_keys=False)
    return 0


if __name__ == "__main__":
    sys.exit(main())
