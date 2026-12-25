import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from render import pod_specs, render  # noqa: E402

ENVIRONMENTS = ["staging", "production"]


@pytest.fixture(params=ENVIRONMENTS)
def things(request):
    return render(request.param, "v1.2.3")


def containers(things):
    return [(t["metadata"]["name"], c) for t in things for pod in pod_specs(t) for c in pod["containers"]]


def test_images_have_registry_and_version(things):
    for name, container in containers(things):
        assert container["image"].startswith("registry.example.test/shop/"), name
        assert container["image"].endswith(":v1.2.3"), name


def test_containers_have_requests_and_a_memory_limit(things):
    for name, container in containers(things):
        assert {"cpu", "memory"} <= set(container["resources"]["requests"]), name
        assert "memory" in container["resources"]["limits"], name


def test_names_are_used_once(things):
    names = [(t["kind"], t["metadata"]["name"]) for t in things]
    assert len(names) == len(set(names))


def test_replicas_differ_by_environment():
    def replicas(environment):
        return {t["metadata"]["name"]: t["spec"]["replicas"] for t in render(environment, "v1.2.3") if t["kind"] == "Deployment"}

    assert replicas("staging") == {"api": 1, "worker": 1}
    assert replicas("production") == {"api": 4, "worker": 2}


def test_compose_names_existing_services():
    compose = yaml.safe_load((ROOT / "compose.yaml").read_text())
    for name, service in compose["services"].items():
        assert set(service.get("depends_on", [])) <= set(compose["services"]), name
        if "build" in service:
            assert (ROOT / service["build"] / "Dockerfile").exists(), name


def test_workflows_can_be_read():
    for path in (ROOT / ".github" / "workflows").glob("*.yml"):
        jobs = yaml.safe_load(path.read_text())["jobs"]
        for name, job in jobs.items():
            assert "runs-on" in job and job["steps"], f"{path.name}: {name}"
