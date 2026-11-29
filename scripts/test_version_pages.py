"""Smoke tests for Safari-safe, release-pinned JS asset URLs."""
import unittest

from version_pages import version_document


class TestCacheSafeRelease(unittest.TestCase):
    def test_every_script_uses_same_build_id(self):
        names = ("vk-direct.js", "vk-legacy.js", "vk-library.js",
                 "vk-export-import.js", "vk-audit.js", "app.js")
        html = "<head>" + "".join(f'<script defer src="./{n}"></script>' for n in names) + "</head>"
        rendered = version_document(html, "abcdef123456")
        for filename in names:
            self.assertIn(f'src="./{filename}?v=abcdef123456"', rendered)
            self.assertNotIn(f'src="./{filename}"', rendered)

    def test_missing_reference_blocks_deploy(self):
        with self.assertRaisesRegex(ValueError, "exactly one"):
            version_document('<script defer src="./app.js"></script>', "abcdef123456")

    def test_duplicates_block_deploy(self):
        names = ("vk-direct.js", "vk-legacy.js", "vk-library.js",
                 "vk-export-import.js", "vk-audit.js", "app.js")
        html = "".join(f'<script defer src="./{n}"></script>' for n in names)
        with self.assertRaisesRegex(ValueError, "exactly one"):
            version_document(html + '<script defer src="./app.js"></script>', "abcdef123456")


if __name__ == "__main__":
    unittest.main()
