import unittest

from update_android_sdk_versions import parse_versions, version_key


class AndroidSdkVersionParsingTests(unittest.TestCase):
    def test_parses_stable_platform_versions(self):
        output = """Available packages:
  platforms/android-35    2.0    Android SDK Platform 35
  platforms/android-37.0  1.0    Android SDK Platform 37.0
"""
        self.assertEqual(parse_versions(output, "platforms/android-"), ["35", "37.0"])

    def test_parses_build_tools_and_ndk_versions(self):
        output = """Available packages:
  build-tools/35.0.0  35.0.0  Android SDK Build-Tools 35
  build-tools/36.0.0  36.0.0  Android SDK Build-Tools 36
  ndk/27.2.12479018   27.2.12479018  NDK
  ndk/29.0.14206865   29.0.14206865  NDK
"""
        self.assertEqual(parse_versions(output, "build-tools/"), ["35.0.0", "36.0.0"])
        self.assertEqual(parse_versions(output, "ndk/"), ["27.2.12479018", "29.0.14206865"])

    def test_numeric_version_ordering(self):
        self.assertGreater(version_key("36.0.0"), version_key("35.0.0"))
        self.assertGreater(version_key("27.2.12479018"), version_key("27.2.9000000"))

    def test_ignores_preview_suffixes_and_unrelated_packages(self):
        output = """Available packages:
  build-tools/36.0.0-rc1  36.0.0-rc1  Preview
  platform-tools          37.0.0     Platform tools
"""
        self.assertEqual(parse_versions(output, "build-tools/"), [])


if __name__ == "__main__":
    unittest.main()
