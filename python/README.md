# Original Python version

Original Python version, kept as is and not maintained.

## Run commands

From the repository root (using the project virtual environment):

```sh
# Desktop GUI
.venv/bin/python python/gui.py

# Terminal UI
.venv/bin/python python/tui.py

# CLI downloader
.venv/bin/python python/cdasia_fetch.py --syllabus syllabi/example-consti-art7-sec16to17.md --dest ~/Downloads/test --only Flores

# Syllabus parser CLI
.venv/bin/python python/syllabus_parser.py syllabi/example-consti-art7-sec16to17.md
```

Browser session data (`python/.cdasia_profile/`) and UI settings (`python/settings.json`) are stored in this directory, while `syllabi/` and `templates/` stay at the repository root.
