"""The case brain is the Arbio team portal; Hausmeister links lead to the web app's 3D view."""

import dataclasses

import pytest

from case_brain.config import _web_app_url
from case_brain.interfaces.http.routers import pages


def test_hausmeister_links_redirect_to_the_3d_view(client, monkeypatch):
    settings = dataclasses.replace(pages.SETTINGS, web_app_url="http://localhost:5173")
    monkeypatch.setattr(pages, "SETTINGS", settings)
    for path in ("/twin", "/twin/", "/twin/buildings/front", "/hausmeister"):
        response = client.get(path, follow_redirects=False)
        assert response.headers["location"] == "http://localhost:5173/hausmeister"


@pytest.mark.parametrize("bad", ["javascript:alert(1)", "//evil.example", "http://x/?a=1", "ftp://x"])
def test_web_app_url_must_be_a_plain_http_origin(bad):
    with pytest.raises(ValueError):
        _web_app_url(bad)


def test_team_portal_pages_are_served(client):
    for path in ("/", "/trace", "/history", "/tickets", "/voice", "/guest"):
        assert client.get(path).status_code == 200, path
