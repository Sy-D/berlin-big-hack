"""The case brain serves the built 3D building twin at /twin/ on its own origin."""

import dataclasses

import pytest

from case_brain.interfaces.http.routers import pages


@pytest.fixture
def twin_dir(tmp_path, monkeypatch):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<!doctype html><title>twin</title>")
    (tmp_path / "assets" / "app-1a2b.js").write_text("console.log('twin')")
    (tmp_path.parent / "secret.txt").write_text("outside the twin")
    monkeypatch.setattr(pages, "SETTINGS", dataclasses.replace(pages.SETTINGS, twin_dir=tmp_path))
    return tmp_path


def test_twin_index_and_assets_are_served(client, twin_dir):
    assert client.get("/twin", follow_redirects=False).headers["location"] == "/twin/"
    assert "<title>twin</title>" in client.get("/twin/").text
    assert client.get("/twin/assets/app-1a2b.js").text == "console.log('twin')"
    assert "<title>twin</title>" in client.get("/twin/buildings/front").text  # app routes get the index


def test_twin_never_serves_files_outside_its_folder(client, twin_dir):
    for path in ("/twin/../secret.txt", "/twin/%2e%2e/secret.txt", "/twin/assets/../../secret.txt"):
        assert "outside the twin" not in client.get(path).text
    assert client.get("/twin/assets/missing.js").status_code == 404


def test_twin_not_built_explains_how_to_build_it(client, tmp_path, monkeypatch):
    monkeypatch.setattr(pages, "SETTINGS", dataclasses.replace(pages.SETTINGS, twin_dir=tmp_path / "none"))
    r = client.get("/twin/")
    assert r.status_code == 404 and "make twin-build" in r.text
