#!/usr/bin/env python3
"""Compile and exercise the production Swift rebuffering policy."""
import pathlib
import subprocess
import tempfile

root = pathlib.Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory(prefix="native-rebuffer-policy-") as temp:
    binary = pathlib.Path(temp) / "rebuffer-policy-tests"
    subprocess.run([
        "xcrun", "swiftc", "-module-cache-path", str(pathlib.Path(temp) / "module-cache"),
        str(root / "modules/react-native-audio-pro/ios/RebufferPolicy.swift"),
        str(root / "modules/react-native-audio-pro/ios/Tests/RebufferPolicyTests.swift"),
        "-o", str(binary),
    ], check=True)
    subprocess.run([str(binary)], check=True)
