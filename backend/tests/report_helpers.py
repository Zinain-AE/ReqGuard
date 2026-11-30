"""Shared setup for the Step 12 tests: the fake GitHub with pull requests and issue comments, and short API calls
for reports. Nothing reaches the network."""

import json
from urllib.parse import parse_qs, urlparse

import httpx
import respx

from tests.case_helpers import call
from tests.repo_fixture import sample_tarball
from tests.trace_helpers import API, FakeGitHub, sha

CODELOAD_BY_SHA = "https://codeload.github.com/acme/shop/legacy.tar.gz"
# A change to the code linked to REQ-003 (app/broken.py) with no test: a high-severity possible test gap
UNTESTED_CHANGE = {"app/broken.py": "# REQ-003\ndef ok():\n    pass\n"}


class FakePullRequests(FakeGitHub):
    """FakeGitHub plus pull requests, per-commit tarballs and the issue comments API.

    `open_pull(number, files)` makes a branch commit on top of main whose tarball has `files` changed.
    `deny_write=True` answers every write with 403, like a read-only token.
    """

    def __init__(self, router: respx.Router):
        super().__init__(router)
        self.tarballs: dict[str, bytes] = {}
        self.prs: dict[int, dict] = {}
        self.comments: dict[int, dict] = {}  # id -> {"number", "body"}
        self.next_comment_id = 9001
        self.deny_write = False
        r = router
        self.codeload_sha_route = r.get(url__regex=rf"^{CODELOAD_BY_SHA}/[0-9a-f]{{40}}$").mock(
            side_effect=self._codeload_sha
        )
        self.pull_route = r.get(url__regex=rf"^{API}/pulls/\d+$").mock(side_effect=self._pull)
        self.list_comments_route = r.get(url__regex=rf"^{API}/issues/\d+/comments(\?.*)?$").mock(
            side_effect=self._list_comments
        )
        self.create_route = r.post(url__regex=rf"^{API}/issues/\d+/comments$").mock(side_effect=self._create)
        self.update_route = r.patch(url__regex=rf"^{API}/issues/comments/\d+$").mock(side_effect=self._update)

    # ---------- setup ----------

    def open_pull(self, number: int, files: dict[str, str], title: str = "Finish the export") -> str:
        head = sha(f"pr-{number}-{len(self.prs)}-{sorted(files)}")
        self.tarballs[head] = sample_tarball(extra=files)
        self.prs[number] = {"title": title, "base": self.head, "head": head}
        return head

    def bodies(self, number: int) -> list[str]:
        return [c["body"] for c in self.comments.values() if c["number"] == number]

    # ---------- responses ----------

    def _tarball(self, request):
        sha_ = str(request.url).rsplit("/", 1)[1]
        return self._response(request, status=302, headers={"Location": f"{CODELOAD_BY_SHA}/{sha_}"})

    def _codeload_sha(self, request):
        sha_ = str(request.url).rsplit("/", 1)[1]
        content = self.tarballs.get(sha_, self.tarball)
        return httpx.Response(200, content=content, headers={"Content-Type": "application/x-gzip"})

    def _pull(self, request):
        number = int(str(request.url).rsplit("/", 1)[1])
        pr = self.prs.get(number)
        if pr is None:
            return self._response(request, status=404, json={"message": "Not Found"})
        return self._response(
            request,
            json={
                "number": number,
                "title": pr["title"],
                "state": "open",
                "html_url": f"https://github.com/acme/shop/pull/{number}",
                "base": {"ref": "main", "sha": pr["base"]},
                "head": {"ref": f"feature-{number}", "sha": pr["head"]},
            },
        )

    def _comment_json(self, comment_id: int) -> dict:
        c = self.comments[comment_id]
        return {
            "id": comment_id,
            "body": c["body"],
            "html_url": f"https://github.com/acme/shop/pull/{c['number']}#issuecomment-{comment_id}",
        }

    def _list_comments(self, request):
        number = int(urlparse(str(request.url)).path.split("/")[-2])
        query = parse_qs(urlparse(str(request.url)).query)
        assert query.get("per_page") == ["100"]
        items = [self._comment_json(i) for i, c in self.comments.items() if c["number"] == number]
        return self._response(request, json=items)

    def _denied(self, request):
        return self._response(request, status=403, json={"message": "Resource not accessible by personal access token"})

    def _create(self, request):
        if self.deny_write:
            return self._denied(request)
        number = int(urlparse(str(request.url)).path.split("/")[-2])
        comment_id = self.next_comment_id
        self.next_comment_id += 1
        self.comments[comment_id] = {"number": number, "body": json.loads(request.content)["body"]}
        return self._response(request, status=201, json=self._comment_json(comment_id))

    def _update(self, request):
        if self.deny_write:
            return self._denied(request)
        comment_id = int(str(request.url).rsplit("/", 1)[1])
        if comment_id not in self.comments:
            return self._response(request, status=404, json={"message": "Not Found"})
        self.comments[comment_id]["body"] = json.loads(request.content)["body"]
        return self._response(request, json=self._comment_json(comment_id))


# ---------- API ----------


def generate(client, project, body: dict | None = None) -> dict:
    res = call(client, project, "POST", "/reports", body or {})
    assert res.status_code == 200, res.text
    return res.json()


def post_pull(client, project, number: int):
    return call(client, project, "POST", "/reports/pull-request", {"pr_number": number})


def reasons(report: dict) -> list[str]:
    return [r["rule"] for r in report["reasons"]]
