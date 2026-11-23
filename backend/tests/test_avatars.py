from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.user import User
from app.models.workspace_member import WorkspaceMember


def _auth_token(client: TestClient, payload: dict) -> str:
    response = client.post(
        "/api/auth/login",
        json={"identifier": payload["email"], "password": payload["password"]},
    )
    assert response.status_code == 200
    return response.json()["access_token"]


def _image_bytes(image_format: str) -> bytes:
    image = Image.new("RGB", (48, 36), (240, 140, 80))
    output = BytesIO()
    image.save(output, format=image_format)
    image.close()
    return output.getvalue()


def test_workspace_member_photo_is_shared_only_with_workspace_members(
    client: TestClient, registered_user: dict, db_session: Session, monkeypatch: pytest.MonkeyPatch, tmp_path,
):
    monkeypatch.setattr(settings, "media_root", tmp_path)
    owner = registered_user["user"]
    membership = db_session.query(WorkspaceMember).filter_by(user_id=owner.id).one()
    members_url = f"/api/workspaces/{membership.workspace_id}/members"
    owner_headers = {"Authorization": f"Bearer {_auth_token(client, registered_user['payload'])}"}
    colleague = {"username": "colleague", "email": "colleague@example.com", "password": "ValidPass1!"}
    colleague_response = client.post("/api/auth/register", json=colleague)
    assert colleague_response.status_code == 200
    registered_user["verify_account"](colleague["email"])
    colleague_headers = {"Authorization": f"Bearer {_auth_token(client, colleague)}"}

    upload = client.post(
        "/api/users/me/avatar",
        headers=owner_headers,
        files={"file": ("photo.png", _image_bytes("PNG"), "image/png")},
    )
    assert upload.status_code == 200
    avatar_url = client.get(members_url, headers=owner_headers).json()[0]["avatar_url"]
    assert avatar_url == f"{members_url}/{membership.id}/avatar"
    assert client.get(avatar_url, headers=colleague_headers).status_code == 404

    colleague_user = db_session.query(User).filter_by(email=colleague["email"]).one()
    db_session.add(WorkspaceMember(
        workspace_id=membership.workspace_id, user_id=colleague_user.id, role="Employee",
    ))
    db_session.commit()
    photo = client.get(avatar_url, headers=colleague_headers)
    assert photo.status_code == 200
    assert photo.headers["content-type"] == "image/webp"

    assert client.delete("/api/users/me/avatar", headers=owner_headers).status_code == 200
    assert client.get(avatar_url, headers=colleague_headers).status_code == 404


@pytest.mark.parametrize("image_format", ["JPEG", "PNG", "WEBP"])
def test_authenticated_user_uploads_and_reads_normalized_avatar(
    client: TestClient,
    registered_user: dict,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path,
    image_format: str,
):
    monkeypatch.setattr(settings, "media_root", tmp_path)
    token = _auth_token(client, registered_user["payload"])
    response = client.post(
        "/api/users/me/avatar",
        headers={"Authorization": f"Bearer {token}"},
        files={"file": (f"profile.{image_format.lower()}", _image_bytes(image_format), "text/plain")},
    )

    assert response.status_code == 200
    assert response.json()["avatar_url"] == "/api/users/me/avatar"
    db_session.refresh(registered_user["user"])
    stored_key = registered_user["user"].avatar_path
    assert stored_key is not None
    assert (tmp_path / stored_key).is_file()

    image_response = client.get(
        "/api/users/me/avatar",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert image_response.status_code == 200
    assert image_response.headers["content-type"] == "image/webp"
    assert Image.open(BytesIO(image_response.content)).format == "WEBP"


def test_avatar_upload_rejects_oversize_unsupported_and_corrupt_files(
    client: TestClient,
    registered_user: dict,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path,
):
    monkeypatch.setattr(settings, "media_root", tmp_path)
    token = _auth_token(client, registered_user["payload"])
    headers = {"Authorization": f"Bearer {token}"}

    oversized = client.post(
        "/api/users/me/avatar",
        headers=headers,
        files={"file": ("large.png", b"x" * (5 * 1024 * 1024 + 1), "image/png")},
    )
    unsupported = client.post(
        "/api/users/me/avatar",
        headers=headers,
        files={"file": ("animation.gif", _image_bytes("GIF"), "image/gif")},
    )
    corrupt = client.post(
        "/api/users/me/avatar",
        headers=headers,
        files={"file": ("broken.png", b"not an image", "image/png")},
    )
    assert oversized.status_code == 413
    assert unsupported.status_code == 400
    assert corrupt.status_code == 400


def test_avatar_replace_preserves_old_file_on_failure_then_removes_it_on_success(
    client: TestClient,
    registered_user: dict,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path,
):
    monkeypatch.setattr(settings, "media_root", tmp_path)
    token = _auth_token(client, registered_user["payload"])
    headers = {"Authorization": f"Bearer {token}"}
    first = client.post("/api/users/me/avatar", headers=headers, files={"file": ("one.png", _image_bytes("PNG"), "image/png")})
    assert first.status_code == 200
    db_session.refresh(registered_user["user"])
    old_key = registered_user["user"].avatar_path
    assert old_key is not None

    failed_replacement = client.post("/api/users/me/avatar", headers=headers, files={"file": ("bad.png", b"bad", "image/png")})
    db_session.refresh(registered_user["user"])
    assert failed_replacement.status_code == 400
    assert registered_user["user"].avatar_path == old_key
    assert (tmp_path / old_key).is_file()

    replacement = client.post("/api/users/me/avatar", headers=headers, files={"file": ("two.webp", _image_bytes("WEBP"), "image/webp")})
    db_session.refresh(registered_user["user"])
    assert replacement.status_code == 200
    assert registered_user["user"].avatar_path != old_key
    assert not (tmp_path / old_key).exists()


def test_avatar_delete_is_idempotent_and_requires_own_authenticated_session(
    client: TestClient,
    registered_user: dict,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path,
):
    monkeypatch.setattr(settings, "media_root", tmp_path)
    unauthenticated = client.post(
        "/api/users/me/avatar",
        files={"file": ("photo.png", _image_bytes("PNG"), "image/png")},
    )
    assert unauthenticated.status_code in {401, 403}

    token = _auth_token(client, registered_user["payload"])
    headers = {"Authorization": f"Bearer {token}"}
    uploaded = client.post("/api/users/me/avatar", headers=headers, files={"file": ("photo.png", _image_bytes("PNG"), "image/png")})
    assert uploaded.status_code == 200
    db_session.refresh(registered_user["user"])
    stored_key = registered_user["user"].avatar_path
    assert stored_key is not None

    deleted = client.delete("/api/users/me/avatar", headers=headers)
    repeated = client.delete("/api/users/me/avatar", headers=headers)
    db_session.refresh(registered_user["user"])
    assert deleted.status_code == 200
    assert deleted.json()["avatar_url"] is None
    assert repeated.status_code == 200
    assert registered_user["user"].avatar_path is None
    assert not (tmp_path / stored_key).exists()


def test_avatar_routes_do_not_accept_another_users_id(
    client: TestClient,
    registered_user: dict,
    db_session: Session,
):
    token = _auth_token(client, registered_user["payload"])
    headers = {"Authorization": f"Bearer {token}"}
    response = client.delete(
        f"/api/users/{registered_user['user'].id}/avatar",
        headers=headers,
    )
    db_session.refresh(registered_user["user"])
    assert response.status_code == 404
    assert registered_user["user"].avatar_path is None
