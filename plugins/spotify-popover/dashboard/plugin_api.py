"""Spotify Connect API for the Desktop popover. Tokens remain in Hermes auth storage."""
from __future__ import annotations

from typing import Any
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from hermes_cli.auth import get_auth_status
from plugins.spotify.client import SpotifyAPIError, SpotifyClient, SpotifyError

router = APIRouter()


def client() -> SpotifyClient:
    if not get_auth_status("spotify").get("logged_in"):
        raise HTTPException(401, "Spotify is not connected. Run: hermes auth spotify login")
    return SpotifyClient()


def spotify_error(exc: SpotifyError) -> HTTPException:
    if isinstance(exc, SpotifyAPIError) and exc.status_code in {403, 404}:
        return HTTPException(409, str(exc))
    if isinstance(exc, SpotifyAPIError) and exc.status_code:
        return HTTPException(exc.status_code, str(exc))
    return HTTPException(502, str(exc))


def image(item: dict[str, Any] | None) -> str | None:
    images = (item or {}).get("images") or []
    return next((entry.get("url") for entry in images if entry.get("url")), None)


def track(item: dict[str, Any] | None) -> dict[str, Any] | None:
    if not item:
        return None
    album = item.get("album") or {}
    return {
        "name": item.get("name") or "Unknown track",
        "artist": ", ".join(a.get("name") or "" for a in item.get("artists") or []),
        "uri": item.get("uri"),
        "image": image(album),
        "duration_ms": item.get("duration_ms") or 0,
    }


class PlaybackBody(BaseModel):
    uri: str | None = None


@router.get("/state")
async def state() -> dict[str, Any]:
    payload = client().get_playback_state()
    if payload.get("empty"):
        return {"connected": True, "playing": False, "track": None}
    item = payload.get("item") or payload.get("currently_playing_type") and payload.get("item")
    return {
        "connected": True,
        "playing": bool(payload.get("is_playing")),
        "progress_ms": payload.get("progress_ms") or 0,
        "track": track(item),
    }


@router.get("/search")
async def search(q: str) -> dict[str, Any]:
    raw = client().search(query=q, search_types=["artist", "track"], limit=6)
    artists = ((raw.get("artists") or {}).get("items") or [])
    tracks = ((raw.get("tracks") or {}).get("items") or [])
    return {
        "artists": [{"name": x.get("name"), "uri": x.get("uri"), "image": image(x)} for x in artists],
        "tracks": [track(x) for x in tracks],
    }


@router.post("/play")
async def play(body: PlaybackBody) -> dict[str, bool]:
    if not body.uri:
        raise HTTPException(400, "uri is required")
    try:
        client().start_playback(uris=[body.uri])
    except SpotifyError as exc:
        raise spotify_error(exc) from exc
    return {"ok": True}


@router.post("/pause")
async def pause() -> dict[str, bool]:
    try:
        client().pause_playback()
    except SpotifyError as exc:
        raise spotify_error(exc) from exc
    return {"ok": True}


@router.post("/next")
async def next_track() -> dict[str, bool]:
    try:
        client().skip_next()
    except SpotifyError as exc:
        raise spotify_error(exc) from exc
    return {"ok": True}


@router.post("/previous")
async def previous() -> dict[str, bool]:
    try:
        client().skip_previous()
    except SpotifyError as exc:
        raise spotify_error(exc) from exc
    return {"ok": True}
