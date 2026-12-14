"""Keep local debugging maps out of user runtime packages, retaining build inputs.

The complete source snapshot and notices are packaged separately. This explicit
list excludes only maps emitted by tools/build.mjs; runtime assets and unknown
future files keep their existing inclusion policy.
"""
from __future__ import annotations

from pathlib import PurePosixPath


LOCAL_DEBUG_MAPS = frozenset({
    'main.cjs.map',
    'preload.cjs.map',
    'controller-preload.cjs.map',
    'renderer/renderer.js.map',
    'renderer/controller.js.map',
})


def include_runtime_dist(relative: str) -> bool:
    """Accept a canonical dist-relative path; leave path safety to the packager."""
    if not isinstance(relative, str) or not relative or '\\' in relative:
        raise ValueError('Expected a canonical dist-relative path')
    path = PurePosixPath(relative)
    if path.is_absolute() or path.as_posix() != relative or '..' in path.parts:
        raise ValueError('Expected a canonical dist-relative path')
    return relative not in LOCAL_DEBUG_MAPS
