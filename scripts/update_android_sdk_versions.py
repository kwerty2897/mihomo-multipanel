#!/usr/bin/env python3
"""Update pinned stable Android SDK package versions from Google's Android CLI."""
from __future__ import annotations

import argparse
import re
import subprocess
from pathlib import Path

WORKFLOW = Path(".github/workflows/android-apk.yml")
PACKAGES = (
    ("ANDROID_PLATFORM_VERSION", "platforms/android-", "platforms/android-*"),
    ("ANDROID_BUILD_TOOLS_VERSION", "build-tools/", "build-tools/*"),
    ("ANDROID_NDK_VERSION", "ndk/", "ndk/*"),
)


def version_key(value: str) -> tuple[int, ...]:
    return tuple(int(part) for part in value.split("."))


def parse_versions(output: str, prefix: str) -> list[str]:
    package_pattern = re.compile(
        r"^\s*" + re.escape(prefix) + r"([0-9]+(?:\.[0-9]+)*)\s",
        re.MULTILINE,
    )
    versions = set(package_pattern.findall(output))
    return sorted(versions, key=version_key)


def available_versions(pattern: str, prefix: str) -> list[str]:
    result = subprocess.run(
        ["android", "sdk", "list", "--all", "--all-versions", pattern],
        check=True,
        text=True,
        capture_output=True,
    )
    versions = parse_versions(result.stdout + "\n" + result.stderr, prefix)
    if not versions:
        raise RuntimeError(f"No stable package versions found for {pattern!r}.")
    return versions


def main() -> None:
    text = WORKFLOW.read_text(encoding="utf-8")
    changed: list[str] = []
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--package', choices=('platform', 'build-tools', 'ndk'))
    selected = parser.parse_args().package
    package_keys = {'platform': 'ANDROID_PLATFORM_VERSION', 'build-tools': 'ANDROID_BUILD_TOOLS_VERSION', 'ndk': 'ANDROID_NDK_VERSION'}
    for key, prefix, pattern in PACKAGES:
        if selected and key != package_keys[selected]:
            continue
        match = re.search(rf"^  {key}: '([^']+)'$", text, re.MULTILINE)
        if not match:
            raise RuntimeError(f"Could not find {key} in {WORKFLOW}.")
        current = match.group(1)
        latest = available_versions(pattern, prefix)[-1]
        if version_key(latest) > version_key(current):
            text = text[:match.start(1)] + latest + text[match.end(1):]
            changed.append(f"{key}: {current} -> {latest}")
        else:
            print(f"{key}: {current} is current (latest stable: {latest}).")

    if changed:
        WORKFLOW.write_text(text, encoding="utf-8")
        print("Updated Android SDK pins:")
        for item in changed:
            print(f"  {item}")
    else:
        print("All pinned Android SDK packages are up to date.")


if __name__ == "__main__":
    main()
