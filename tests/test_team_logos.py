from xml.etree import ElementTree

from fastapi.testclient import TestClient
from nba_api.stats.static.teams import get_teams

from backend.api import app


def test_local_logos():
    with TestClient(app) as client:
        images = set()
        for team in get_teams():
            response = client.get(f"/api/v1/team-logos/{team['id']}.svg")
            assert response.status_code == 200
            assert response.headers["content-type"].startswith("image/svg+xml")
            root = ElementTree.fromstring(response.content)
            assert root.tag == "{http://www.w3.org/2000/svg}svg"
            images.add(response.content)
        assert len(images) == 30
        assert client.get("/api/v1/team-logos/unknown.svg").status_code == 404
