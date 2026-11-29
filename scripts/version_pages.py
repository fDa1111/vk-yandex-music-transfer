"""Version first-party scripts inside the GitHub Pages deployment artifact.

Avoid Safari serving a cached app.js with a newer vk-library.js (or vice versa).
The repository source remains unchanged: this runs after checkout, before upload.
"""
from __future__ import annotations

import os
from pathlib import Path


def version_document(html: str, revision: str) -> str:
    expected = (
        "vk-direct.js",
        "vk-legacy.js",
        "vk-library.js",
        "vk-export-import.js",
        "vk-audit.js",
        "app.js",
    )
    for filename in expected:
        old = f'src="./{filename}"'
        if html.count(old) != 1:
            raise ValueError(f"Expected exactly one script reference for {filename}")
        html = html.replace(old, f'src="./{filename}?v={revision}"')
    return html


def main() -> None:
    sha = os.environ.get("GITHUB_SHA", "")
    if len(sha) < 12 or not all(c in "0123456789abcdef" for c in sha.lower()):
        raise ValueError("Missing valid GITHUB_SHA: cannot produce cache-safe build")
    page = Path("docs/index.html")
    page.write_text(version_document(page.read_text("utf-8"), sha[:12]), encoding="utf-8")
    print(f"Versioned six local scripts with {sha[:12]}")


if __name__ == "__main__":
    main()
