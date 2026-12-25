#!/usr/bin/env python3
"""Compile and exercise the production Swift CarPlay chapter window."""
import pathlib
import subprocess
import tempfile

root = pathlib.Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory(prefix="native-chapter-window-") as temp:
    binary = pathlib.Path(temp) / "chapter-window-tests"
    subprocess.run([
        "xcrun", "swiftc", "-module-cache-path", str(pathlib.Path(temp) / "module-cache"),
        str(root / "modules/react-native-audio-pro/ios/CarPlayChapterWindow.swift"),
        str(root / "modules/react-native-audio-pro/ios/Tests/CarPlayChapterWindowTests.swift"),
        "-o", str(binary),
    ], check=True)
    subprocess.run([str(binary)], check=True)
