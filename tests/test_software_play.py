import html.parser
import pathlib
import unittest
from urllib.parse import urlsplit

ROOT = pathlib.Path(__file__).resolve().parents[1]


class PageLinks(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.ids = set()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if "id" in attrs:
            self.ids.add(attrs["id"])
        if "href" in attrs:
            self.links.append(attrs["href"])


class SoftwarePlayTests(unittest.TestCase):
    def test_library_links_to_project_directory(self):
        library = (ROOT / "library.html").read_text(encoding="utf-8")
        self.assertIn('href="software-play.html"', library)

    def test_directory_showcases_projects_and_describes_availability(self):
        page = (ROOT / "software-play.html").read_text(encoding="utf-8")
        for name in ("VESTIGIA Runtime", "MCP Server", "Deskbound",
                     "Brat Playground", "Podcast Studio"):
            self.assertIn(name, page)
        self.assertIn("Public download coming later", page)
        self.assertIn("IN-HOUSE EXPERIMENT", page)

    def test_local_page_links_and_on_page_fragments(self):
        parser = PageLinks()
        parser.feed((ROOT / "software-play.html").read_text(encoding="utf-8"))
        for path in ("vestigia-runtime.html", "mcp-server.html",
                     "deskbound.html", "ListeningRoom/"):
            self.assertIn(path, parser.links)
        for link in parser.links:
            url = urlsplit(link)
            if not url.scheme and not url.netloc and not url.path and url.fragment:
                self.assertIn(url.fragment, parser.ids, link)


if __name__ == "__main__":
    unittest.main()
